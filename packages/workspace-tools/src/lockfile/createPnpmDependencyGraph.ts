import path from "path";
import type { LockDependencyGraph, PnpmImporterDependencies, PnpmLockFile } from "./types.js";

type DependencyMap = PnpmImporterDependencies | Record<string, string> | undefined;

/**
 * Build the exact dependency graph of a pnpm lockfileVersion 6.0 or 9.0 lock file.
 * Dependency references are converted to lock file keys with the same rules pnpm uses.
 */
export function createPnpmDependencyGraph(lockFile: PnpmLockFile, lockfileVersion: number): LockDependencyGraph {
  const getKey = lockfileVersion >= 9 ? getDependencyKeyV9 : getDependencyKeyV6;
  const graph: LockDependencyGraph = { workspaces: {}, packages: {} };

  // 9.0 stores dependency edges in `snapshots`. 6.0 stores them in `packages`.
  const entries: Record<
    string,
    { dependencies?: Record<string, string>; optionalDependencies?: Record<string, string> } | null
  > = (lockfileVersion >= 9 ? lockFile.snapshots : lockFile.packages) ?? {};
  for (const [key, entry] of Object.entries(entries)) {
    graph.packages[key] = collectKeys([entry?.dependencies, entry?.optionalDependencies], getKey).dependencies;
  }

  for (const [importerPath, importer] of Object.entries(lockFile.importers ?? { ".": lockFile })) {
    const { dependencies, links } = collectKeys(
      [importer?.dependencies, importer?.devDependencies, importer?.optionalDependencies],
      getKey
    );
    graph.workspaces[importerPath] = {
      dependencies,
      // Link paths are relative to the importer's directory
      links: links.map((link) => path.posix.join(importerPath, link)),
    };
  }

  return graph;
}

function collectKeys(
  sections: DependencyMap[],
  getKey: (name: string, reference: string) => string
): { dependencies: string[]; links: string[] } {
  const dependencies = new Set<string>();
  const links = new Set<string>();
  for (const section of sections) {
    for (const [name, spec] of Object.entries(section ?? {})) {
      const reference = typeof spec === "string" ? spec : spec?.version;
      if (!reference) {
        continue;
      }
      if (reference.startsWith("link:")) {
        links.add(reference.slice("link:".length));
      } else {
        dependencies.add(getKey(name, reference));
      }
    }
  }
  return { dependencies: [...dependencies], links: [...links] };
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
