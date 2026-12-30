import { afterEach, beforeAll, describe, expect, it, jest } from "@jest/globals";
import { createTestFileStructure, removeTempDir } from "@lage-run/test-utilities";
import fs from "fs";
import path from "path";
import { BundleError } from "./utils/BundleError.js";
import { noticeFilename } from "./license/writeNotice.js";
import { bundleNode } from "./bundleNode.js";

const processEnv = { ...process.env };
// jest.unstable_mockModule('@ms-cloudpack/environment', () => ({
//   // ensure consistent formatting
//   environmentInfo: { isJest: true, isCI: false },
// }));

describe("bundleNode", () => {
  let cwd = "";

  const basePackageJson = {
    name: "test-package",
    version: "1.0.0",
    files: ["dist", noticeFilename],
  };

  const mockLog = jest.fn((_method: "log" | "warn" | "error", ..._args: unknown[]) => {});

  function getAllLogs() {
    return (
      mockLog.mock.calls
        // join lines in a way that avoids trailing whitespace
        .map(([method, ...args]) => `[${method}]${!args[0] || (args[0] as string)[0] === "\n" ? "" : " "}${args.join(" ")}`)
        .join("\n")
        .replaceAll(cwd, "<root>")
        .replace(/\\/g, "/")
    );
  }

  function bundleNodeWrapper(opts?: Partial<Parameters<typeof bundleNode>[0]>) {
    return bundleNode({
      cwd,
      entryPoints: { index: "src/index.ts" },
      outDir: "dist",
      ...opts,
      // esbuild doesn't have a way to redirect its output streams without spawning a separate process,
      // so we have to silence it and can't verify those logs
      esbuildOptions: { logLevel: "silent", ...opts?.esbuildOptions },
    });
  }

  beforeAll(() => {
    jest.spyOn(console, "log").mockImplementation((...args) => mockLog("log", ...args));
    jest.spyOn(console, "warn").mockImplementation((...args) => mockLog("warn", ...args));
    jest.spyOn(console, "error").mockImplementation((...args) => mockLog("error", ...args));
  });

  afterEach(async () => {
    jest.clearAllMocks();
    cwd && (await removeTempDir(cwd));
    cwd = "";
  });

  it("bundles successfully, including devDependencies and externalizing node built-ins", async () => {
    cwd = await createTestFileStructure({
      "package.json": { ...basePackageJson, devDependencies: { foo: "*" } },
      "src/index.ts": 'import path from "path"; import { foo } from "foo"; console.log(path.resolve(".")); export { foo };',
      "node_modules/foo/package.json": { name: "foo", version: "1.0.0", type: "module", license: "MIT" },
      "node_modules/foo/index.js": "export const foo = 42;",
    });

    await bundleNodeWrapper();

    const fileContents = fs.readFileSync(path.join(cwd, "dist/index.js"), "utf8");
    // foo contents are bundled
    expect(fileContents).toContain("foo = 42");
    // require shim is injected
    expect(fileContents).toContain("var require = ");
    // path import is preserved
    expect(fileContents).toContain('import path from "path"');

    // the contents are tested separately
    expect(fs.existsSync(path.join(cwd, noticeFilename))).toBe(true);

    expect(getAllLogs()).toMatchInlineSnapshot(`
      "[log]
      [log] Bundling package with esbuild...

      [log] Wrote license notices to <root>/NOTICE.txt

      [log] Included external dependencies:
        - node_modules/foo

      [log] Bundling completed!
      "
    `);
  });

  it("bundles successfully, externalizing dependencies and peerDependencies", async () => {
    cwd = await createTestFileStructure({
      "package.json": { ...basePackageJson, dependencies: { foo: "*" }, peerDependencies: { bar: "*" } },
      "src/index.ts": 'import { foo } from "foo"; import { bar } from "bar"; console.log(foo, bar); export { foo };',
      "node_modules/bar/package.json": { name: "bar", version: "1.0.0", type: "module", license: "MIT" },
      "node_modules/bar/index.js": "export const bar = 99;",
      "node_modules/foo/package.json": { name: "foo", version: "1.0.0", type: "module", license: "MIT" },
      "node_modules/foo/index.js": "export const foo = 42;",
    });

    await bundleNodeWrapper();

    const fileContents = fs.readFileSync(path.join(cwd, "dist/index.js"), "utf8");
    // foo and bar are externalized
    expect(fileContents).toContain('import { foo } from "foo"');
    expect(fileContents).toContain('import { bar } from "bar"');

    const logs = getAllLogs();
    expect(logs).not.toContain("Included external dependencies");
  });

  it("bundles as CJS", async () => {
    cwd = await createTestFileStructure({
      "package.json": { ...basePackageJson, dependencies: { foo: "*" }, devDependencies: { bar: "*" } },
      "src/index.ts": 'import { foo } from "foo"; import { bar } from "bar"; console.log(foo, bar); export { foo };',
      "node_modules/bar/package.json": { name: "bar", version: "1.0.0", type: "module", license: "MIT" },
      "node_modules/bar/index.js": "export const bar = 99;",
      "node_modules/foo/package.json": { name: "foo", version: "1.0.0", type: "module", license: "MIT" },
      "node_modules/foo/index.js": "export const foo = 42;",
    });

    await bundleNodeWrapper({ esbuildOptions: { format: "cjs" } });

    const fileContents = fs.readFileSync(path.join(cwd, "dist/index.js"), "utf8");
    // devDependency bar is bundled
    expect(fileContents).toContain("bar = 99");
    // dependency foo is externalized
    expect(fileContents).not.toContain("foo = 42");
    expect(fileContents).toContain('require("foo")');
    // no require shim
    expect(fileContents).not.toContain("const require =");
  });

  it("throws BundleError on build failure", async () => {
    cwd = await createTestFileStructure({
      "package.json": basePackageJson,
      "src/index.ts": 'import { foo } from "nonexistent-package"; export { foo };',
    });

    const err = await bundleNodeWrapper().catch((e) => e as Error);
    expect(err).toBeInstanceOf(BundleError);
    expect(err).toHaveProperty("alreadyLogged", true);
    expect(err?.message).toEqual("Bundling failed with 1 error(s)!");
    expect(String(err?.cause)).toContain('Could not resolve "nonexistent-package"');
  });

  // covered in more detail by verifyPackageJson.test.ts
  it("throws BundleError when package.json is missing required files entries", async () => {
    cwd = await createTestFileStructure({
      // 'dist' is missing from files
      "package.json": { name: "test-package", version: "1.0.0", files: [noticeFilename] },
      "src/index.ts": 'export const hello = "world";',
    });

    const err = await bundleNodeWrapper().catch((e) => e as Error);
    expect(err).toBeInstanceOf(BundleError);
    expect(err).toHaveProperty("alreadyLogged", false);
    expect(err?.message).toContain('"dist"');
  });

  // covered in more detail by analyzeLicenses.test.ts
  it("throws BundleError when a bundled dependency has an invalid license", async () => {
    cwd = await createTestFileStructure({
      "package.json": basePackageJson,
      "src/index.ts": 'import { foo } from "unlicensed-lib"; export { foo };',
      "node_modules/unlicensed-lib/package.json": { name: "unlicensed-lib", version: "1.0.0" },
      "node_modules/unlicensed-lib/index.js": "export const foo = 42;",
    });

    const err = await bundleNodeWrapper().catch((e) => e as Error);
    expect(err).toBeInstanceOf(BundleError);
    expect(err).toHaveProperty("alreadyLogged", true);
    expect(err?.message).toEqual("Bundling failed with 1 error(s)!");
    expect(String(err?.cause)).toMatch(/unlicensed-lib@1\.0\.0.*\s+- Missing "license"/);
  });

  it("throws BundleError when a bundled dependency has an unacceptable license", async () => {
    cwd = await createTestFileStructure({
      "package.json": basePackageJson,
      "src/index.ts": 'import { foo } from "nope"; export { foo };',
      "node_modules/nope/package.json": { name: "nope", version: "1.0.0", license: "MIT" },
      "node_modules/nope/index.js": "export const foo = 42;",
    });

    // verify it's passed through by banning a license which is usually allowed
    const err = await bundleNodeWrapper({ unacceptableLicenseTest: (license) => license === "MIT" }).catch((e) => e as Error);
    expect(err).toBeInstanceOf(BundleError);
    expect(err).toHaveProperty("alreadyLogged", true);
  });

  it("writes NOTICE.txt to noticeDir when set", async () => {
    cwd = await createTestFileStructure({
      "package.json": { ...basePackageJson, files: ["dist", `notices/${noticeFilename}`] },
      "src/index.ts": 'import { foo } from "my-lib"; export { foo };',
      "node_modules/my-lib/package.json": { name: "my-lib", version: "2.3.4", license: "MIT" },
      "node_modules/my-lib/index.js": "export const foo = 42;",
    });

    await bundleNodeWrapper({ noticeDir: "notices" });

    expect(fs.existsSync(path.join(cwd, "notices", noticeFilename))).toBe(true);
    expect(fs.existsSync(path.join(cwd, noticeFilename))).toBe(false);
  });

  // covered in more detail by writeNotice.test.ts
  it("writes NOTICE.txt for bundled deps but not for the package itself", async () => {
    cwd = await createTestFileStructure({
      "package.json": basePackageJson,
      "src/index.ts": 'import { foo } from "my-lib"; import { bar } from "lib2"; import { baz } from "lib3"; export { foo, bar, baz };',
      "node_modules/my-lib/package.json": { name: "my-lib", version: "2.3.4", license: "MIT" },
      "node_modules/my-lib/index.js": "export const foo = 42;",
      "node_modules/lib2/package.json": { name: "lib2", version: "1.2.3", license: "Apache-2.0" },
      "node_modules/lib2/LICENSE": "full license text from LICENSE file",
      "node_modules/lib2/index.js": "export const bar = 99;",
      "node_modules/lib3/package.json": { name: "lib3", version: "0.1.0", license: "MIT" },
      "node_modules/lib3/index.js": "export const baz = 123;",
    });

    await bundleNodeWrapper({ excludeFromNotice: (dep) => dep.name === "lib3" });

    const notice = fs.readFileSync(path.join(cwd, noticeFilename), "utf8");
    expect(notice).toContain("my-lib");
    expect(notice).not.toContain("test-package");
    expect(notice).toMatchInlineSnapshot(`
      "NOTICES

      This package incorporates material as listed below or described in the code.

      ----

      lib2 1.2.3 - Apache-2.0

      full license text from LICENSE file

      ----

      my-lib 2.3.4 - MIT"
    `);
  });
});
