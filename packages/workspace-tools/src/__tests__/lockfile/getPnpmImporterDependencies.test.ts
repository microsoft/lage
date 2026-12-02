import { describe, expect, it } from "@jest/globals";
import { getPnpmImporterDependencies } from "../../lockfile/getPnpmImporterDependencies.js";
import type { PnpmLockFile } from "../../lockfile/types.js";

describe("getPnpmImporterDependencies", () => {
  it("returns undefined for an importer that isn't in the lock file", () => {
    const lockFile: PnpmLockFile = { lockfileVersion: "9.0", importers: { ".": {} } };

    expect(getPnpmImporterDependencies(lockFile, "packages/missing")).toBeUndefined();
  });

  it("includes transitive and optional dependencies but not workspace links", () => {
    const lockFile: PnpmLockFile = {
      lockfileVersion: "9.0",
      importers: {
        "packages/a": {
          dependencies: { foo: { specifier: "^1.0.0", version: "1.0.0" }, b: { specifier: "*", version: "link:../b" } },
          devDependencies: { tool: { specifier: "catalog:", version: "3.0.0" } },
          optionalDependencies: { native: { specifier: "^4.0.0", version: "4.0.0" } },
        },
      },
      snapshots: {
        "foo@1.0.0": { dependencies: { shared: "2.0.0" }, optionalDependencies: { "shared-optional": "2.1.0" } },
        "shared@2.0.0": { dependencies: { foo: "1.0.0" } },
        "shared-optional@2.1.0": {},
        "tool@3.0.0": {},
        "native@4.0.0": {},
      },
    };

    expect(getPnpmImporterDependencies(lockFile, "packages/a")).toEqual([
      "foo@1.0.0",
      "native@4.0.0",
      "shared-optional@2.1.0",
      "shared@2.0.0",
      "tool@3.0.0",
    ]);
  });

  it("keeps peer and patch variants of the same version separate", () => {
    const lockFile: PnpmLockFile = {
      lockfileVersion: "9.0",
      importers: {
        "packages/old": { dependencies: { env: { specifier: "^30.0.0", version: "30.0.0(jsdom@26.0.0)" } } },
        "packages/new": { dependencies: { env: { specifier: "^30.0.0", version: "30.0.0(jsdom@31.0.0)" } } },
        "packages/patched": { dependencies: { lib: { specifier: "1.0.0", version: "1.0.0(patch_hash=abc)" } } },
      },
      snapshots: {
        "env@30.0.0(jsdom@26.0.0)": { dependencies: { jsdom: "26.0.0" } },
        "env@30.0.0(jsdom@31.0.0)": { dependencies: { jsdom: "31.0.0" } },
        "jsdom@26.0.0": {},
        "jsdom@31.0.0": {},
        "lib@1.0.0(patch_hash=abc)": {},
      },
    };

    expect(getPnpmImporterDependencies(lockFile, "packages/old")).toEqual(["env@30.0.0(jsdom@26.0.0)", "jsdom@26.0.0"]);
    expect(getPnpmImporterDependencies(lockFile, "packages/new")).toEqual(["env@30.0.0(jsdom@31.0.0)", "jsdom@31.0.0"]);
    expect(getPnpmImporterDependencies(lockFile, "packages/patched")).toEqual(["lib@1.0.0(patch_hash=abc)"]);
  });

  it("resolves npm aliases to the aliased package entry", () => {
    const lockFile: PnpmLockFile = {
      lockfileVersion: "9.0",
      importers: {
        ".": {
          dependencies: {
            "icons-legacy": { specifier: "npm:@scope/icons@2.0.0", version: "@scope/icons@2.0.0(react@18.0.0)" },
            "string-width-cjs": { specifier: "npm:string-width@4.2.3", version: "string-width@4.2.3" },
          },
        },
      },
      snapshots: {
        "@scope/icons@2.0.0(react@18.0.0)": { dependencies: { react: "18.0.0" } },
        "string-width@4.2.3": { dependencies: { "strip-ansi-cjs": "strip-ansi@6.0.1" } },
        "strip-ansi@6.0.1": {},
        "react@18.0.0": {},
      },
    };

    expect(getPnpmImporterDependencies(lockFile, ".")).toEqual([
      "@scope/icons@2.0.0(react@18.0.0)",
      "react@18.0.0",
      "string-width@4.2.3",
      "strip-ansi@6.0.1",
    ]);
  });

  it("reads lockfileVersion 6.0 dependency edges from `packages` keys with a leading slash", () => {
    const lockFile: PnpmLockFile = {
      lockfileVersion: "6.0",
      importers: { ".": { dependencies: { "react-dom": { specifier: "^18.0.0", version: "18.3.1(react@18.3.1)" } } } },
      packages: {
        "/react-dom@18.3.1(react@18.3.1)": { dependencies: { react: "18.3.1" } },
        "/react@18.3.1": {},
      },
    };

    expect(getPnpmImporterDependencies(lockFile, ".")).toEqual(["/react-dom@18.3.1(react@18.3.1)", "/react@18.3.1"]);
  });
});
