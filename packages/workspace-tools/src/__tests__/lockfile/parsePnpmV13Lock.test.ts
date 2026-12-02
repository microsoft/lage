import { describe, expect, it } from "@jest/globals";
import fs from "fs";
import path from "path";
import { getWorkspaceDependencies } from "../../lockfile/getWorkspaceDependencies.js";
import { parsePnpmLockContent } from "../../lockfile/parseLockFile.js";
import { parsePnpmV13Lock, type PnpmV13LockFile } from "../../lockfile/parsePnpmV13Lock.js";
import type { LockDependencyGraph, ParsedLock } from "../../lockfile/types.js";

const fixturePath = path.resolve(__dirname, "../../__fixtures__/pnpm-peers-patches");

function readLock(lockfileVersion: string): ParsedLock {
  return parsePnpmLockContent(
    fs.readFileSync(path.join(fixturePath, `lockfile-${lockfileVersion}`, "pnpm-lock.yaml"), "utf8")
  );
}

function getGraph(lockFile: PnpmV13LockFile): LockDependencyGraph {
  return parsePnpmV13Lock({ lockfileVersion: "13.0", ...lockFile }).dependencyGraph!;
}

/** The graph with sorted arrays, since their order doesn't matter */
function sortGraph(graph: LockDependencyGraph): LockDependencyGraph {
  return {
    workspaces: Object.fromEntries(
      Object.entries(graph.workspaces).map(([key, workspace]) => [
        key,
        { dependencies: [...workspace.dependencies].sort(), links: [...workspace.links].sort() },
      ])
    ),
    packages: Object.fromEntries(
      Object.entries(graph.packages).map(([key, dependencies]) => [key, [...dependencies].sort()])
    ),
  };
}

describe("parsePnpmV13Lock", () => {
  // Both lock files were written by pnpm 12 for the same install (see the fixture's README)
  it("builds the same dependency graph and object as lockfileVersion 9.0 for the same install", () => {
    const v9 = readLock("9.0");
    const v13 = readLock("13.0");

    expect(sortGraph(v13.dependencyGraph!)).toEqual(sortGraph(v9.dependencyGraph!));
    expect(v13.object).toEqual(v9.object);
  });

  it("selects peer variants from each package's scope and includes patch hashes from the settings", () => {
    const graph = readLock("13.0").dependencyGraph!;

    expect(getWorkspaceDependencies(graph, "packages/c")?.dependencies).toContain(
      "use-sync-external-store@1.2.0(react@17.0.2)"
    );
    expect(getWorkspaceDependencies(graph, "packages/d")?.dependencies).toEqual(
      expect.arrayContaining([
        "@tanstack/react-query@4.36.1(react-dom@18.2.0(react@18.2.0))(react@18.2.0)",
        "use-sync-external-store@1.2.0(react@18.2.0)",
      ])
    );
    // e links to c, so it uses c's variant
    expect(getWorkspaceDependencies(graph, "packages/e")?.dependencies).toContain(
      "use-sync-external-store@1.2.0(react@17.0.2)"
    );
    expect(getWorkspaceDependencies(graph, "packages/a")?.dependencies).toContainEqual(
      expect.stringMatching(/^is-odd@3\.0\.1\(patch_hash=72e31fc2/)
    );
  });

  it("selects the peer variant named by a reference's `with` map", () => {
    const graph = getGraph({
      projects: {
        // The project's own host is 1.0.0, but the reference names the variant bound to host 2.0.0
        ".": {
          dependencies: { host: "1.0.0", plugin: { specifier: "^1.0.0", version: "1.0.0", with: { host: "2.0.0" } } },
        },
      },
      packages: {
        "host@1.0.0": {},
        "host@2.0.0": {},
        "plugin@1.0.0": {
          peerDependencies: { host: "*" },
          snapshots: [
            { peerDependencies: { host: { version: "1.0.0" } } },
            { peerDependencies: { host: { version: "2.0.0" } } },
          ],
        },
      },
    });

    expect(getWorkspaceDependencies(graph, ".")).toEqual({
      dependencies: ["host@1.0.0", "host@2.0.0", "plugin@1.0.0(host@2.0.0)"],
      missing: [],
    });
  });

  it("includes the hashes of all range patch selectors for a package, since it can't tell which one applies", () => {
    const graph = getGraph({
      settings: { patchedDependencies: { "foo@^1.0.0": "aaa", "foo@^2.0.0": "bbb", "bar@1.0.0": "ccc", baz: "ddd" } },
      projects: { ".": { dependencies: { foo: "1.0.0", bar: "1.0.0", baz: "1.0.0" } } },
      packages: { "foo@1.0.0": {}, "bar@1.0.0": {}, "baz@1.0.0": {} },
    });

    expect(Object.keys(graph.packages).sort()).toEqual([
      "bar@1.0.0(patch_hash=ccc)",
      "baz@1.0.0(patch_hash=ddd)",
      "foo@1.0.0(patch_hash=aaa,bbb)",
    ]);
  });

  it("reports dependencies that aren't in the lock file or whose version can't be derived as missing", () => {
    const graph = getGraph({ projects: { ".": { dependencies: { foo: "catalog:", bar: "1.0.0" } } }, packages: {} });

    expect(getWorkspaceDependencies(graph, ".")).toEqual({
      dependencies: ["bar@1.0.0", "foo@catalog:"],
      missing: ["bar@1.0.0", "foo@catalog:"],
    });
  });
});
