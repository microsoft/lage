import type { ConfigOptions } from "@lage-run/config";
import type { TargetLogger } from "@lage-run/reporters";
import {
  getPackagesByFiles,
  getScopedPackages,
  getTransitiveDependencies,
  getTransitiveDependents,
  type PackageInfos,
} from "workspace-tools";
import type { FilterCliOptions } from "../commands/options.js";
import micromatch from "micromatch";
import { getChangedFiles, type ChangedFiles } from "./getChangedFiles.js";
import { getLockfileChangedPackages, pnpmLockfile } from "./getLockfileChangedPackages.js";

export interface GetFilteredPackagesParams {
  root: string;
  packageInfos: PackageInfos;
  logger: TargetLogger;
  options: Pick<FilterCliOptions, "dependencies" | "dependents" | "ignore" | "scope" | "since" | "to">;
  config: Pick<ConfigOptions, "ignore" | "repoWideChanges">;
  /**
   * Reuse precomputed changes without retrying detection, including failed or skipped results.
   * If omitted, collect changes only when needed for unscoped `--since` package selection.
   */
  changes?: ChangedFiles;
}

/**
 * Shared package selection and change detection for `affected`, `run`, `info`, and the initial `--watch` run.
 * Combines CLI/config ignores and treats `--to` as `--scope` without dependents.
 * @returns Selected package names, including requested dependencies and dependents.
 */
export function getFilteredPackages(params: GetFilteredPackagesParams): string[] {
  const { root, packageInfos, logger, options, config } = params;
  const { since, dependencies: includeDependencies, to = [] } = options;
  const scope = (options.scope ?? []).concat(to);
  // Disable dependents if --to is specified
  const includeDependents = options.dependents && !to.length;
  // Explicit scope (including --to) takes precedence over --since, so selection alone needs no git changes.
  const {
    changes = scope.length ? { status: "skipped" } : getChangedFiles({ since, root, repoWideChanges: config.repoWideChanges, logger }),
  } = params;

  let packages: string[];

  // If scope is defined, get scoped packages and return
  if (scope.length) {
    const scopedPackages = getScopedPackages(scope, packageInfos);
    return _filterPackages({ logger, packageInfos, scopedPackages, includeDependencies, includeDependents });
  }

  // If since is defined, get changed packages.
  if (since !== undefined) {
    let changedPackages: string[] | undefined;
    if (changes.status === "success") {
      const ignoreGlobs = options.ignore.concat(config.ignore);
      let files = changes.changedFiles;
      let lockfileChangedPackages: string[] = [];
      // A pnpm lock file change that isn't configured as repo-wide (or ignored) only affects the packages
      // whose resolved dependencies changed. Ignores use the same list semantics (including negation) as
      // getPackagesByFiles.
      if (
        files.includes(pnpmLockfile) &&
        !changes.repoWideChangedFiles.includes(pnpmLockfile) &&
        !micromatch([pnpmLockfile], ignoreGlobs).length
      ) {
        files = files.filter((file) => file !== pnpmLockfile);
        // If the changes can't be compared, select every package explicitly. Leaving the lock file in `files`
        // would select only the repo root's package when the root is a workspace package.
        lockfileChangedPackages =
          getLockfileChangedPackages({ root, fromRef: changes.fromRef, packageInfos, logger }) ?? Object.keys(packageInfos);
      }

      changedPackages = [
        ...new Set([
          ...getPackagesByFiles({ root, packageInfos, files, ignoreGlobs, returnAllPackagesOnNoMatch: true }),
          ...lockfileChangedPackages,
        ]),
      ];
    }
    packages = _filterPackages({ logger, packageInfos, changedPackages, includeDependencies, includeDependents });

    // If repo-wide changes are detected, append all other packages to the filtered packages
    // to ensure that the modified packages are always run first.
    const repoWideChangedFiles = changes.status === "success" ? changes.repoWideChangedFiles : [];
    const repoChanged = !!repoWideChangedFiles.length;
    if (repoChanged) {
      logger.verbose(
        `Repo-wide changes detected, running all packages. The following changed packages and their deps (if specified) will be run first: ${packages.join(
          ","
        )}`
      );
      packages = [...new Set(packages.concat(Object.keys(packageInfos)))];
    }
    logger.silly(`Repo-wide changes detected: ${repoChanged}`, undefined, {
      event: "packageFiltering",
      since,
      repoChanged,
      repoWideChangedFiles,
      changedPackages,
      hasChanges: repoChanged || !!changedPackages?.length,
      fullBuild: repoChanged || changedPackages === undefined,
      packages,
    });
    return packages;
  }

  // If neither scope or since is defined, return all packages
  return Object.keys(packageInfos);
}

export function _filterPackages(options: {
  logger: TargetLogger;
  packageInfos: PackageInfos;
  includeDependents: boolean;
  includeDependencies: boolean | undefined;
  scopedPackages?: string[];
  changedPackages?: string[];
}): string[] {
  const { scopedPackages, changedPackages, packageInfos, includeDependencies, includeDependents, logger } = options;

  let filtered: string[] = [];

  // If scope is defined, use the transitive providers of the since packages up to the scope
  if (typeof scopedPackages !== "undefined" && typeof changedPackages !== "undefined") {
    // If both scoped and since are specified, we have to merge two lists:
    // 1. changed packages that ARE themselves the scoped packages
    // 2. changed package consumers (package dependents) that are within the scoped subgraph
    filtered = changedPackages
      .filter((pkg) => scopedPackages.includes(pkg))
      .concat(getTransitiveDependents(changedPackages, packageInfos, scopedPackages));

    logger.verbose(`filterPackages changed within scope: ${filtered.join(",")}`);
  } else if (typeof changedPackages !== "undefined") {
    filtered = [...changedPackages];
    logger.verbose(`filterPackages changed: ${filtered.join(",")}`);
  } else if (typeof scopedPackages !== "undefined") {
    filtered = [...scopedPackages];
    logger.verbose(`filterPackages scope: ${scopedPackages.join(",")}`);
  } else {
    filtered = Object.keys(packageInfos);
  }

  // adds dependents (consumers) of all filtered package thus far
  if (includeDependents) {
    logger.verbose(`filterPackages running with dependents`);
    filtered = filtered.concat(getTransitiveDependents(filtered, packageInfos));
  }

  // adds dependencies of all filtered package thus far
  if (includeDependencies) {
    logger.verbose(`filterPackages running with dependencies`);
    filtered = filtered.concat(getTransitiveDependencies(filtered, packageInfos));
  }

  const unique = new Set(filtered);

  return [...unique];
}
