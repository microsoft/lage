import { describe, expect, it } from "@jest/globals";
import path from "path";
import { parsePnpmLockContent, type PackageInfos, type ParsedLock } from "workspace-tools";
import { resolveWorkspaceDependencies } from "../resolveWorkspaceDependencies.js";

describe("resolveWorkspaceDependencies", () => {
  const root = path.resolve("/repo");
  const packageInfos = {} as PackageInfos;

  it("uses the pnpm importer entry for the package directory, ignoring package.json ranges", () => {
    const lockInfo = parsePnpmLockContent(`
lockfileVersion: '9.0'
importers:
  packages/a:
    dependencies:
      foo:
        specifier: 'catalog:'
        version: 1.0.0(react@18.0.0)
snapshots:
  foo@1.0.0(react@18.0.0):
    dependencies:
      react: 18.0.0
  react@18.0.0: {}
`);

    expect(
      resolveWorkspaceDependencies({
        root,
        packageDir: path.join(root, "packages/a"),
        dependencies: { foo: "catalog:" },
        packageInfos,
        lockInfo,
      })
    ).toEqual(["foo@1.0.0(react@18.0.0)", "react@18.0.0"]);
  });

  it.each<{ desc: string; lockInfo: ParsedLock }>([
    {
      desc: "lock files without importer entries",
      lockInfo: {
        type: "success",
        object: { "foo@^1.0.0": { version: "1.2.3", dependencies: { bar: "^2.0.0" } }, "bar@^2.0.0": { version: "2.3.4" } },
      },
    },
    {
      desc: "packages missing from the pnpm importers",
      lockInfo: {
        ...parsePnpmLockContent("lockfileVersion: '9.0'\nimporters:\n  packages/other: {}\n"),
        object: { "foo@^1.0.0": { version: "1.2.3" } },
      },
    },
  ])("falls back to package.json ranges for $desc", ({ lockInfo }) => {
    const resolved = resolveWorkspaceDependencies({
      root,
      packageDir: path.join(root, "packages/a"),
      dependencies: { foo: "^1.0.0" },
      packageInfos,
      lockInfo,
    });

    expect(resolved).toContain("foo@1.2.3");
  });
});
