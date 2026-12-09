import { resolveExternalDependencies } from "backfill-hasher";
import crypto from "crypto";
import path from "path";
import { getWorkspaceDependencies, type PackageInfos, type ParsedLock } from "workspace-tools";

/** Hash of each dependency graph record, by parsed lock file, since many packages share the same records */
const recordHashCache = new WeakMap<ParsedLock, Map<string, string>>();

export interface ResolvedDependencies {
  /** External dependencies as `name@version` strings, or exact lock file keys (which can include peer or patch suffixes) */
  dependencies: string[];
  /**
   * Sorted strings to hash or compare to detect changes to the resolved dependencies. With `lockInfo.dependencyGraph`,
   * this is one hash of the graph's records for each reachable workspace package and installed package, which list
   * each dependency name and what it resolves to (see `getWorkspaceDependencies`). So it also changes when a dependency
   * switches to a version that's reachable elsewhere. Otherwise, it's the sorted `dependencies`.
   */
  fingerprint: string[];
  /**
   * False if `lockInfo.dependencyGraph` doesn't fully describe the dependencies (the package or some
   * dependency keys are missing). Callers should then treat any lock file change as a change to the package.
   */
  complete: boolean;
}

/**
 * Resolve a workspace package's external dependencies, including transitive dependencies, using the lock file.
 *
 * If `lockInfo.dependencyGraph` is set (currently only for pnpm lockfileVersion 6.0 and 9.0), this returns the lock
 * file keys installed by the package and by the workspace packages it links to (transitively), including peer
 * dependency and patch variants. pnpm lock files don't contain package.json ranges, so the range-based lookup used
 * otherwise can't be used for them.
 */
export function resolveWorkspaceDependencies(params: {
  /** Monorepo root, used as the lock file's directory if `lockInfo.lockFilePath` isn't set */
  root: string;
  /** Absolute package directory */
  packageDir: string;
  /** package.json `dependencies` and `devDependencies`, for the range-based lookup when `lockInfo.dependencyGraph` isn't set */
  dependencies: Record<string, string>;
  packageInfos: PackageInfos;
  lockInfo: ParsedLock;
}): ResolvedDependencies {
  const { root, packageDir, dependencies, packageInfos, lockInfo } = params;

  if (!lockInfo.dependencyGraph) {
    const resolved = resolveExternalDependencies(dependencies, packageInfos, lockInfo);
    return { dependencies: resolved, fingerprint: [...resolved].sort(), complete: true };
  }

  const result = getWorkspaceDependencies(lockInfo.dependencyGraph, getImporterPath(lockInfo, root, packageDir));
  return result
    ? { dependencies: result.dependencies, fingerprint: [hashEdges(lockInfo, result.edges)], complete: !result.missing.length }
    : { dependencies: [], fingerprint: [], complete: false };
}

/**
 * Resolve the external dependencies installed by the repo root's package.json, if `lockInfo.dependencyGraph` is set.
 * Returns no dependencies if it isn't set, or if the root's dependencies weren't installed (it isn't a workspace
 * in the lock file, as in Rush repos).
 */
export function resolveRootDependencies(params: { root: string; lockInfo: ParsedLock }): ResolvedDependencies {
  const { root, lockInfo } = params;
  const result = lockInfo.dependencyGraph && getWorkspaceDependencies(lockInfo.dependencyGraph, getImporterPath(lockInfo, root, root));
  return result
    ? { dependencies: result.dependencies, fingerprint: [hashEdges(lockInfo, result.edges)], complete: !result.missing.length }
    : { dependencies: [], fingerprint: [], complete: true };
}

/** Get a package directory's key in the lock file's workspaces (pnpm `importers`) */
function getImporterPath(lockInfo: ParsedLock, root: string, packageDir: string): string {
  return path.relative(getImportersDir(lockInfo, root), packageDir).replace(/\\/g, "/") || ".";
}

/**
 * pnpm workspace keys are relative to the directory where pnpm ran. That's the lock file's directory (which may
 * be above `root`), except in Rush repos: pnpm runs in `common/temp`, and the lock file is kept in `common/config/rush`.
 */
function getImportersDir(lockInfo: ParsedLock, root: string): string {
  if (!lockInfo.lockFilePath) {
    return root;
  }
  const lockFileDir = path.dirname(lockInfo.lockFilePath);
  return lockFileDir.endsWith(path.join("common", "config", "rush")) ? path.join(lockFileDir, "..", "..", "temp") : lockFileDir;
}

/**
 * Hash a package's sorted edge records into one string, so hashing each target doesn't repeat this work.
 * Each record is hashed once per lock file, and the package's hash combines the record hashes in order.
 */
function hashEdges(lockInfo: ParsedLock, edges: string[]): string {
  let recordHashes = recordHashCache.get(lockInfo);
  if (!recordHashes) {
    recordHashes = new Map();
    recordHashCache.set(lockInfo, recordHashes);
  }
  const cache = recordHashes;
  const hashes = edges.map((record) => {
    let recordHash = cache.get(record);
    if (recordHash === undefined) {
      recordHash = crypto.createHash("sha1").update(record).digest("hex");
      cache.set(record, recordHash);
    }
    return recordHash;
  });
  // Record hashes have a fixed length, so joining them is unambiguous
  return crypto.createHash("sha1").update(hashes.join("")).digest("hex");
}
