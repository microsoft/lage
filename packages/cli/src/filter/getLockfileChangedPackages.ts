import { resolveWorkspaceDependencies } from "@lage-run/hasher";
import type { TargetLogger } from "@lage-run/reporters";
import fs from "fs";
import path from "path";
import { getDefaultRemoteBranch, getFileFromRef, getPackageInfo, git, type PackageInfos, parsePnpmLockContent } from "workspace-tools";

/** Lock file handled by {@link getLockfileChangedPackages}, relative to the repo root */
export const pnpmLockfile = "pnpm-lock.yaml";

/**
 * Compare each workspace package's resolved external dependencies (including transitive ones) in `pnpm-lock.yaml`
 * between the merge base with `since` and the working tree. This uses the same dependency resolution as the cache
 * hasher, so the selected packages match the packages whose cache keys change.
 *
 * @returns Names of packages whose resolved dependencies changed, or `undefined` if all packages should be
 * considered changed: the repo root's dependencies changed (they're available to every package), or the lock
 * file couldn't be compared (added, deleted, unreadable, or unparseable).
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

    const baseLock = parsePnpmLockContent(baseContent);
    const currentLock = parsePnpmLockContent(fs.readFileSync(lockfilePath, "utf8"));

    const hasChanged = (packageDir: string, dependencies: Record<string, string>): boolean => {
      const resolve = (lockInfo: typeof baseLock) =>
        resolveWorkspaceDependencies({ root, packageDir, dependencies, packageInfos, lockInfo }).sort().join("\n");
      return resolve(baseLock) !== resolve(currentLock);
    };

    const rootInfo = getPackageInfo(root);
    if (rootInfo && !packageInfos[rootInfo.name] && hasChanged(root, { ...rootInfo.dependencies, ...rootInfo.devDependencies })) {
      logger.verbose(`Repo root dependencies changed in ${pnpmLockfile}, so all packages are considered changed`);
      return undefined;
    }

    const changedPackages = Object.entries(packageInfos)
      .filter(([, info]) => hasChanged(path.dirname(info.packageJsonPath), { ...info.dependencies, ...info.devDependencies }))
      .map(([name]) => name);
    logger.verbose(`Packages with changed dependencies in ${pnpmLockfile}: ${changedPackages.join(",") || "(none)"}`);
    return changedPackages;
  } catch (e) {
    logger.warn(`Could not compare ${pnpmLockfile} changes, so all packages are considered changed. Original error:\n${e}`);
    return undefined;
  }
}
