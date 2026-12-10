import { resolveRootDependencies, resolveWorkspaceDependencies, type ResolvedDependencies } from "@lage-run/hasher";
import type { TargetLogger } from "@lage-run/reporters";
import fs from "fs";
import path from "path";
import { getDefaultRemoteBranch, getFileFromRef, git, type PackageInfos, type ParsedLock, parsePnpmLockContent } from "workspace-tools";

/** Lock file handled by {@link getLockfileChangedPackages}, relative to the repo root */
export const pnpmLockfile = "pnpm-lock.yaml";

/**
 * Compare each workspace package's resolved external dependencies (including transitive ones and those of linked
 * workspace packages) in `pnpm-lock.yaml` between the merge base with `since` and the working tree. This compares the
 * same fingerprint as the cache hasher (which includes which dependency name resolves to which package), so the
 * selected packages match the packages whose cache keys change.
 *
 * @returns Names of packages whose resolved dependencies changed, or `undefined` if all packages should be
 * considered changed: the repo root's dependencies changed (they're available to every package), or the lock
 * file couldn't be compared (added, deleted, unreadable, unparseable, older than lockfileVersion 6.0, or written
 * with pnpm's `excludeLinksFromLockfile` setting, which leaves out some dependencies).
 */
export function getLockfileChangedPackages(params: {
  root: string;
  since: string;
  packageInfos: PackageInfos;
  logger: TargetLogger;
}): string[] | undefined {
  const { root, since, packageInfos, logger } = params;

  try {
    const fromRef = since || getDefaultRemoteBranch({ cwd: root });
    const mergeBase = git(["merge-base", fromRef, "HEAD"], {
      description: `Getting merge base of ${fromRef} and HEAD`,
      throwOnError: true,
      cwd: root,
    }).stdout.trim();
    const baseContent = getFileFromRef({ filePath: pnpmLockfile, ref: mergeBase, cwd: root });
    const lockfilePath = path.join(root, pnpmLockfile);
    if (baseContent === undefined || !fs.existsSync(lockfilePath)) {
      logger.verbose(`${pnpmLockfile} was added or deleted since ${fromRef}, so all packages are considered changed`);
      return undefined;
    }

    const baseLock = parsePnpmLockContent(baseContent, lockfilePath);
    const currentLock = parsePnpmLockContent(fs.readFileSync(lockfilePath, "utf8"), lockfilePath);
    if (!baseLock.dependencyGraph || !currentLock.dependencyGraph) {
      logger.verbose(`${pnpmLockfile} has no dependency graph (lockfileVersion 5.x or earlier), so all packages are considered changed`);
      return undefined;
    }
    if (baseLock.dependencyGraph.incomplete || currentLock.dependencyGraph.incomplete) {
      logger.verbose(
        `${pnpmLockfile} leaves out some dependencies (pnpm's excludeLinksFromLockfile setting), so all packages are considered changed`
      );
      return undefined;
    }

    // Packages whose dependencies the lock file doesn't fully describe are considered changed (as in the cache hasher)
    const hasChanged = (resolve: (lockInfo: ParsedLock) => ResolvedDependencies): boolean => {
      const [base, current] = [resolve(baseLock), resolve(currentLock)];
      return !base.complete || !current.complete || base.fingerprint.join("\n") !== current.fingerprint.join("\n");
    };

    if (hasChanged((lockInfo) => resolveRootDependencies({ root, packageInfos, lockInfo }))) {
      logger.verbose(`Repo root dependencies changed in ${pnpmLockfile}, so all packages are considered changed`);
      return undefined;
    }

    const changedPackages = Object.entries(packageInfos)
      .filter(([, info]) =>
        hasChanged((lockInfo) =>
          resolveWorkspaceDependencies({
            root,
            packageDir: path.dirname(info.packageJsonPath),
            dependencies: { ...info.dependencies, ...info.devDependencies },
            packageInfos,
            lockInfo,
          })
        )
      )
      .map(([name]) => name);
    logger.verbose(`Packages with changed dependencies in ${pnpmLockfile}: ${changedPackages.join(",") || "(none)"}`);
    return changedPackages;
  } catch (e) {
    logger.warn(`Could not compare ${pnpmLockfile} changes, so all packages are considered changed. Original error:\n${e}`);
    return undefined;
  }
}
