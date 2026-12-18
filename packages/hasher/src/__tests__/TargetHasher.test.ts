import { afterEach, describe, expect, it, jest } from "@jest/globals";
import type { Logger } from "@lage-run/logger";
import { Monorepo } from "@lage-run/test-utilities";
import type { Target } from "@lage-run/target-graph";
import type * as BackfillHasher from "backfill-hasher";
import fs from "fs";
import fsPromises from "fs/promises";
import path from "path";
import { getPackageInfo, getPackageInfosAsync } from "workspace-tools";
import type * as TargetHasherModule from "../TargetHasher.js";

const fixturesPath = path.resolve(__dirname, "../__fixtures__");

jest.mock("backfill-hasher", () => {
  const actual = jest.requireActual<typeof BackfillHasher>("backfill-hasher");
  return { ...actual, resolveExternalDependencies: jest.fn(actual.resolveExternalDependencies) };
});

// Load after registering the mock: SWC does not hoist imported jest.mock calls.
const { resolveExternalDependencies } = jest.requireMock<typeof BackfillHasher>("backfill-hasher");
const { TargetHasher } = jest.requireActual<typeof TargetHasherModule>("../TargetHasher.js");

describe("TargetHasher", () => {
  let monorepos: Monorepo[] = [];

  afterEach(async () => {
    jest.clearAllMocks();
    jest.restoreAllMocks();
    for (const monorepo of monorepos) {
      await monorepo.cleanup();
    }
    monorepos = [];
  });

  async function setupFixture(fixture = "monorepo") {
    const monorepo = new Monorepo("fixture");
    // These fixtures already have node_modules set up
    await monorepo.init({ fixturePath: path.join(fixturesPath, fixture), skipLink: true });
    monorepos.push(monorepo);
    return monorepo;
  }

  async function getHash(hasher: TargetHasherModule.TargetHasher, target: Target) {
    await hasher.initialize();
    const hash = await hasher.hash(target);
    hasher.cleanup();

    return hash;
  }

  function createTarget(root: string, packageName: string, task: string): Target {
    return {
      cwd: path.join(root, "packages", packageName),
      dependencies: [],
      dependents: [],
      depSpecs: [],
      id: `${packageName}#${task}`,
      label: `${packageName}#${task}`,
      packageName,
      task,
    };
  }

  it("resolves dependencies once per package without changing task hashes", async () => {
    const monorepo = await setupFixture();
    monorepo.writeFiles({
      "packages/package-a/package.json": {
        name: "package-a",
        version: "0.1.0",
        dependencies: { "package-b": "*", foo: "1.0.0" },
        devDependencies: { bar: "^2.0.0" },
      },
    });
    const targets = [
      createTarget(monorepo.root, "package-a", "build"),
      { ...createTarget(monorepo.root, "package-a", "test"), inputs: ["src/**"] },
      createTarget(monorepo.root, "package-b", "build"),
      createTarget(monorepo.root, "package-b", "test"),
    ];
    const coldHashes: string[] = [];
    for (const target of targets) {
      const coldHasher = new TargetHasher({ root: monorepo.root, environmentGlob: [] });
      coldHashes.push(await getHash(coldHasher, target));
    }

    jest.mocked(resolveExternalDependencies).mockClear();
    const hasher = new TargetHasher({ root: monorepo.root, environmentGlob: [] });
    await hasher.initialize();
    const hashes = await Promise.all(targets.map((target) => hasher.hash(target)));

    expect(hashes).toEqual(coldHashes);
    expect(hashes[0]).not.toEqual(hashes[1]);
    expect(await hasher.hash(targets[0])).toEqual(hashes[0]);
    expect(resolveExternalDependencies).toHaveBeenCalledTimes(2);
    expect(jest.mocked(resolveExternalDependencies).mock.calls.map(([dependencies]) => dependencies)).toEqual([
      { "package-b": "*", foo: "1.0.0", bar: "^2.0.0" },
      {},
    ]);
  });

  it("preserves the cache key for internal and transitive external dependencies", async () => {
    const monorepo = await setupFixture();
    monorepo.writeFiles({
      "packages/package-a/package.json": {
        name: "package-a",
        version: "0.1.0",
        dependencies: { "package-b": "*", foo: "^1.0.0" },
        devDependencies: { baz: "^3.0.0" },
      },
      "yarn.lock": `# yarn lockfile v1

foo@^1.0.0:
  version "1.2.3"
  dependencies:
    bar "^2.0.0"

bar@^2.0.0:
  version "2.3.4"

baz@^3.0.0:
  version "3.4.5"
`,
    });
    const target = { ...createTarget(monorepo.root, "package-a", "build"), inputs: [] };
    const hasher = new TargetHasher({ root: monorepo.root, environmentGlob: [] });
    // SHA-1 of "bar@2.3.4baz@3.4.5foo@1.2.3package-a#build|undefinedpackage-b", with no file or environment inputs.
    const expectedHash = "aa175eeced64a21f40e6875e17b6ee9a5a365a64";

    expect(await getHash(hasher, target)).toBe(expectedHash);
    expect(await hasher.hash(target)).toBe(expectedHash);
  });

  it.each(["lockfile", "manifest"])(
    "does not reuse resolved dependencies between repositories with different %s contents",
    async (change) => {
      const monorepo = await setupFixture();
      const packageInfo = { name: "package-a", version: "0.1.0", dependencies: { foo: "1.0.0" } };
      monorepo.writeFiles({ "packages/package-a/package.json": packageInfo });
      // Exclude files so only the resolved dependency list can change the hash.
      const target = { ...createTarget(monorepo.root, "package-a", "build"), inputs: [] };
      const hasher = new TargetHasher({ root: monorepo.root, environmentGlob: [] });
      const originalHash = await getHash(hasher, target);

      const nextMonorepo = await setupFixture();
      nextMonorepo.writeFiles({ "packages/package-a/package.json": packageInfo });
      nextMonorepo.writeFiles(
        change === "lockfile"
          ? { "yarn.lock": '# yarn lockfile v1\n\nfoo@1.0.0:\n  version "2.0.0"\n' }
          : { "packages/package-a/package.json": { ...packageInfo, dependencies: { foo: "2.0.0" } } }
      );
      const nextHasher = new TargetHasher({ root: nextMonorepo.root, environmentGlob: [] });
      const nextTarget = { ...createTarget(nextMonorepo.root, "package-a", "build"), inputs: [] };
      const nextHash = await getHash(nextHasher, nextTarget);

      expect(nextHash).not.toEqual(originalHash);
      expect(await hasher.hash(target)).toEqual(originalHash);
      expect(resolveExternalDependencies).toHaveBeenCalledTimes(2);
    }
  );

  describe("with a pnpm lock file", () => {
    interface PnpmLockParams {
      wrappyVersion?: string;
      toolVersion?: string;
      /** Omit package-a from `importers` */
      omitPackageA?: boolean;
      /** Add an unused `snapshots` entry, which doesn't change any package's dependencies */
      extraSnapshot?: boolean;
      /** The leaf version that foo uses (package-a reaches both leaf versions either way) */
      fooLeafVersion?: string;
      /** Swap which leaf versions package-a's aliases first and second resolve to */
      swapAliases?: boolean;
      /** Make foo link to package-b, as an override with `link:` would */
      fooLinksToPackageB?: boolean;
      /** Set pnpm's excludeLinksFromLockfile setting */
      excludeLinks?: boolean;
    }

    /**
     * pnpm 9 lock file where package-a uses foo (which uses leaf) and two aliases of leaf, package-b uses once,
     * package-c links to package-b, and the root uses tool
     */
    function createPnpmLock(params: PnpmLockParams) {
      const { wrappyVersion = "1.0.2", toolVersion = "1.0.0", fooLeafVersion = "1.0.0" } = params;
      const [firstLeaf, secondLeaf] = params.swapAliases ? ["2.0.0", "1.0.0"] : ["1.0.0", "2.0.0"];
      const packageA = params.omitPackageA
        ? ""
        : `
  packages/package-a:
    dependencies:
      foo:
        specifier: ^1.0.0
        version: 1.0.0
      first:
        specifier: npm:leaf@*
        version: leaf@${firstLeaf}
      second:
        specifier: npm:leaf@*
        version: leaf@${secondLeaf}`;
      return `lockfileVersion: '9.0'
${params.excludeLinks ? "settings:\n  excludeLinksFromLockfile: true\n" : ""}importers:
  .:
    devDependencies:
      tool:
        specifier: ^1.0.0
        version: ${toolVersion}${packageA}
  packages/package-b:
    devDependencies:
      once:
        specifier: 1.4.0
        version: 1.4.0
  packages/package-c:
    dependencies:
      package-b:
        specifier: '*'
        version: link:../package-b
packages:
  foo@1.0.0:
    resolution: {integrity: sha512-foo}
  leaf@1.0.0:
    resolution: {integrity: sha512-leaf1}
  leaf@2.0.0:
    resolution: {integrity: sha512-leaf2}
  once@1.4.0:
    resolution: {integrity: sha512-once}
  wrappy@${wrappyVersion}:
    resolution: {integrity: sha512-wrappy}
  tool@${toolVersion}:
    resolution: {integrity: sha512-tool}
${params.extraSnapshot ? "  unused@1.0.0:\n    resolution: {integrity: sha512-unused}\n" : ""}snapshots:
  foo@1.0.0:
    dependencies:
      leaf: ${fooLeafVersion}${params.fooLinksToPackageB ? "\n      package-b: link:packages/package-b" : ""}
  leaf@1.0.0: {}
  leaf@2.0.0: {}
  once@1.4.0:
    dependencies:
      wrappy: ${wrappyVersion}
  wrappy@${wrappyVersion}: {}
  tool@${toolVersion}: {}
${params.extraSnapshot ? "  unused@1.0.0: {}\n" : ""}`;
    }

    async function getPnpmHashes(lock: PnpmLockParams) {
      const monorepo = await setupFixture("monorepo-pnpm");
      monorepo.writeFiles({
        "package.json": { name: "monorepo-pnpm", version: "0.1.0", private: true, devDependencies: { tool: "^1.0.0" } },
        "packages/package-a/package.json": {
          name: "package-a",
          version: "0.1.0",
          dependencies: { foo: "^1.0.0", first: "npm:leaf@*", second: "npm:leaf@*" },
        },
        "packages/package-c/package.json": { name: "package-c", version: "0.1.0", dependencies: { "package-b": "*" } },
        "pnpm-lock.yaml": createPnpmLock(lock),
      });
      const warn = jest.fn();
      const logger = { warn, verbose: jest.fn() } as unknown as Logger<never, never>;
      // The lock file isn't an environment input, so only resolved dependencies can change the hashes.
      const hasher = new TargetHasher({ root: monorepo.root, environmentGlob: [], logger });
      await hasher.initialize();
      // These targets have no dependencies on other targets, so only package dependencies can link them.
      const hashes = {
        a: await hasher.hash({ ...createTarget(monorepo.root, "package-a", "lint"), inputs: [] }),
        b: await hasher.hash({ ...createTarget(monorepo.root, "package-b", "lint"), inputs: [] }),
        c: await hasher.hash({ ...createTarget(monorepo.root, "package-c", "lint"), inputs: [] }),
      };
      hasher.cleanup();
      return { hashes, warn };
    }

    it("changes the hashes of packages whose dependencies changed, including through workspace links", async () => {
      const { hashes: original } = await getPnpmHashes({});
      // once@1.4.0 still has the same package.json range and lock file version; only its dependency changed.
      const { hashes: transitiveChange } = await getPnpmHashes({ wrappyVersion: "1.0.3" });

      expect(transitiveChange.a).toEqual(original.a);
      expect(transitiveChange.b).not.toEqual(original.b);
      // package-c links to package-b, which installs wrappy
      expect(transitiveChange.c).not.toEqual(original.c);
      expect(resolveExternalDependencies).not.toHaveBeenCalled();
    });

    it("changes the hash of a package that reaches a workspace package through an installed package's link", async () => {
      const { hashes: original } = await getPnpmHashes({ fooLinksToPackageB: true });
      const { hashes: transitiveChange } = await getPnpmHashes({ fooLinksToPackageB: true, wrappyVersion: "1.0.3" });

      // package-a uses foo, which links to package-b, which installs wrappy
      expect(transitiveChange.a).not.toEqual(original.a);
    });

    it.each<{ desc: string; change: PnpmLockParams }>([
      { desc: "a dependency switches to a version that's reachable elsewhere", change: { fooLeafVersion: "2.0.0" } },
      { desc: "aliases switch targets", change: { swapAliases: true } },
    ])("changes the hash when $desc", async ({ change }) => {
      const { hashes: original } = await getPnpmHashes({});
      // package-a reaches leaf@1.0.0 and leaf@2.0.0 in both lock files, and its package.json doesn't change
      const { hashes: changed, warn } = await getPnpmHashes(change);

      expect(changed.a).not.toEqual(original.a);
      expect(changed.b).toEqual(original.b);
      expect(warn).not.toHaveBeenCalled();
    });

    it("changes every package hash when the repo root's resolved dependencies change", async () => {
      const { hashes: original } = await getPnpmHashes({});
      const { hashes: rootChange } = await getPnpmHashes({ toolVersion: "1.1.0" });

      expect(rootChange.a).not.toEqual(original.a);
      expect(rootChange.b).not.toEqual(original.b);
      expect(rootChange.c).not.toEqual(original.c);
    });

    it("hashes the whole lock file for a package that isn't in it, and warns", async () => {
      const { hashes: original, warn } = await getPnpmHashes({ omitPackageA: true });
      const { hashes: unrelatedChange } = await getPnpmHashes({ omitPackageA: true, extraSnapshot: true });

      expect(unrelatedChange.a).not.toEqual(original.a);
      expect(unrelatedChange.b).toEqual(original.b);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('"package-a"'));
    });

    it("hashes the whole lock file for every package when the lock file leaves out links, and warns once", async () => {
      const { hashes: original, warn } = await getPnpmHashes({ excludeLinks: true });
      const { hashes: unrelatedChange } = await getPnpmHashes({ excludeLinks: true, extraSnapshot: true });

      expect(unrelatedChange.a).not.toEqual(original.a);
      expect(unrelatedChange.b).not.toEqual(original.b);
      expect(unrelatedChange.c).not.toEqual(original.c);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining("excludeLinksFromLockfile"));
    });
  });

  it("reuses package dependencies without caching prerequisite task hashes", async () => {
    const monorepo = await setupFixture("monorepo-with-deps");
    const hasher = new TargetHasher({ root: monorepo.root, environmentGlob: [] });
    const dependency = createTarget(monorepo.root, "package-b", "build");
    const target = {
      ...createTarget(monorepo.root, "package-a", "build"),
      inputs: [],
      dependencies: [dependency.id],
    };
    await hasher.initialize();
    await hasher.hash(dependency);
    const originalHash = await hasher.hash(target);

    await hasher.hash({ ...dependency, inputs: [] });
    const nextHash = await hasher.hash(target);

    expect(nextHash).not.toEqual(originalHash);
    expect(resolveExternalDependencies).toHaveBeenCalledTimes(2);
  });

  it("does not resolve package dependencies for cached root targets", async () => {
    const monorepo = await setupFixture();
    const hasher = new TargetHasher({ root: monorepo.root, environmentGlob: [] });
    const target = {
      ...createTarget(monorepo.root, "root", "build"),
      cwd: monorepo.root,
      cache: true,
      inputs: ["package.json"],
    };
    const originalHash = await getHash(hasher, target);

    expect(await hasher.hash(target)).toEqual(originalHash);
    expect(resolveExternalDependencies).not.toHaveBeenCalled();
  });

  it("reuses supplied package metadata without rediscovery and preserves hashes", async () => {
    const monorepo = await setupFixture("monorepo-with-deps");
    const options = { root: monorepo.root, environmentGlob: [], packageInfos: await getPackageInfosAsync(monorepo.root) };
    const target = createTarget(monorepo.root, "package-a", "build");
    const discoveredHasher = new TargetHasher({ root: monorepo.root, environmentGlob: [] });
    const expectedHash = await getHash(discoveredHasher, target);
    const readFile = jest.spyOn(fsPromises, "readFile");
    const hasher = new TargetHasher(options);

    const actualHash = await getHash(hasher, target);

    expect(actualHash).toEqual(expectedHash);
    expect(hasher.dependencyMap).toEqual(discoveredHasher.dependencyMap);
    const packagePaths = new Set(Object.values(options.packageInfos).map((info) => info.packageJsonPath));
    expect(readFile.mock.calls.filter(([file]) => packagePaths.has(String(file)))).toEqual([]);
  });

  it("keeps supplied metadata local to each hasher instance", async () => {
    const monorepo = await setupFixture("monorepo-with-deps");
    const packageInfos = await getPackageInfosAsync(monorepo.root);
    const options = { root: monorepo.root, environmentGlob: [], packageInfos };
    const first = new TargetHasher(options);
    const firstHash = await getHash(first, createTarget(monorepo.root, "package-a", "build"));
    const changedOptions = {
      ...options,
      packageInfos: {
        ...packageInfos,
        "package-a": { ...packageInfos["package-a"], dependencies: {} },
      },
    };
    const second = new TargetHasher(changedOptions);
    const secondHash = await getHash(second, createTarget(monorepo.root, "package-a", "build"));

    expect(secondHash).not.toEqual(firstHash);
    expect(await getHash(first, createTarget(monorepo.root, "package-a", "build"))).toEqual(firstHash);
    const discovered = new TargetHasher({ root: monorepo.root, environmentGlob: [] });
    expect(await getHash(discovered, createTarget(monorepo.root, "package-a", "build"))).toEqual(firstHash);
  });

  it("retains the root package fallback when supplied metadata is empty", async () => {
    const monorepo = await setupFixture();
    const rootInfo = getPackageInfo(monorepo.root)!;
    const options = { root: monorepo.root, environmentGlob: [], packageInfos: {} };
    const hasher = new TargetHasher(options);

    await hasher.initialize();

    expect(hasher.packageTree!.getPackageFiles(rootInfo.name, ["package.json"])).toEqual(["package.json"]);
  });

  it("creates different hashes given different global environment glob", async () => {
    const monorepo1 = await setupFixture("monorepo-with-global-files");

    const hasher = new TargetHasher({ root: monorepo1.root, environmentGlob: ["some-global.config.js"] });
    const target = createTarget(monorepo1.root, "package-a", "build");
    const hash = await getHash(hasher, target);

    const hasher2 = new TargetHasher({ root: monorepo1.root, environmentGlob: [] });
    const target2 = createTarget(monorepo1.root, "package-a", "build");
    const hash2 = await getHash(hasher2, target2);

    expect(hash).not.toEqual(hash2);
  });

  it("creates different hashes given different fixtures", async () => {
    const monorepo1 = await setupFixture("monorepo");
    const hasher = new TargetHasher({ root: monorepo1.root, environmentGlob: [] });
    const target = createTarget(monorepo1.root, "package-a", "build");
    const hash = await getHash(hasher, target);

    const monorepo2 = await setupFixture("monorepo-different");
    const target2 = createTarget(monorepo2.root, "package-a", "build");
    const hasher2 = new TargetHasher({ root: monorepo2.root, environmentGlob: [] });
    const hash2 = await getHash(hasher2, target2);
    expect(hash).not.toEqual(hash2);
  });

  it("creates the same hash given the same fixture, with different target hasher instances", async () => {
    const monorepo1 = await setupFixture("monorepo");
    const hasher = new TargetHasher({ root: monorepo1.root, environmentGlob: [] });
    const target = createTarget(monorepo1.root, "package-a", "build");
    const hash = await getHash(hasher, target);

    const monorepo2 = await setupFixture("monorepo");
    const hasher2 = new TargetHasher({ root: monorepo2.root, environmentGlob: [] });
    const target2 = createTarget(monorepo2.root, "package-a", "build");
    const hash2 = await getHash(hasher2, target2);

    expect(hash).toEqual(hash2);
  });

  it("creates different hashes when a src file has changed", async () => {
    const monorepo1 = await setupFixture("monorepo");
    const hasher = new TargetHasher({ root: monorepo1.root, environmentGlob: [] });
    const target = createTarget(monorepo1.root, "package-a", "build");
    const hash = await getHash(hasher, target);

    const monorepo2 = await setupFixture("monorepo");
    const hasher2 = new TargetHasher({ root: monorepo2.root, environmentGlob: [] });
    const target2 = createTarget(monorepo2.root, "package-a", "build");

    monorepo2.commitFiles({ "packages/package-a/src/index.ts": "console.log('hello world');" });

    const hash2 = await getHash(hasher2, target2);

    expect(hash).not.toEqual(hash2);
  });

  it("creates different hashes when a src file has changed for a dependency", async () => {
    const monorepo1 = await setupFixture("monorepo-with-deps");
    const hasher = new TargetHasher({ root: monorepo1.root, environmentGlob: [] });
    const target = createTarget(monorepo1.root, "package-a", "build");
    target.inputs = ["**/*", "^**/*"];

    const hash = await getHash(hasher, target);

    const monorepo2 = await setupFixture("monorepo-with-deps");
    monorepo2.commitFiles({ "packages/package-b/src/index.ts": "console.log('hello world');" });

    const hasher2 = new TargetHasher({ root: monorepo2.root, environmentGlob: [] });
    const target2 = createTarget(monorepo2.root, "package-a", "build");
    target2.inputs = ["**/*", "^**/*"];

    const hash2 = await getHash(hasher2, target2);

    expect(hash).not.toEqual(hash2);
  });

  it("applies specific input file paths to dependencies", async () => {
    const monorepo1 = await setupFixture("monorepo-with-deps");
    const hasher = new TargetHasher({ root: monorepo1.root, environmentGlob: [] });
    const target = createTarget(monorepo1.root, "package-a", "build");
    target.inputs = ["**/*", "^src/index.ts"];

    const hash = await getHash(hasher, target);

    const monorepo2 = await setupFixture("monorepo-with-deps");
    monorepo2.commitFiles({ "packages/package-b/src/other.ts": "console.log('ignored');" });
    const hasher2 = new TargetHasher({ root: monorepo2.root, environmentGlob: [] });
    const target2 = createTarget(monorepo2.root, "package-a", "build");
    target2.inputs = ["**/*", "^src/index.ts"];

    const hash2 = await getHash(hasher2, target2);

    const monorepo3 = await setupFixture("monorepo-with-deps");
    monorepo3.commitFiles({ "packages/package-b/src/index.ts": "console.log('included');" });
    const hasher3 = new TargetHasher({ root: monorepo3.root, environmentGlob: [] });
    const target3 = createTarget(monorepo3.root, "package-a", "build");
    target3.inputs = ["**/*", "^src/index.ts"];

    const hash3 = await getHash(hasher3, target3);

    expect(hash).toEqual(hash2);
    expect(hash).not.toEqual(hash3);
  });

  it("creates different hashes when the target has a different env glob", async () => {
    const monorepo1 = await setupFixture("monorepo-with-global-files");
    const hasher = new TargetHasher({ root: monorepo1.root, environmentGlob: [] });
    const target = createTarget(monorepo1.root, "package-a", "build");
    target.environmentGlob = ["some-global*"];
    target.inputs = ["**/*", "^**/*"];

    const hash = await getHash(hasher, target);

    const target2 = createTarget(monorepo1.root, "package-a", "build");
    target2.environmentGlob = ["some-global.*"];
    target2.inputs = ["**/*", "^**/*"];

    const hash2 = await getHash(hasher, target2);

    expect(hash).not.toEqual(hash2);
  });

  it("creates different hashes when the target has a different env glob for different task types", async () => {
    const monorepo1 = await setupFixture("monorepo-with-global-files-different-tasks");
    const hasher = new TargetHasher({ root: monorepo1.root, environmentGlob: [] });
    const target = createTarget(monorepo1.root, "package-a", "test");
    target.environmentGlob = ["some-global*"];
    target.inputs = ["**/*", "^**/*"];

    const hash = await getHash(hasher, target);

    const target2 = createTarget(monorepo1.root, "package-a", "lint");
    target2.environmentGlob = [".eslintrc.js"];
    target2.inputs = ["**/*", "^**/*"];

    const hash2 = await getHash(hasher, target2);
    const target3 = createTarget(monorepo1.root, "package-a", "lint");
    fs.writeFileSync(path.join(monorepo1.root, ".eslintrc.js"), "module.exports = {/*somethingdifferent*/};");
    target3.environmentGlob = [".eslintrc.js"];
    target3.inputs = ["**/*", "^**/*"];

    const hash3 = await getHash(hasher, target3);

    expect(hash).not.toEqual(hash2);
    expect(hash2).not.toEqual(hash3);
  });
});
