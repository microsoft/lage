import type { PnpmImporterDependencies, PnpmLockFile } from "./types.js";

/**
 * Get the external packages that a pnpm workspace importer (package directory) installs, including transitive
 * dependencies, as sorted lock file keys such as `foo@1.0.0` or `bar@2.0.0(react@18.3.1)`.
 *
 * Keys keep pnpm's peer dependency and patch suffixes, which identify exactly which variant of a package is
 * installed. (The normalized `ParsedLock` merges those variants, so it can't be used for this.)
 * Workspace links are excluded. Supports lockfileVersion 6.0 and 9.0.
 *
 * @param importerPath Importer key: the package directory relative to the lock file, with forward slashes, or `.`
 * @returns Sorted keys, or undefined if the lock file has no entry for the importer
 */
export function getPnpmImporterDependencies(lockFile: PnpmLockFile, importerPath: string): string[] | undefined {
  const importer = lockFile.importers?.[importerPath];
  if (!importer) {
    return undefined;
  }

  // 9.0 stores dependency edges in `snapshots`. 6.0 stores them in `packages`, with keys prefixed by "/".
  const entries: Record<
    string,
    { dependencies?: Record<string, string>; optionalDependencies?: Record<string, string> }
  > = lockFile.snapshots ?? lockFile.packages ?? {};
  const keyPrefix = lockFile.snapshots ? "" : "/";

  const visited = new Set<string>();
  const pending: string[] = [];
  const addDependencies = (dependencies: PnpmImporterDependencies | Record<string, string> | undefined) => {
    for (const [name, spec] of Object.entries(dependencies ?? {})) {
      const version = typeof spec === "string" ? spec : spec?.version;
      const key = version && getDependencyKey(name, version, keyPrefix);
      if (key && !visited.has(key)) {
        visited.add(key);
        pending.push(key);
      }
    }
  };

  addDependencies(importer.dependencies);
  addDependencies(importer.devDependencies);
  addDependencies(importer.optionalDependencies);
  for (let key = pending.pop(); key !== undefined; key = pending.pop()) {
    addDependencies(entries[key]?.dependencies);
    addDependencies(entries[key]?.optionalDependencies);
  }

  return [...visited].sort();
}

/**
 * Convert a dependency's resolved version to its lock file key, following pnpm's `refToRelative`:
 * an npm alias (`foo: npm:bar@1.0.0`) resolves to `bar@1.0.0`, and other versions are keyed as `name@version`.
 * Returns undefined for workspace links.
 */
function getDependencyKey(name: string, version: string, keyPrefix: string): string | undefined {
  if (version.startsWith("link:")) {
    return undefined;
  }
  if (version.startsWith("@") || version.startsWith("/")) {
    return version;
  }

  const atIndex = version.indexOf("@");
  const colonIndex = version.indexOf(":");
  const parenIndex = version.indexOf("(");
  const isAlias =
    atIndex !== -1 && (colonIndex === -1 || atIndex < colonIndex) && (parenIndex === -1 || atIndex < parenIndex);
  return isAlias ? keyPrefix + version : `${keyPrefix}${name}@${version}`;
}
