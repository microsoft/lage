import path from "path";
import type {
  LockDependencyGraph,
  LockGraphDependencies,
  LockGraphNode,
  PnpmImporterDependencies,
  PnpmLockFile,
} from "./types.js";
import { stripPeerAndPatchSuffix } from "./stripPeerAndPatchSuffix.js";

type DependencyMap = PnpmImporterDependencies | Record<string, string> | undefined;

/**
 * Build the exact dependency graph of a pnpm lockfileVersion 6.0 or 9.0 lock file.
 * Dependency references are converted to lock file keys with the same rules pnpm uses.
 */
export function createPnpmDependencyGraph(lockFile: PnpmLockFile, lockfileVersion: number): LockDependencyGraph {
  const getKey = lockfileVersion >= 9 ? getDependencyKeyV9 : getDependencyKeyV6;
  // Without a prototype, a path such as `constructor` isn't found as an inherited property
  const graph: LockDependencyGraph = { workspaces: Object.create(null), packages: Object.create(null) };
  let missingReference = false;

  // 9.0 stores dependency edges in `snapshots`. 6.0 stores them in `packages`.
  const entries: Record<
    string,
    { dependencies?: Record<string, string>; optionalDependencies?: Record<string, string> } | null
  > = (lockfileVersion >= 9 ? lockFile.snapshots : lockFile.packages) ?? {};
  for (const [key, entry] of Object.entries(entries)) {
    const { dependencies, links } = collectDependencies([entry?.dependencies, entry?.optionalDependencies], getKey);
    // Links from installed packages (such as overrides with `link:`) are relative to the lock file's directory
    const node: LockGraphNode = { dependencies, links: joinLinks(".", links) };
    let packageEntry = lockFile.packages?.[key];
    if (lockfileVersion >= 9 && !packageEntry) {
      // 9.0 stores resolutions in `packages`, keyed without the peer dependency and patch suffix. The exact key
      // is tried first, since a tarball path can end in parentheses that aren't a suffix.
      packageEntry = lockFile.packages?.[stripPeerAndPatchSuffix(key)];
      // Every 9.0 snapshot has a resolution. If it can't be found, a contents change could be missed.
      missingReference = missingReference || !packageEntry;
    }
    const resolution = getResolution(packageEntry);
    if (resolution) {
      node.resolution = resolution;
    }
    graph.packages[key] = node;
  }

  for (const [importerPath, importer] of Object.entries(lockFile.importers ?? { ".": lockFile })) {
    // The sections are combined on purpose. Tasks run with devDependencies installed, so moving a dependency
    // between sections doesn't change what's installed. The package's own package.json change is in its hash.
    const { dependencies, links, missing } = collectDependencies(
      [importer?.dependencies, importer?.devDependencies, importer?.optionalDependencies],
      getKey
    );
    missingReference = missingReference || missing;
    // Links from workspace packages are relative to the workspace package's directory
    graph.workspaces[importerPath] = { dependencies, links: joinLinks(importerPath, links) };
  }

  // A dependency without a resolved version, or a 9.0 snapshot without a resolution, means the lock file is out
  // of date or invalid
  if (missingReference || lockFile.settings?.excludeLinksFromLockfile) {
    graph.incomplete = true;
  }

  return graph;
}

/**
 * Convert link paths relative to `baseDir` to paths relative to the lock file's directory.
 * Absolute paths (such as a link to another drive on Windows) are kept unchanged.
 */
function joinLinks(baseDir: string, links: { [name: string]: string }): { [name: string]: string } {
  return Object.fromEntries(
    Object.entries(links).map(([name, link]) => [
      name,
      path.win32.isAbsolute(link) ? link : path.posix.join(baseDir, link),
    ])
  );
}

/**
 * Get the tarball URL and integrity checksum of an installed package, if the lock file has them.
 * Both can change without changing the package's key: a tarball URL or file can be replaced, and a registry
 * package's contents can differ between registries.
 */
function getResolution(
  packageEntry: { resolution?: { tarball?: string; integrity?: string } } | undefined
): LockGraphNode["resolution"] {
  const { tarball, integrity } = packageEntry?.resolution ?? {};
  if (!tarball && !integrity) {
    return undefined;
  }
  return { ...(tarball && { tarball }), ...(integrity && { integrity }) };
}

/**
 * Each dependency's key (or `link:` path), by the name it's installed under.
 * `missing` is true if a dependency has no resolved version.
 */
function collectDependencies(
  sections: DependencyMap[],
  getKey: (name: string, reference: string) => string
): { dependencies: LockGraphDependencies; links: { [name: string]: string }; missing: boolean } {
  const dependencies: LockGraphDependencies = {};
  const links: { [name: string]: string } = {};
  let missing = false;
  for (const section of sections) {
    for (const [name, spec] of Object.entries(section ?? {})) {
      const reference = typeof spec === "string" ? spec : spec?.version;
      if (!reference) {
        missing = true;
        continue;
      }
      if (reference.startsWith("link:")) {
        links[name] = reference.slice("link:".length);
      } else {
        dependencies[name] = getKey(name, reference);
      }
    }
  }
  return { dependencies, links, missing };
}

/**
 * Convert a lockfileVersion 9.0 dependency reference to its `snapshots` key.
 * Mirrors `refToRelative` from pnpm 9's `@pnpm/dependency-path`: aliases (`string-width@4.2.3`) and scoped
 * references are already keys, and other references are prefixed with the dependency name.
 */
function getDependencyKeyV9(name: string, reference: string): string {
  if (reference.startsWith("@")) {
    return reference;
  }
  const atIndex = reference.indexOf("@");
  if (atIndex === -1) {
    return `${name}@${reference}`;
  }
  const colonIndex = reference.indexOf(":");
  const parenIndex = reference.indexOf("(");
  const isKey = (colonIndex === -1 || atIndex < colonIndex) && (parenIndex === -1 || atIndex < parenIndex);
  return isKey ? reference : `${name}@${reference}`;
}

/**
 * Convert a lockfileVersion 6.0 dependency reference to its `packages` key.
 * Mirrors `refToRelative` from pnpm 8's `@pnpm/dependency-path`: `file:` and path-like references
 * (aliases such as `/string-width@4.2.3`, git dependencies such as `github.com/owner/repo/<sha>`) are already keys,
 * and other references are registry versions keyed as `/name@version`.
 */
function getDependencyKeyV6(name: string, reference: string): string {
  if (reference.startsWith("file:")) {
    return reference;
  }
  const parenIndex = reference.indexOf("(");
  const hasPath = parenIndex === -1 ? reference.includes("/") : reference.lastIndexOf("/", parenIndex) !== -1;
  return hasPath ? reference : `/${name}@${reference}`;
}
