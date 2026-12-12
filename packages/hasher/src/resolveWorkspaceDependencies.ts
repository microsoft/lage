import { resolveExternalDependencies } from "backfill-hasher";
import crypto from "crypto";
import path from "path";
import { getWorkspaceDependencies, type PackageInfos, type ParsedLock } from "workspace-tools";

/** Hash of each dependency graph record, by parsed lock file, since many packages share the same records */
const recordHashCache = new WeakMap<ParsedLock, Map<string, string>>();
/** Absolute directory of each workspace package */
const packageDirsCache = new WeakMap<PackageInfos, Set<string>>();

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
   * False if `lockInfo.dependencyGraph` doesn't fully describe the dependencies: the package, a linked workspace
   * package or some dependency keys are missing, or the lock file leaves out some dependencies (such as with pnpm's
   * `excludeLinksFromLockfile`). Callers should then treat any lock file change as a change to the package.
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
  const { dependencies, packageInfos, lockInfo } = params;

  if (!lockInfo.dependencyGraph) {
    const resolved = resolveExternalDependencies(dependencies, packageInfos, lockInfo);
    return { dependencies: resolved, fingerprint: [...resolved].sort(), complete: true };
  }

  return resolveFromGraph(params) ?? { dependencies: [], fingerprint: [], complete: false };
}

/**
 * Resolve the external dependencies installed by the repo root's package.json, if `lockInfo.dependencyGraph` is set.
 * Returns no dependencies if it isn't set, or in Rush repos (pnpm doesn't install the repo root there).
 * Otherwise pnpm always records the root, so the result is incomplete if the root isn't in the lock file.
 * If the lock file is above the root (pnpm's `lockfile-dir`), the root is recorded by its path relative to the
 * lock file's directory, and directories above the root aren't part of the workspace.
 */
export function resolveRootDependencies(params: {
  root: string;
  /** Workspace packages, to check that the ones the root links to are in the lock file */
  packageInfos: PackageInfos;
  lockInfo: ParsedLock;
}): ResolvedDependencies {
  if (!params.lockInfo.dependencyGraph) {
    return { dependencies: [], fingerprint: [], complete: true };
  }
  return (
    resolveFromGraph({ ...params, packageDir: params.root }) ?? {
      dependencies: [],
      fingerprint: [],
      complete: isRushLockFile(params.lockInfo),
    }
  );
}

/** Resolve a package's dependencies from `lockInfo.dependencyGraph`, or `undefined` if the package isn't in it */
function resolveFromGraph(params: {
  root: string;
  packageDir: string;
  packageInfos: PackageInfos;
  lockInfo: ParsedLock;
}): ResolvedDependencies | undefined {
  const { root, packageDir, packageInfos, lockInfo } = params;
  const graph = lockInfo.dependencyGraph!;
  const importersDir = getImportersDir(lockInfo, root);
  const result = getWorkspaceDependencies(graph, path.relative(importersDir, packageDir).replace(/\\/g, "/") || ".");
  if (!result) {
    return undefined;
  }

  // pnpm records every workspace package, so a link to one that isn't in the lock file means it's out of date.
  // Links to other directories (outside the workspace) don't install anything.
  const packageDirs = getPackageDirs(packageInfos);
  const linksToMissingWorkspace = result.dependencies.some(
    (dependency) => dependency.startsWith("link:") && packageDirs.has(path.resolve(importersDir, dependency.slice("link:".length)))
  );

  return {
    dependencies: result.dependencies,
    fingerprint: [hashEdges(lockInfo, result.edges)],
    complete: !graph.incomplete && !result.missing.length && !linksToMissingWorkspace,
  };
}

function getPackageDirs(packageInfos: PackageInfos): Set<string> {
  let packageDirs = packageDirsCache.get(packageInfos);
  if (!packageDirs) {
    packageDirs = new Set(Object.values(packageInfos).map((info) => path.resolve(path.dirname(info.packageJsonPath))));
    packageDirsCache.set(packageInfos, packageDirs);
  }
  return packageDirs;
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
  return isRushLockFile(lockInfo) ? path.join(lockFileDir, "..", "..", "temp") : lockFileDir;
}

function isRushLockFile(lockInfo: ParsedLock): boolean {
  return !!lockInfo.lockFilePath && path.dirname(lockInfo.lockFilePath).endsWith(path.join("common", "config", "rush"));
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
