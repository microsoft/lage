import { resolveRootDependencies, resolveWorkspaceDependencies, type ResolvedDependencies } from "@lage-run/hasher";
import type { TargetLogger } from "@lage-run/reporters";
import fs from "fs";
import path from "path";
import { getFileFromRef, git, type PackageInfos, type ParsedLock, parsePnpmLockContent } from "workspace-tools";

/** Lock file handled by {@link getLockfileChangedPackages}, relative to the repo root */
export const pnpmLockfile = "pnpm-lock.yaml";

/**
 * Matches a YAML document start marker line: `---` alone or followed by whitespace and more content (such as a
 * comment). pnpm 11+ can write an "env" document before the main lock file document.
 */
const yamlDocumentSeparator = /^---(?:[ \t].*)?$/gm;

/**
 * Get the text of every YAML document before the last one, which is the only one parsed for the dependency graph.
 * Line endings are normalized, because the working tree copy can have CRLF line endings (git's `core.autocrlf`).
 */
function getLeadingDocuments(content: string): string {
  const normalized = content.replace(/\r\n/g, "\n");
  const separators = [...normalized.matchAll(yamlDocumentSeparator)];
  return separators.length ? normalized.slice(0, separators[separators.length - 1].index) : "";
}

/**
 * Compare each workspace package's resolved external dependencies (including transitive ones and those of linked
 * workspace packages) in `pnpm-lock.yaml` between the merge base with `since` and the working tree. This compares the
 * same fingerprint as the cache hasher (which includes which dependency name resolves to which package), so the
 * selected packages match the packages whose cache keys change.
 *
 * @returns Names of packages whose resolved dependencies changed, or `undefined` if all packages should be
 * considered changed: the repo root's dependencies changed (they're available to every package), or the lock
 * file couldn't be compared (added, deleted, unreadable, unparseable, older than lockfileVersion 6.0, or written
 * with pnpm's `excludeLinksFromLockfile` setting, which leaves out some dependencies), or a document before
 * the main lock file document (such as pnpm 11's env document) changed.
 */
export function getLockfileChangedPackages(params: {
  root: string;
  /** Ref that the changed files were compared with (see `ChangedFiles`) */
  fromRef: string;
  packageInfos: PackageInfos;
  logger: TargetLogger;
}): string[] | undefined {
  const { root, fromRef, packageInfos, logger } = params;

  try {
    const mergeBase = git(["merge-base", fromRef, "HEAD"], {
      description: `Getting merge base of ${fromRef} and HEAD`,
      throwOnError: true,
      cwd: root,
    }).stdout.trim();
    // "./" makes git resolve the path from `root` instead of the git repo root (which can be a parent of `root`)
    const baseContent = getFileFromRef({ filePath: `./${pnpmLockfile}`, ref: mergeBase, cwd: root });
    const lockfilePath = path.join(root, pnpmLockfile);
    if (baseContent === undefined || !fs.existsSync(lockfilePath)) {
      logger.verbose(`${pnpmLockfile} was added or deleted since ${fromRef}, so all packages are considered changed`);
      return undefined;
    }

    const currentContent = fs.readFileSync(lockfilePath, "utf8");
    // Only the last document is parsed, so a change in an earlier one can't be attributed to packages
    if (getLeadingDocuments(baseContent) !== getLeadingDocuments(currentContent)) {
      logger.verbose(`A document before the main document of ${pnpmLockfile} changed, so all packages are considered changed`);
      return undefined;
    }

    const baseLock = parsePnpmLockContent(baseContent, lockfilePath);
    const currentLock = parsePnpmLockContent(currentContent, lockfilePath);
    if (!baseLock.dependencyGraph || !currentLock.dependencyGraph) {
      logger.verbose(`${pnpmLockfile} has no dependency graph (lockfileVersion 5.x or earlier), so all packages are considered changed`);
      return undefined;
    }
    if (baseLock.dependencyGraph.incomplete || currentLock.dependencyGraph.incomplete) {
      logger.verbose(
        `${pnpmLockfile} leaves out some dependencies (pnpm's excludeLinksFromLockfile setting), so all packages are considered changed`
      );
      return undefined;
    }

    // Packages whose dependencies the lock file doesn't fully describe are considered changed (as in the cache hasher).
    // The fingerprint doesn't need package metadata such as `os`, `cpu`, `libc`, or `engines`: pnpm copies it from the
    // package's own package.json, so it can only change along with the version, tarball, or integrity.
    const hasChanged = (resolve: (lockInfo: ParsedLock) => ResolvedDependencies): boolean => {
      const [base, current] = [resolve(baseLock), resolve(currentLock)];
      return !base.complete || !current.complete || base.fingerprint.join("\n") !== current.fingerprint.join("\n");
    };

    if (hasChanged((lockInfo) => resolveRootDependencies({ root, packageInfos, lockInfo }))) {
      logger.verbose(`Repo root dependencies changed in ${pnpmLockfile}, so all packages are considered changed`);
      return undefined;
    }

    const changedPackages = Object.entries(packageInfos)
      .filter(([, info]) =>
        hasChanged((lockInfo) =>
          resolveWorkspaceDependencies({
            root,
            packageDir: path.dirname(info.packageJsonPath),
            dependencies: { ...info.dependencies, ...info.devDependencies },
            packageInfos,
            lockInfo,
          })
        )
      )
      .map(([name]) => name);
    logger.verbose(`Packages with changed dependencies in ${pnpmLockfile}: ${changedPackages.join(",") || "(none)"}`);
    return changedPackages;
  } catch (e) {
    logger.warn(`Could not compare ${pnpmLockfile} changes, so all packages are considered changed. Original error:\n${e}`);
    return undefined;
  }
}
