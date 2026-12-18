import type { Logger } from "@lage-run/logger";
import type { Target } from "@lage-run/target-graph";
import fs from "fs";
import { hash } from "glob-hasher";
import path from "path";
import {
  createDependencyMap,
  type DependencyMap,
  getPackageInfo,
  getPackageInfosAsync,
  type PackageInfos,
  type ParsedLock,
  parseLockFile,
} from "workspace-tools";
import { FileHasher } from "./FileHasher.js";
import { PackageTree } from "./PackageTree.js";
import { getInputFiles } from "./getInputFiles.js";
import { hashStrings } from "./hashStrings.js";
import { globAsyncCached } from "./globAsyncCached.js";
import { resolveRootDependencies, resolveWorkspaceDependencies } from "./resolveWorkspaceDependencies.js";

export interface TargetHasherOptions {
  root: string;
  /** Complete package metadata for this root and invocation. Omit to discover packages during initialization. */
  packageInfos?: PackageInfos;
  environmentGlob: string[];
  cacheKey?: string;
  cliArgs?: string[];
  // "never" means no structured data arguments are used
  logger?: Logger<never, never>;
}

export interface TargetManifest {
  id: string;
  hash: string;
  globalInputsHash: string;
  dependency: Record<string, string>;
  fileHasher: FileHasher;
  files: Record<
    string,
    {
      mtimeMs: number;
      size: number;
      hash: string;
    }
  >;
}

/**
 * TargetHasher is a class that can be used to generate a hash of a target.
 * It uses `glob-hasher` internally.
 */
export class TargetHasher {
  private logger: Logger<never, never> | undefined;
  private fileHasher: FileHasher;
  public packageTree: PackageTree | undefined;

  private initializedPromise: Promise<unknown> | undefined;

  private packageInfos: PackageInfos = {};
  private globalInputsHash: Record<string, string> | undefined;
  private lockInfo: ParsedLock | undefined;
  private targetHashes: Record<string, string> = {};
  /** Package metadata and the parsed lockfile are fixed for this hasher's lifetime. */
  private resolvedDependenciesCache = new Map<string, readonly string[]>();
  /**
   * Fingerprint of the dependencies installed by the repo root's package.json (when the lock file has a dependency
   * graph), which can affect every package's tasks
   */
  private rootDependencies: readonly string[] = [];
  private lockFileHash: string | undefined;

  public dependencyMap: DependencyMap = {
    dependencies: new Map(),
    dependents: new Map(),
  };

  constructor(private options: TargetHasherOptions) {
    const { root, logger } = options;
    this.logger = logger;

    this.fileHasher = new FileHasher({
      root,
    });
  }

  private ensureInitialized(): void {
    if (!this.initializedPromise) {
      throw new Error("TargetHasher is not initialized");
    }
  }

  public async initialize(): Promise<void> {
    const { environmentGlob, root } = this.options;

    if (this.initializedPromise) {
      await this.initializedPromise;
      return;
    }

    this.initializedPromise = Promise.all([
      this.fileHasher
        .readManifest()
        .then(() => globAsyncCached(environmentGlob, { cwd: root }))
        .then((files) => this.fileHasher.hash(files))
        .then((h) => (this.globalInputsHash = h)),

      (this.options.packageInfos ? Promise.resolve(this.options.packageInfos) : getPackageInfosAsync(root)).then((packageInfos) => {
        if (Object.keys(packageInfos).length) {
          this.packageInfos = packageInfos;
        } else {
          const rootInfo = getPackageInfo(root);
          if (rootInfo) {
            this.packageInfos = { [rootInfo.name]: rootInfo };
          }
        }

        this.dependencyMap = createDependencyMap(this.packageInfos, { withDevDependencies: true, withPeerDependencies: false });
        this.packageTree = new PackageTree({
          root,
          packageInfos: this.packageInfos,

          // TODO: (optimization) false if process.env.TF_BUILD || process.env.CI
          includeUntracked: true,
        });

        return this.packageTree.initialize();
      }),

      parseLockFile(root).then((lockInfo) => {
        this.lockInfo = lockInfo;
      }),
    ]).then(() => {
      // Checking the root's links needs the workspace packages, so this waits for both
      const lockInfo = this.lockInfo!;
      if (lockInfo.dependencyGraph?.incomplete) {
        this.logger?.warn(
          `${lockInfo.lockFilePath ?? "The lock file"} leaves out some dependencies (such as with pnpm's excludeLinksFromLockfile setting), so any lock file change will invalidate every package's cache.`
        );
      }
      const { fingerprint, complete } = resolveRootDependencies({ root, packageInfos: this.packageInfos, lockInfo });
      this.rootDependencies = complete ? fingerprint : [...fingerprint, this.getIncompleteLockFileHash("the repo root")].sort();
    });

    await this.initializedPromise;

    if (this.logger !== undefined) {
      const globalInputsHash = hashStrings(Object.values(this.globalInputsHash ?? {}));
      this.logger.verbose(`Global inputs hash: ${globalInputsHash}`);
      if (this.rootDependencies.length) {
        this.logger.verbose(`Repo root dependencies hash: ${hashStrings([...this.rootDependencies])}`);
      }
    }
  }

  public async hash(target: Target): Promise<string> {
    this.ensureInitialized();

    const { root } = this.options;

    if (target.cwd === root && target.cache) {
      if (!target.inputs) {
        throw new Error(`No "inputs" specified for target "${target.id}"; cannot cache.`);
      }

      const files = await globAsyncCached(target.inputs, { cwd: root });
      const fileFashes = hash(files, { cwd: root }) ?? {};

      const hashes = Object.values(fileFashes) as string[];

      return hashStrings(hashes);
    }

    // 1. add hash of target's inputs
    // 2. add hash of target packages' internal and external deps
    const resolvedDependencies = this.getResolvedDependencies(target.packageName!);

    const files = getInputFiles(target, this.dependencyMap, this.packageTree!);
    const fileHashes = this.fileHasher.hash(files) ?? {}; // this list is sorted by file name

    // get target hashes
    const targetDepHashes = target.dependencies?.sort().map((targetDep) => this.targetHashes[targetDep]);

    const globalFileHashes = await this.getEnvironmentGlobHashes(root, target);

    const combinedHashes = [
      // Environmental hashes
      ...Object.values(globalFileHashes),
      ...this.rootDependencies,
      `${target.id}|${JSON.stringify(this.options.cliArgs)}`,
      this.options.cacheKey || "",

      // File content hashes based on target.inputs
      ...Object.values(fileHashes),

      // Dependency hashes
      ...resolvedDependencies,
      ...targetDepHashes,
    ].filter(Boolean);

    const hashString = hashStrings(combinedHashes);

    this.targetHashes[target.id] = hashString;

    return hashString;
  }

  private getResolvedDependencies(packageName: string): readonly string[] {
    const cached = this.resolvedDependenciesCache.get(packageName);
    if (cached !== undefined) {
      return cached;
    }

    const { dependencies, devDependencies, packageJsonPath } = this.packageInfos[packageName];
    const allDependencies: Record<string, string> = {
      ...dependencies,
      ...devDependencies,
    };
    const internalDeps = Object.keys(allDependencies).filter((dep) => this.packageInfos[dep]);
    const { fingerprint: externalDeps, complete } = resolveWorkspaceDependencies({
      root: this.options.root,
      packageDir: path.dirname(packageJsonPath),
      dependencies: allDependencies,
      packageInfos: this.packageInfos,
      lockInfo: this.lockInfo!,
    });
    if (!complete) {
      externalDeps.push(this.getIncompleteLockFileHash(`"${packageName}"`));
    }
    const resolvedDependencies = [...internalDeps, ...externalDeps].sort();
    this.resolvedDependenciesCache.set(packageName, resolvedDependencies);

    return resolvedDependencies;
  }

  /**
   * Get a hash of the whole lock file, for a package whose dependencies the lock file doesn't fully describe.
   * This makes any lock file change invalidate the package's cache.
   */
  private getIncompleteLockFileHash(description: string): string {
    const lockFilePath = this.lockInfo?.lockFilePath;
    // An incomplete dependency graph affects every package, so it's reported once when initializing instead
    if (!this.lockInfo?.dependencyGraph?.incomplete) {
      this.logger?.warn(
        `Could not find all dependencies of ${description} in ${lockFilePath ?? "the lock file"}, so any lock file change will invalidate its cache.`
      );
    }
    if (this.lockFileHash === undefined) {
      this.lockFileHash = lockFilePath ? hashStrings(fs.readFileSync(lockFilePath, "utf8")) : hashStrings(JSON.stringify(this.lockInfo));
    }
    return this.lockFileHash;
  }

  private async getEnvironmentGlobHashes(root: string, target: Target): Promise<Record<string, string>> {
    const globalFileHashes = target.environmentGlob
      ? this.fileHasher.hash(await globAsyncCached(target.environmentGlob, { cwd: root }))
      : (this.globalInputsHash ?? {});

    return globalFileHashes;
  }

  public cleanup(): void {
    this.fileHasher.writeManifest();
  }
}
