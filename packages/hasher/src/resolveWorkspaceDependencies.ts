import { resolveExternalDependencies } from "backfill-hasher";
import path from "path";
import { getPnpmImporterDependencies, type PackageInfos, type ParsedLock } from "workspace-tools";

export interface ResolvedDependencies {
  /** External dependencies as `name@version` strings (pnpm keys can include peer or patch suffixes) */
  dependencies: string[];
  /**
   * False if the pnpm lock file doesn't fully describe the dependencies (the package or some dependency
   * keys are missing). Callers should then treat any lock file change as a change to the package.
   */
  complete: boolean;
}

/**
 * Resolve a workspace package's external dependencies, including transitive dependencies, using the lock file.
 *
 * For pnpm (lockfileVersion 6.0+), this returns the exact lock file keys installed by the package and by the
 * workspace packages it links to (transitively), including peer dependency and patch variants. pnpm lock files
 * don't contain package.json ranges, so the range-based lookup used for other lock files can't be used.
 */
export function resolveWorkspaceDependencies(params: {
  /** Monorepo root, used as the lock file's directory if `lockInfo.lockFilePath` isn't set */
  root: string;
  /** Absolute package directory */
  packageDir: string;
  /** package.json `dependencies` and `devDependencies`, for lock files other than pnpm 6.0+ */
  dependencies: Record<string, string>;
  packageInfos: PackageInfos;
  lockInfo: ParsedLock;
}): ResolvedDependencies {
  const { root, packageDir, dependencies, packageInfos, lockInfo } = params;

  if (!lockInfo.pnpmGraph) {
    return { dependencies: resolveExternalDependencies(dependencies, packageInfos, lockInfo), complete: true };
  }

  const result = getPnpmImporterDependencies(lockInfo.pnpmGraph, getImporterPath(lockInfo, root, packageDir));
  return result ? { dependencies: result.dependencies, complete: !result.missing.length } : { dependencies: [], complete: false };
}

/**
 * Resolve the external dependencies installed by the repo root's package.json, for pnpm 6.0+ lock files.
 * Returns no dependencies for other lock files, or if pnpm didn't install the root's dependencies (it isn't in the
 * lock file's `importers`, as in Rush repos).
 */
export function resolveRootDependencies(params: { root: string; lockInfo: ParsedLock }): ResolvedDependencies {
  const { root, lockInfo } = params;
  const result = lockInfo.pnpmGraph && getPnpmImporterDependencies(lockInfo.pnpmGraph, getImporterPath(lockInfo, root, root));
  return result ? { dependencies: result.dependencies, complete: !result.missing.length } : { dependencies: [], complete: true };
}

/** Get a package directory's key in the pnpm lock file's `importers` */
function getImporterPath(lockInfo: ParsedLock, root: string, packageDir: string): string {
  return path.relative(getImportersDir(lockInfo, root), packageDir).replace(/\\/g, "/") || ".";
}

/**
 * pnpm `importers` keys are relative to the directory where pnpm ran. That's the lock file's directory (which may
 * be above `root`), except in Rush repos: pnpm runs in `common/temp`, and the lock file is kept in `common/config/rush`.
 */
function getImportersDir(lockInfo: ParsedLock, root: string): string {
  if (!lockInfo.lockFilePath) {
    return root;
  }
  const lockFileDir = path.dirname(lockInfo.lockFilePath);
  return lockFileDir.endsWith(path.join("common", "config", "rush")) ? path.join(lockFileDir, "..", "..", "temp") : lockFileDir;
}
