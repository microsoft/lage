export type Dependencies = { [key in string]: string };

export type LockDependency = {
  version: string;
  dependencies?: Dependencies;
};

export type ParsedLock = {
  type: "success" | "merge" | "conflict";
  object: {
    [key in string]: LockDependency;
  };
  /** Absolute path of the lock file, when known (set by `parseLockFile`, or by `parsePnpmLockContent` when given a path) */
  lockFilePath?: string;
  /**
   * Exact dependency graph of the lock file. Currently this is only built for pnpm lockfileVersion 6.0 and 9.0, but
   * other lock file formats could be supported later.
   * Unlike `object`, this keeps each distinct install of a package separate, such as pnpm peer dependency and
   * patch variants. See `getWorkspaceDependencies`.
   */
  dependencyGraph?: LockDependencyGraph;
};

/**
 * Exact dependency graph from a lock file. Each package key identifies one distinct install of a package, including
 * its peer dependency and patch variant. The key format depends on the lock file format, so treat keys as opaque.
 * For pnpm, keys are dependency paths such as `foo@1.0.0(react@18.3.1)`.
 */
export interface LockDependencyGraph {
  /** Workspace packages, keyed by directory relative to the lock file's directory, with `/` separators (`.` for the root) */
  workspaces: { [workspacePath: string]: LockGraphNode };
  /** Installed packages, keyed by the package's key */
  packages: { [key: string]: LockGraphNode };
  /**
   * True if the lock file leaves out some dependencies, so no result from this graph is complete.
   * pnpm leaves out `link:` dependencies when its `excludeLinksFromLockfile` setting is on.
   */
  incomplete?: boolean;
}

/**
 * Dependencies by the name they're installed under, which differs from the package name for aliases.
 * Each value is the key of the package that the name resolves to.
 */
export type LockGraphDependencies = { [name: string]: string };

/** Dependencies of a workspace package or an installed package in a {@link LockDependencyGraph} */
export interface LockGraphNode {
  /** Installed (non-workspace) packages, by dependency name (including optional dependencies) */
  dependencies: LockGraphDependencies;
  /**
   * Linked directories, by dependency name, relative to the lock file's directory (usually workspace packages).
   * Installed packages can have links too, such as when an override replaces a dependency with a `link:`.
   */
  links: { [name: string]: string };
  /**
   * Where an installed package's contents come from: its tarball URL (for a tarball other than the registry, such
   * as `file:foo.tgz`) and its integrity checksum. These can change without changing the package's key.
   */
  resolution?: { tarball?: string; integrity?: string };
}

/** pnpm `pnpm-lock.yaml` format */
export interface PnpmLockFile {
  /** Lockfile format version, e.g. `5.4`, `'6.0'` or `'9.0'`. */
  lockfileVersion?: number | string;
  /** Settings that pnpm used to write the lock file (lockfileVersion 6.0 and later) */
  settings?: { excludeLinksFromLockfile?: boolean };
  /** Resolution metadata. In lockfileVersion 6.0 and earlier this also holds dependency edges. */
  packages?: { [name: string]: any };
  /** Dependency edges in lockfileVersion 9.0 and later. */
  snapshots?: {
    [name: string]: { name?: string; dependencies?: Dependencies; optionalDependencies?: Dependencies };
  };
  /**
   * Workspace packages, keyed by their path relative to the lockfile root (`.`, `packages/foo`).
   * Present in monorepo (and all 9.0) lockfiles. Unlike `packages`/`snapshots` these have no
   * published `name@version`; their dependency edges are recorded as `{ specifier, version }`.
   */
  importers?: { [importerPath: string]: PnpmImporter };
  /** Dependencies of a single-project lock file (lockfileVersion 6.0 writes these instead of `importers`) */
  dependencies?: PnpmImporterDependencies;
  devDependencies?: PnpmImporterDependencies;
  optionalDependencies?: PnpmImporterDependencies;
}

/** A single `importers` entry (one workspace package) in a pnpm lockfile. */
export interface PnpmImporter {
  /** The workspace package's `dependencies`. */
  dependencies?: PnpmImporterDependencies;
  /** The workspace package's `devDependencies`. */
  devDependencies?: PnpmImporterDependencies;
  /** The workspace package's `optionalDependencies`. */
  optionalDependencies?: PnpmImporterDependencies;
}

/**
 * Importer dependency edges. In lockfileVersion 6.0/9.0 each value is a `{ specifier, version }`
 * object; older lockfiles use a bare version string.
 */
export type PnpmImporterDependencies = {
  [name: string]: { specifier?: string; version?: string } | string;
};

export interface NpmWorkspacesInfo {
  version: string;
  workspaces: { packages: string[] };
}

export interface NpmSymlinkInfo {
  resolved: string; // Where the package is  resolved from.
  link: boolean; // A flag to indicate that this is a symbolic link.
  integrity?: "sha512" | "sha1";
  dev?: boolean;
  optional?: boolean;
  devOptional?: boolean;
  dependencies?: { [key: string]: LockDependency };
}

/** npm `package-lock.json` format */
export interface NpmLockFile {
  name: string;
  version: string;
  lockfileVersion?: 1 | 2 | 3; // 1: v5, v6; 2: backwards compatible v7; 3: non-backwards compatible v7
  requires?: boolean;
  packages?: {
    ""?: NpmWorkspacesInfo; // Monorepo root
  } & { [key: string]: NpmSymlinkInfo | LockDependency };
  dependencies?: { [key: string]: LockDependency };
}

/** Yarn Berry (v2+) `yarn.lock` YAML format */
export interface BerryLockFile {
  __metadata: any;
  [key: string]: {
    version: string;
    dependencies: {
      [dependency: string]: string;
    };
  };
}
