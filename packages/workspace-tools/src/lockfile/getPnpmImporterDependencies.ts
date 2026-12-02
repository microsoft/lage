import type { PnpmDependencyGraph } from "./types.js";

/**
 * Get the external packages that a pnpm workspace package installs, as sorted lock file keys such as
 * `foo@1.0.0` or `bar@2.0.0(react@18.3.1)`. This includes transitive dependencies and the dependencies of
 * linked workspace packages (also transitively), since changes to those can affect the package's tasks.
 *
 * Keys keep pnpm's peer dependency and patch suffixes, which identify exactly which variant of a package is
 * installed. A link to a directory that isn't a workspace package is returned as `link:<path>`.
 *
 * @param importerPath The package directory relative to the lock file's directory, with forward slashes, or `.`
 * @returns `undefined` if the package isn't in the lock file. Otherwise, the `dependencies`, and any `missing`
 * dependency keys that couldn't be found in the lock file (which means the result is incomplete).
 */
export function getPnpmImporterDependencies(
  graph: PnpmDependencyGraph,
  importerPath: string
): { dependencies: string[]; missing: string[] } | undefined {
  if (!graph.importers[importerPath]) {
    return undefined;
  }

  const dependencies = new Set<string>();
  const missing: string[] = [];
  const visitedImporters = new Set<string>([importerPath]);
  const pendingImporters = [importerPath];
  const pendingPackages: string[] = [];
  const addPackages = (keys: string[]) => {
    for (const key of keys) {
      if (!dependencies.has(key)) {
        dependencies.add(key);
        pendingPackages.push(key);
      }
    }
  };

  for (let current = pendingImporters.pop(); current !== undefined; current = pendingImporters.pop()) {
    const importer = graph.importers[current];
    if (!importer) {
      dependencies.add(`link:${current}`);
      continue;
    }
    addPackages(importer.dependencies);
    for (const link of importer.links) {
      if (!visitedImporters.has(link)) {
        visitedImporters.add(link);
        pendingImporters.push(link);
      }
    }
  }

  for (let key = pendingPackages.pop(); key !== undefined; key = pendingPackages.pop()) {
    const packageDependencies = graph.packages[key];
    if (packageDependencies) {
      addPackages(packageDependencies);
    } else {
      missing.push(key);
    }
  }

  return { dependencies: [...dependencies].sort(), missing: missing.sort() };
}
