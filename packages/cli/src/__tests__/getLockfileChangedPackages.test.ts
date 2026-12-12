import { afterEach, describe, expect, it, jest } from "@jest/globals";
import createLogger, { LogLevel, type LogEntry, type LogStructuredData } from "@lage-run/logger";
import { Monorepo } from "@lage-run/test-utilities";
import path from "path";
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

  /**
   * Pass `null` for no committed lock file.
   * Pass `dir` (such as `"nested/"`) to put the monorepo in a directory below the git repo root.
   */
  async function initMonorepo(name: string, lockFile: string | null = createPnpmLock(), dir = "") {
    monorepo = new Monorepo(name);
    const files: Record<string, string> = {
      "package.json": JSON.stringify({
        name,
        version: "0.1.0",
        private: true,
        workspaces: ["packages/*"],
        devDependencies: { tool: "^1.0.0" },
      }),
      "pnpm-workspace.yaml": "packages:\n  - packages/*\n",
      "packages/a/package.json": JSON.stringify({ name: "a", version: "0.1.0", dependencies: { foo: "^1.0.0" } }),
      "packages/b/package.json": JSON.stringify({ name: "b", version: "0.1.0", dependencies: { a: "*" } }),
      ...(lockFile && { "pnpm-lock.yaml": lockFile }),
    };
    await monorepo.init({
      skipLink: true,
      extraFiles: Object.fromEntries(Object.entries(files).map(([file, content]) => [dir + file, content])),
    });
  }

  function getLockfileChangedPackagesWrapper(params: { since: string; dir?: string; expectGitCalls?: number }) {
    const logger = createLogger();
    const log = jest.fn<(entry: LogEntry<LogStructuredData>) => void>();
    logger.addReporter({ log, summarize: jest.fn() });
    const gitObserver = jest.fn<GitObserver>();
    stopObserving = addGitObserver(gitObserver);

    const root = path.join(monorepo!.root, params.dir ?? "");
    const packages = getLockfileChangedPackages({
      root,
      fromRef: params.since,
      packageInfos: getPackageInfos(root),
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

  it("reads the base lock file relative to the root when the root is below the git repo root", async () => {
    await initMonorepo("lockfileChanges-nested", createPnpmLock(), "nested/");
    monorepo!.writeFiles({ "nested/pnpm-lock.yaml": createPnpmLock({ barVersion: "2.0.1" }) });

    const { packages } = getLockfileChangedPackagesWrapper({ since: "HEAD", dir: "nested" });
    expect(packages).toEqual(["a", "b"]);
  });

  describe("with a pnpm 11 env document before the main document", () => {
    const createEnvLock = (params: { configVersion?: string; barVersion?: string; mainSeparator?: string } = {}) =>
      `---\nlockfileVersion: env-1.0\nconfigDependencies:\n  plugin:\n    version: ${params.configVersion ?? "1.0.0"}\n` +
      `${params.mainSeparator ?? "---"}\n${createPnpmLock({ barVersion: params.barVersion })}`;

    it("returns only packages whose resolved dependencies changed when the env document is the same", async () => {
      await initMonorepo("lockfileChanges-envSame", createEnvLock());
      monorepo!.writeFiles({ "pnpm-lock.yaml": createEnvLock({ barVersion: "2.0.1" }) });

      const { packages } = getLockfileChangedPackagesWrapper({ since: "HEAD" });
      expect(packages).toEqual(["a", "b"]);
    });

    it("ignores line ending differences between the base and working tree lock files", async () => {
      await initMonorepo("lockfileChanges-envCrlf", createEnvLock());
      monorepo!.writeFiles({ "pnpm-lock.yaml": createEnvLock({ barVersion: "2.0.1" }).replace(/\n/g, "\r\n") });

      const { packages } = getLockfileChangedPackagesWrapper({ since: "HEAD" });
      expect(packages).toEqual(["a", "b"]);
    });

    it.each([
      { desc: "changed", baseLockFile: createEnvLock(), currentLockFile: createEnvLock({ configVersion: "2.0.0" }) },
      { desc: "added", baseLockFile: createPnpmLock(), currentLockFile: createEnvLock() },
      {
        desc: "changed before a separator with a comment",
        baseLockFile: createEnvLock({ mainSeparator: "--- # main" }),
        currentLockFile: createEnvLock({ configVersion: "2.0.0", mainSeparator: "--- # main" }),
      },
    ])("considers all packages changed when the env document $desc", async ({ baseLockFile, currentLockFile }) => {
      await initMonorepo("lockfileChanges-envChanged", baseLockFile);
      monorepo!.writeFiles({ "pnpm-lock.yaml": currentLockFile });

      const { packages } = getLockfileChangedPackagesWrapper({ since: "HEAD" });
      expect(packages).toBeUndefined();
    });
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
