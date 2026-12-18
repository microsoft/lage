import { describe, expect, it } from "@jest/globals";
import crypto from "crypto";
import path from "path";
import { parsePnpmLockContent, type PackageInfos, type ParsedLock } from "workspace-tools";
import { resolveRootDependencies, resolveWorkspaceDependencies } from "../resolveWorkspaceDependencies.js";

/** The expected fingerprint: a hash of each record's hash, in order */
function hashRecords(records: string[]): string {
  const hasher = crypto.createHash("sha1");
  records.forEach((record) => hasher.update(crypto.createHash("sha1").update(record).digest("hex")));
  return hasher.digest("hex");
}

describe("resolveWorkspaceDependencies", () => {
  const root = path.resolve("/repo");
  const packageInfos = {} as PackageInfos;

  function createLock(params: { importerPath: string; lockFilePath?: string; omitBar?: boolean; excludeLinks?: boolean }): ParsedLock {
    const lockInfo = parsePnpmLockContent(
      `
lockfileVersion: '9.0'
${params.excludeLinks ? "settings:\n  excludeLinksFromLockfile: true" : ""}
importers:
  ${params.importerPath}:
    dependencies:
      foo:
        specifier: 'catalog:'
        version: 1.0.0(react@18.0.0)
packages:
  foo@1.0.0:
    resolution: {integrity: sha512-foo}
  bar@2.0.0:
    resolution: {integrity: sha512-bar}
snapshots:
  foo@1.0.0(react@18.0.0):
    dependencies:
      bar: 2.0.0
${params.omitBar ? "" : "  bar@2.0.0: {}"}
`,
      params.lockFilePath
    );
    return lockInfo;
  }

  function resolve(lockInfo: ParsedLock, packageDir = path.join(root, "packages/a")) {
    return resolveWorkspaceDependencies({ root, packageDir, dependencies: { foo: "catalog:" }, packageInfos, lockInfo });
  }

  it("uses the package's pnpm importer entry, ignoring package.json ranges", () => {
    expect(resolve(createLock({ importerPath: "packages/a" }))).toEqual({
      dependencies: ["bar@2.0.0", "foo@1.0.0(react@18.0.0)"],
      // One hash of the graph's records for everything the package reaches
      fingerprint: [
        hashRecords([
          JSON.stringify(["package", "bar@2.0.0", [], [], null, "sha512-bar"]),
          JSON.stringify(["package", "foo@1.0.0(react@18.0.0)", [["bar", "bar@2.0.0"]], [], null, "sha512-foo"]),
          JSON.stringify(["workspace", "packages/a", [["foo", "foo@1.0.0(react@18.0.0)"]], []]),
        ]),
      ],
      complete: true,
    });
  });

  it.each([
    {
      desc: "the lock file's directory, above the lage root",
      importerPath: "sub/packages/a",
      lockFile: "../pnpm-lock.yaml",
      packageDir: "packages/a",
    },
    // Rush runs pnpm in common/temp, but keeps the lock file in common/config/rush
    {
      desc: "common/temp for Rush",
      importerPath: "../../packages/a",
      lockFile: "common/config/rush/pnpm-lock.yaml",
      packageDir: "packages/a",
    },
  ])("finds importers relative to $desc", ({ importerPath, lockFile, packageDir }) => {
    const lageRoot = path.join(root, "sub");
    const lockInfo = createLock({ importerPath, lockFilePath: path.join(lageRoot, lockFile) });

    const resolved = resolveWorkspaceDependencies({
      root: lageRoot,
      packageDir: path.join(lageRoot, packageDir),
      dependencies: {},
      packageInfos,
      lockInfo,
    });

    expect(resolved.complete).toBe(true);
  });

  it("finds no root dependencies for Rush, where pnpm doesn't install the repo root", () => {
    // The "." importer is common/temp
    const lockInfo = createLock({ importerPath: ".", lockFilePath: path.join(root, "common/config/rush/pnpm-lock.yaml") });

    expect(resolveRootDependencies({ root, packageInfos, lockInfo })).toEqual({ dependencies: [], fingerprint: [], complete: true });
  });

  it.each([
    { desc: "the package isn't in the lock file", lockInfo: createLock({ importerPath: "packages/other" }) },
    { desc: "a dependency key isn't in the lock file", lockInfo: createLock({ importerPath: "packages/a", omitBar: true }) },
    {
      desc: "the lock file leaves out links (pnpm's excludeLinksFromLockfile)",
      lockInfo: createLock({ importerPath: "packages/a", excludeLinks: true }),
    },
  ])("is incomplete when $desc", ({ lockInfo }) => {
    expect(resolve(lockInfo).complete).toBe(false);
  });

  it("is incomplete when the package links to a workspace package that isn't in the lock file", () => {
    const lockInfo = parsePnpmLockContent(`
lockfileVersion: '9.0'
importers:
  packages/a:
    dependencies:
      b:
        specifier: workspace:*
        version: link:../b
      vendored:
        specifier: link:../../vendor/x
        version: link:../../vendor/x
`);
    const resolveWith = (workspacePackages: PackageInfos) =>
      resolveWorkspaceDependencies({
        root,
        packageDir: path.join(root, "packages/a"),
        dependencies: {},
        packageInfos: workspacePackages,
        lockInfo,
      });
    const packageB = { name: "b", version: "1.0.0", packageJsonPath: path.join(root, "packages/b/package.json") };

    // vendor/x isn't a workspace package, so linking to it doesn't install anything
    expect(resolveWith({})).toMatchObject({ dependencies: ["link:packages/b", "link:vendor/x"], complete: true });
    expect(resolveWith({ b: packageB }).complete).toBe(false);
  });

  it("uses package.json ranges when the parsed lock file has no dependency graph", () => {
    const lockInfo: ParsedLock = {
      type: "success",
      object: { "foo@^1.0.0": { version: "1.2.3", dependencies: { bar: "^2.0.0" } }, "bar@^2.0.0": { version: "2.3.4" } },
    };

    const resolved = resolveWorkspaceDependencies({
      root,
      packageDir: path.join(root, "packages/a"),
      dependencies: { foo: "^1.0.0" },
      packageInfos,
      lockInfo,
    });

    expect(resolved).toEqual({ dependencies: ["foo@1.2.3", "bar@2.3.4"], fingerprint: ["bar@2.3.4", "foo@1.2.3"], complete: true });
  });

  it.each([
    {
      desc: "the root's pnpm importer entry",
      lockInfo: createLock({ importerPath: "." }),
      expected: ["bar@2.0.0", "foo@1.0.0(react@18.0.0)"],
    },
    {
      desc: "no dependencies if the parsed lock file has no dependency graph",
      lockInfo: { type: "success", object: {} } as ParsedLock,
      expected: [],
    },
  ])("resolves root dependencies from $desc", ({ lockInfo, expected }) => {
    expect(resolveRootDependencies({ root, packageInfos, lockInfo })).toMatchObject({ dependencies: expected, complete: true });
  });

  it("is incomplete when the root isn't in the lock file, outside Rush", () => {
    // pnpm always records the root, so the lock file is out of date
    const lockInfo = createLock({ importerPath: "packages/a", lockFilePath: path.join(root, "pnpm-lock.yaml") });

    expect(resolveRootDependencies({ root, packageInfos, lockInfo })).toEqual({ dependencies: [], fingerprint: [], complete: false });
  });

  it("is incomplete when the package links to a workspace package by absolute path that isn't in the lock file", () => {
    const packageBDir = path.join(root, "packages/b");
    const lockInfo = parsePnpmLockContent(`
lockfileVersion: '9.0'
importers:
  packages/a:
    dependencies:
      b:
        specifier: workspace:*
        version: link:${packageBDir.replace(/\\/g, "/")}
`);
    const packageB = { name: "b", version: "1.0.0", packageJsonPath: path.join(packageBDir, "package.json") };

    const resolved = resolveWorkspaceDependencies({
      root,
      packageDir: path.join(root, "packages/a"),
      dependencies: {},
      packageInfos: { b: packageB },
      lockInfo,
    });

    expect(resolved.complete).toBe(false);
  });
});
