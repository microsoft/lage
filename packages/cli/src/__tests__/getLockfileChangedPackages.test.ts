import { afterEach, describe, expect, it, jest } from "@jest/globals";
import createLogger, { LogLevel, type LogEntry, type LogStructuredData } from "@lage-run/logger";
import { Monorepo } from "@lage-run/test-utilities";
import { addGitObserver, getPackageInfos, type GitObserver } from "workspace-tools";
import { getLockfileChangedPackages } from "../filter/getLockfileChangedPackages.js";

/** pnpm 9 lock file where a uses foo (which uses bar), b links to a, and the root uses tool */
function createPnpmLock(params: { barVersion?: string; toolVersion?: string; lockfileVersion?: string } = {}) {
  const { barVersion = "2.0.0", toolVersion = "1.0.0", lockfileVersion = "9.0" } = params;
  return `lockfileVersion: '${lockfileVersion}'
importers:
  .:
    devDependencies:
      tool:
        specifier: ^1.0.0
        version: ${toolVersion}
  packages/a:
    dependencies:
      foo:
        specifier: ^1.0.0
        version: 1.0.0
  packages/b:
    dependencies:
      a:
        specifier: '*'
        version: link:../a
packages:
  foo@1.0.0:
    resolution: {integrity: sha512-foo}
  bar@${barVersion}:
    resolution: {integrity: sha512-bar}
  tool@${toolVersion}:
    resolution: {integrity: sha512-tool}
snapshots:
  foo@1.0.0:
    dependencies:
      bar: ${barVersion}
  bar@${barVersion}: {}
  tool@${toolVersion}: {}
`;
}

describe("getLockfileChangedPackages", () => {
  let monorepo: Monorepo | undefined;
  let stopObserving: (() => void) | undefined;

  /** Pass `null` for no committed lock file */
  async function initMonorepo(name: string, lockFile: string | null = createPnpmLock()) {
    monorepo = new Monorepo(name);
    await monorepo.init({
      packages: { a: {}, b: { internalDeps: ["a"] } },
      skipLink: true,
      extraFiles: {
        "package.json": JSON.stringify({
          name,
          version: "0.1.0",
          private: true,
          workspaces: ["packages/*"],
          devDependencies: { tool: "^1.0.0" },
        }),
        "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
        "packages/a/package.json": JSON.stringify({ name: "a", version: "0.1.0", dependencies: { foo: "^1.0.0" } }),
        ...(lockFile && { "pnpm-lock.yaml": lockFile }),
      },
    });
  }

  function getLockfileChangedPackagesWrapper(params: { since: string; expectGitCalls?: number }) {
    const logger = createLogger();
    const log = jest.fn<(entry: LogEntry<LogStructuredData>) => void>();
    logger.addReporter({ log, summarize: jest.fn() });
    const gitObserver = jest.fn<GitObserver>();
    stopObserving = addGitObserver(gitObserver);

    const packages = getLockfileChangedPackages({
      root: monorepo!.root,
      since: params.since,
      packageInfos: getPackageInfos(monorepo!.root),
      logger,
    });

    params.expectGitCalls !== undefined && expect(gitObserver).toHaveBeenCalledTimes(params.expectGitCalls);
    return { packages, log };
  }

  afterEach(async () => {
    stopObserving?.();
    stopObserving = undefined;
    await monorepo?.cleanup();
    monorepo = undefined;
  });

  it("returns only packages whose resolved dependencies changed since the merge base (working tree changes)", async () => {
    await initMonorepo("lockfileChanges-workingTree");
    monorepo!.writeFiles({ "pnpm-lock.yaml": createPnpmLock({ barVersion: "2.0.1" }) });

    // b links to a, so a's dependencies are part of b's resolved dependencies
    const { packages } = getLockfileChangedPackagesWrapper({ since: "HEAD", expectGitCalls: 2 });
    expect(packages).toEqual(["a", "b"]);
  });

  it("returns packages whose dependency switched to a version that's reachable elsewhere", async () => {
    // a reaches bar@2.0.0 and bar@2.0.1 either way, through foo and two aliases
    const createLock = (fooBarVersion: string) => `lockfileVersion: '9.0'
importers:
  .: {}
  packages/a:
    dependencies:
      foo: { specifier: ^1.0.0, version: 1.0.0 }
      first: { specifier: 'npm:bar@*', version: bar@2.0.0 }
      second: { specifier: 'npm:bar@*', version: bar@2.0.1 }
  packages/b:
    dependencies:
      a: { specifier: '*', version: link:../a }
packages:
  foo@1.0.0: { resolution: { integrity: sha512-foo } }
  bar@2.0.0: { resolution: { integrity: sha512-bar0 } }
  bar@2.0.1: { resolution: { integrity: sha512-bar1 } }
snapshots:
  foo@1.0.0:
    dependencies:
      bar: ${fooBarVersion}
  bar@2.0.0: {}
  bar@2.0.1: {}
`;
    await initMonorepo("lockfileChanges-edges", createLock("2.0.0"));
    monorepo!.writeFiles({ "pnpm-lock.yaml": createLock("2.0.1") });

    const { packages } = getLockfileChangedPackagesWrapper({ since: "HEAD" });
    expect(packages).toEqual(["a", "b"]);
  });

  it("compares committed lock file changes", async () => {
    await initMonorepo("lockfileChanges-committed");
    monorepo!.commitFiles({ "pnpm-lock.yaml": createPnpmLock({ barVersion: "2.0.1" }) });

    const { packages } = getLockfileChangedPackagesWrapper({ since: "HEAD~1" });
    expect(packages).toEqual(["a", "b"]);
  });

  it("considers a package changed when the lock file doesn't fully describe its dependencies", async () => {
    const lockWithoutB = createPnpmLock().replace(/ {2}packages\/b:\n( {4}.*\n)+/, "");
    await initMonorepo("lockfileChanges-incomplete", lockWithoutB);
    monorepo!.writeFiles({ "pnpm-lock.yaml": lockWithoutB + "\nignoredOptionalDependencies:\n  - fsevents\n" });

    const { packages } = getLockfileChangedPackagesWrapper({ since: "HEAD" });
    expect(packages).toEqual(["b"]);
  });

  it("returns no packages when no resolved dependencies changed", async () => {
    await initMonorepo("lockfileChanges-noResolutionChanges");
    monorepo!.writeFiles({ "pnpm-lock.yaml": createPnpmLock() + "\nignoredOptionalDependencies:\n  - fsevents\n" });

    const { packages } = getLockfileChangedPackagesWrapper({ since: "HEAD" });
    expect(packages).toEqual([]);
  });

  it("considers all packages changed when the repo root's resolved dependencies changed", async () => {
    await initMonorepo("lockfileChanges-root");
    monorepo!.writeFiles({ "pnpm-lock.yaml": createPnpmLock({ toolVersion: "1.1.0" }) });

    const { packages } = getLockfileChangedPackagesWrapper({ since: "HEAD" });
    expect(packages).toBeUndefined();
  });

  it.each<{ desc: string; baseLockFile: string | null; currentLockFile: string; expectWarning: boolean }>([
    { desc: "the lock file was added", baseLockFile: null, currentLockFile: createPnpmLock(), expectWarning: false },
    {
      desc: "the lock file is older than lockfileVersion 6.0",
      baseLockFile: createPnpmLock({ lockfileVersion: "5.4" }),
      currentLockFile: createPnpmLock({ lockfileVersion: "5.4", barVersion: "2.0.1" }),
      expectWarning: false,
    },
    { desc: "the lock file can't be parsed", baseLockFile: createPnpmLock(), currentLockFile: "importers: [", expectWarning: true },
  ])("considers all packages changed when $desc", async ({ baseLockFile, currentLockFile, expectWarning }) => {
    await initMonorepo("lockfileChanges-unavailable", baseLockFile);
    monorepo!.writeFiles({ "pnpm-lock.yaml": currentLockFile });

    const { packages, log } = getLockfileChangedPackagesWrapper({ since: "HEAD" });
    expect(packages).toBeUndefined();
    expect(log.mock.calls.some(([entry]) => entry.level === LogLevel.warn)).toBe(expectWarning);
  });
});
