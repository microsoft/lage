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

  function createLock(params: { importerPath: string; lockFilePath?: string; omitBar?: boolean }): ParsedLock {
    const lockInfo = parsePnpmLockContent(
      `
lockfileVersion: '9.0'
importers:
  ${params.importerPath}:
    dependencies:
      foo:
        specifier: 'catalog:'
        version: 1.0.0(react@18.0.0)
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
          JSON.stringify(["package", "bar@2.0.0", []]),
          JSON.stringify(["package", "foo@1.0.0(react@18.0.0)", [["bar", "bar@2.0.0"]]]),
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

    expect(resolveRootDependencies({ root, lockInfo })).toEqual({ dependencies: [], fingerprint: [], complete: true });
  });

  it.each([
    { desc: "the package isn't in the lock file", lockInfo: createLock({ importerPath: "packages/other" }) },
    { desc: "a dependency key isn't in the lock file", lockInfo: createLock({ importerPath: "packages/a", omitBar: true }) },
  ])("is incomplete when $desc", ({ lockInfo }) => {
    expect(resolve(lockInfo).complete).toBe(false);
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
    { desc: "no dependencies if pnpm didn't install the root", lockInfo: createLock({ importerPath: "packages/a" }), expected: [] },
    {
      desc: "no dependencies if the parsed lock file has no dependency graph",
      lockInfo: { type: "success", object: {} } as ParsedLock,
      expected: [],
    },
  ])("resolves root dependencies from $desc", ({ lockInfo, expected }) => {
    expect(resolveRootDependencies({ root, lockInfo })).toMatchObject({ dependencies: expected, complete: true });
  });
});
