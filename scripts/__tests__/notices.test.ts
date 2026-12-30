import { afterEach, describe, expect, it, jest } from "@jest/globals";
import execa from "execa";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { nativeTargets } from "../rust/constants.js";
import { cargoAboutVersion, generateNotices } from "../rust/notices.js";

const roots: string[] = [];

type Run = (command: string, args: readonly string[], options: execa.SyncOptions<string>) => execa.ExecaSyncReturnValue<string>;

/** Create a locked-inventory and toolchain fixture without invoking Cargo or accessing the network. */
function createFixture(): { root: string; destination: string; run: jest.SpiedFunction<Run> } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "native-notices-"));
  roots.push(root);
  const wrapper = path.join(root, "packages/glob-hasher");
  const dependency = path.join(root, "dependency");
  const sysroot = path.join(root, "toolchain");
  const docs = path.join(sysroot, "share/doc/rust");
  fs.mkdirSync(wrapper, { recursive: true });
  fs.mkdirSync(dependency);
  fs.mkdirSync(path.join(docs, "licenses"), { recursive: true });
  fs.writeFileSync(path.join(root, "LICENSE"), "project license");
  fs.writeFileSync(path.join(dependency, "NOTICE"), "Upstream notice\r\nAll contributors\r\n");
  fs.writeFileSync(path.join(dependency, "COPYRIGHT.txt"), "Upstream copyright");
  fs.writeFileSync(path.join(dependency, "AUTHORS"), "Example Authors");
  fs.writeFileSync(
    path.join(docs, "COPYRIGHT-library.html"),
    `<html><body>
      <h2 id="in-tree-files">In-tree files</h2>
      <div>
        <p><b>File/Directory:</b> <code>.</code></p>
        <p><b>License:</b> Apache-2.0 OR MIT</p>
        <p><b>Copyright:</b> Rust &amp; contributors</p>
        <div>
          <p><b>File/Directory:</b> <code>library/core/src/unicode/unicode_data.rs</code></p>
          <p><b>License:</b> Unicode-3.0</p>
          <p><b>Copyright:</b> Unicode contributors</p>
        </div>
      </div>
      <h2 id="out-of-tree-dependencies">Out-of-tree dependencies</h2>
      <h3>example-1.2.3</h3>
      <p><b>License:</b> MIT OR Apache-2.0</p>
      <p><b>Notices:</b></p>
      <details><summary><code>LICENSE-MIT</code></summary><pre>Copyright Rust dependency\nMIT dependency permission</pre></details>
      <details><summary><code>LICENSE-APACHE</code></summary><pre>Apache alternative not selected</pre></details>
    </body></html>`
  );
  for (const license of ["MIT", "Apache-2.0", "BSD-2-Clause", "Unicode-3.0"]) {
    fs.writeFileSync(path.join(docs, "licenses", `${license}.txt`), `${license} standard-library license text`);
  }
  const component = {
    name: "example",
    version: "1.2.3",
    source: "registry+https://github.com/rust-lang/crates.io-index",
    repository: "https://example.com/source",
    manifest_path: path.join(dependency, "Cargo.toml"),
  };
  const inventory = {
    crates: [
      { package: { ...component, name: "glob-hasher", source: null, manifest_path: path.join(wrapper, "Cargo.toml") }, license: "MIT" },
      { package: component, license: "MIT" },
    ],
    licenses: [
      {
        name: "MIT License",
        id: "MIT",
        text: "Copyright Example & Authors\r\nPermission notice",
        source_path: path.join(dependency, "LICENSE"),
        used_by: [{ crate: component }],
      },
    ],
  };
  const runner: { sync: Run } = execa;
  const run = jest.spyOn(runner, "sync").mockImplementation((command, args) => {
    const stdout =
      command === "cargo-about"
        ? args?.[0] === "--version"
          ? `cargo-about ${cargoAboutVersion}`
          : JSON.stringify(inventory)
        : args?.[0] === "--print"
          ? sysroot
          : "rustc 1.97.0 (fixture)";
    return { stdout } as execa.ExecaSyncReturnValue<string>;
  });
  return { root, destination: path.join(wrapper, "NOTICE"), run };
}

afterEach(() => {
  jest.restoreAllMocks();
  for (const root of roots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

describe("native license notices", () => {
  it("preserves crate attribution, upstream notices, source links, and standard-library licenses as plain text", () => {
    const { root, destination, run } = createFixture();
    generateNotices(root, false);
    const notice = fs.readFileSync(destination, "utf8");
    for (const text of [
      "example 1.2.3: MIT",
      "https://crates.io/api/v1/crates/example/1.2.3/download",
      "Copyright Example & Authors\nPermission notice",
      "Upstream copyright",
      "Example Authors",
      "Upstream notice\nAll contributors",
      "Rust 1.97.0 standard library",
      "Rust & contributors",
      "Unicode-3.0 standard-library license text",
    ]) {
      expect(notice).toContain(text);
    }
    expect(notice).not.toContain("<h1>");
    expect(notice).not.toContain("\r");
    expect(notice).not.toContain(root);
    expect(run).toHaveBeenNthCalledWith(
      1,
      "cargo",
      ["install", "cargo-about", "--locked", "--version", cargoAboutVersion, "--features", "cli,ureq/rustls"],
      { cwd: path.join(root, "packages/glob-hasher"), stdio: "inherit" }
    );
    expect(run).toHaveBeenCalledWith(
      "cargo-about",
      ["generate", "--locked", "--fail", "--format", "json", ...nativeTargets.flatMap(({ triple }) => ["--target", triple])],
      expect.objectContaining({ cwd: path.join(root, "packages/glob-hasher") })
    );
  });

  it("selects MIT alternatives, preserves distinct notices, and separates sections", () => {
    const { root, destination } = createFixture();
    generateNotices(root, false);
    const notice = fs.readFileSync(destination, "utf8");
    expect(notice).toContain("Rust & contributors");
    expect(notice).toContain("Unicode contributors");
    expect(notice).toContain("Copyright Rust dependency\nMIT dependency permission");
    expect(notice).toContain("MIT standard-library license text");
    expect(notice).not.toContain("Apache alternative not selected");
    expect(notice).not.toContain("Apache-2.0 standard-library license text");
    expect(notice).not.toContain("File/Directory:");
    expect(notice).toContain("\n\n----\n\nCargo components\n");
    expect(notice).toContain("\n\n----\n\nRust 1.97.0 standard library\n");
  });

  it("accepts matching notices in check mode without rewriting them, including CRLF checkouts", () => {
    const { root, destination } = createFixture();
    generateNotices(root, false);
    const original = fs.readFileSync(destination, "utf8").replace(/\n/g, "\r\n");
    fs.writeFileSync(destination, original);
    const write = jest.spyOn(fs, "writeFileSync");
    generateNotices(root, true);
    expect(write).not.toHaveBeenCalled();
    expect(fs.readFileSync(destination, "utf8")).toBe(original);
  });

  it("rejects stale notices in check mode without replacing the checked-in file", () => {
    const { root, destination } = createFixture();
    fs.writeFileSync(destination, "old notices");
    expect(() => generateNotices(root, true)).toThrow("NOTICE changed");
    expect(fs.readFileSync(destination, "utf8")).toBe("old notices");
  });

  it("rejects canonical license text without upstream attribution", () => {
    const { root, destination, run } = createFixture();
    fs.writeFileSync(destination, "old notices");
    run
      .mockReturnValueOnce({ stdout: "" } as execa.ExecaSyncReturnValue<string>)
      .mockReturnValueOnce({ stdout: `cargo-about ${cargoAboutVersion}` } as execa.ExecaSyncReturnValue<string>)
      .mockReturnValueOnce({
        stdout: JSON.stringify({ crates: [], licenses: [{ id: "MIT", source_path: null, used_by: [{ crate: { name: "example" } }] }] }),
      } as execa.ExecaSyncReturnValue<string>);
    expect(() => generateNotices(root, false)).toThrow("add a checksum-verified clarification");
    expect(fs.readFileSync(destination, "utf8")).toBe("old notices");
  });

  it("rejects an installation that does not provide the pinned version", () => {
    const { root, destination, run } = createFixture();
    run
      .mockReturnValueOnce({ stdout: "" } as execa.ExecaSyncReturnValue<string>)
      .mockReturnValueOnce({ stdout: "cargo-about 0.0.0" } as execa.ExecaSyncReturnValue<string>);
    expect(() => generateNotices(root, false)).toThrow("installation did not provide the expected version");
    expect(fs.existsSync(destination)).toBe(false);
  });

  it("preserves existing notices when installing the generator fails", () => {
    const { root, destination, run } = createFixture();
    fs.writeFileSync(destination, "old notices");
    run.mockImplementationOnce(() => {
      throw new Error("installation failed");
    });
    expect(() => generateNotices(root, false)).toThrow("installation failed");
    expect(fs.readFileSync(destination, "utf8")).toBe("old notices");
  });

  it("preserves existing notices when standard-library attribution is unavailable", () => {
    const { root, destination } = createFixture();
    fs.writeFileSync(destination, "old notices");
    fs.rmSync(path.join(root, "toolchain/share/doc/rust/COPYRIGHT-library.html"));
    expect(() => generateNotices(root, false)).toThrow(/ENOENT/);
    expect(fs.readFileSync(destination, "utf8")).toBe("old notices");
  });
});
