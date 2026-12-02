import { resolveExternalDependencies } from "backfill-hasher";
import path from "path";
import { getPnpmImporterDependencies, type PackageInfos, type ParsedLock } from "workspace-tools";

/**
 * Resolve a workspace package's external dependencies, including transitive dependencies, using the lock file.
 *
 * For pnpm (lockfileVersion 6.0+), this returns the exact lock file keys the package's importer entry installs,
 * including peer dependency and patch variants. pnpm lock files don't contain package.json ranges, so the
 * range-based lookup used for other lock files can't resolve pnpm dependencies.
 *
 * @returns Unsorted `name@version` strings (pnpm keys may include variant suffixes)
 */
export function resolveWorkspaceDependencies(params: {
  /** Monorepo root, where the lock file is expected */
  root: string;
  /** Absolute package directory */
  packageDir: string;
  /** package.json `dependencies` and `devDependencies`, for lock files without importer entries */
  dependencies: Record<string, string>;
  packageInfos: PackageInfos;
  lockInfo: ParsedLock;
}): string[] {
  const { root, packageDir, dependencies, packageInfos, lockInfo } = params;

  if (lockInfo.pnpmLockFile) {
    const importerPath = path.relative(root, packageDir).replace(/\\/g, "/") || ".";
    const pnpmDependencies = getPnpmImporterDependencies(lockInfo.pnpmLockFile, importerPath);
    if (pnpmDependencies) {
      return pnpmDependencies;
    }
  }

  return resolveExternalDependencies(dependencies, packageInfos, lockInfo);
}
