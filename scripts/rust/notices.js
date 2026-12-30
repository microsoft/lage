const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const execa = require("execa");
const { parseDocument, DomUtils } = require("htmlparser2");
const { nativeTargets } = require("./constants.js");

const cargoAboutVersion = "0.9.3";

/** @typedef {{ name: string, version: string, repository?: string | null, source?: string | null, manifest_path: string }} Component */
/** @typedef {ReturnType<typeof parseDocument>["children"][number]} HtmlNode */

/**
 * Read labeled paragraphs without inheriting fields from nested exception records.
 * @param {HtmlNode[]} nodes
 */
function rustReportFields(nodes) {
  return nodes.flatMap((node) => {
    if (node.type !== "tag" || node.name !== "p") {
      return [];
    }
    const label = DomUtils.getElementsByTagName("b", node.children)[0];
    if (!label) {
      return [];
    }
    const name = DomUtils.textContent(label).trim();
    return [{ name, value: DomUtils.textContent(node).trim().slice(name.length).trim() }];
  });
}

/**
 * Select reviewed binary-redistribution terms, preferring MIT and rejecting new expressions for review.
 * @param {string} expression
 */
function rustLicenseSelection(expression) {
  switch (expression) {
    case "MIT":
    case "Apache-2.0 OR MIT":
    case "MIT OR Apache-2.0":
    case "MIT/Apache-2.0":
    case "MIT OR Apache-2.0 OR LGPL-2.1-or-later":
    case "Apache-2.0 WITH LLVM-exception OR Apache-2.0 OR MIT":
      return ["MIT"];
    case "BSD-2-Clause AND (Apache-2.0 OR MIT)":
      return ["BSD-2-Clause", "MIT"];
    case "BSD-2-Clause":
    case "Unicode-3.0":
      return [expression];
    case "Zlib":
      return [];
    default:
      throw new Error(`Unreviewed Rust standard-library license expression: ${expression}`);
  }
}

/**
 * Retain source attributions and selected dependency notices, not the report's navigation or unused license alternatives.
 * @param {string} rustDocs
 */
function rustStandardLibraryNotices(rustDocs) {
  const document = parseDocument(fs.readFileSync(path.join(rustDocs, "COPYRIGHT-library.html"), "utf8"));
  /** @type {Map<string, Set<string>>} */
  const copyrights = new Map();
  for (const record of DomUtils.getElementsByTagName("div", document.children)) {
    const fields = rustReportFields(record.children);
    const expression = fields.find(({ name }) => name === "License:")?.value;
    assert(expression, "Missing Rust standard-library source license; review COPYRIGHT-library.html");
    for (const license of rustLicenseSelection(expression)) {
      const holders = copyrights.get(license) || new Set();
      for (const field of fields.filter(({ name }) => name === "Copyright:")) {
        holders.add(field.value);
      }
      assert(holders.size, "Missing Rust standard-library copyright attribution");
      copyrights.set(license, holders);
    }
  }
  assert(copyrights.size, "Missing Rust standard-library source records; review COPYRIGHT-library.html");
  /** @type {Map<string, Set<string>>} */
  const notices = new Map();
  const excludedCrates = new Set([
    "cc",
    "shlex",
    "fortanix-sgx-abi",
    "hermit-abi",
    "moto-rt",
    "r-efi",
    "r-efi-alloc",
    "vex-sdk",
    "wasip1",
    "wasip2",
    "wasip3",
    "wit-bindgen",
  ]);
  assert(
    nativeTargets.every(({ triple }) => /-(?:apple-darwin|unknown-linux-(?:gnu|musl)|pc-windows-msvc)$/.test(triple)),
    "Review Rust standard-library notice exclusions for the new native target"
  );
  for (const heading of DomUtils.getElementsByTagName("h3", document.children)) {
    const component = DomUtils.textContent(heading).match(/[\w-]+-\d\S*$/)?.[0];
    assert(component, "Unrecognized Rust standard-library dependency heading");
    if (excludedCrates.has(component.replace(/-\d\S*$/, ""))) {
      continue;
    }
    /** @type {HtmlNode[]} */
    const nodes = [];
    for (let node = heading.nextSibling; node && !(node.type === "tag" && /^h[123]$/.test(node.name)); node = node.nextSibling) {
      nodes.push(node);
    }
    const expression = rustReportFields(nodes).find(({ name }) => name === "License:")?.value;
    assert(expression, `Missing Rust standard-library dependency license: ${component}`);
    const selected = rustLicenseSelection(expression);
    if (!selected.length) {
      continue;
    }
    let foundLicense = false;
    for (const detail of DomUtils.getElementsByTagName("details", nodes)) {
      const summary = DomUtils.getElementsByTagName("summary", detail.children)[0];
      const pre = DomUtils.getElementsByTagName("pre", detail.children)[0];
      assert(summary && pre, `Missing Rust standard-library notice text: ${component}`);
      const filename = DomUtils.textContent(summary).trim();
      if (/^LICENSE-APACHE/i.test(filename)) {
        continue;
      }
      if (/^LICENSE-MIT$/i.test(filename)) {
        assert(selected.includes("MIT"), `Unexpected MIT notice for ${component}`);
        foundLicense = true;
      } else {
        assert(/^(?:NOTICE|COPYRIGHT|AUTHORS)(?:[._-].*)?$/i.test(filename), `Unreviewed Rust notice file: ${component}/${filename}`);
      }
      const text = DomUtils.textContent(pre).replace(/\r\n/g, "\n").trim();
      assert(text, `Empty Rust standard-library notice: ${component}/${filename}`);
      const components = notices.get(text) || new Set();
      components.add(component);
      notices.set(text, components);
    }
    assert(foundLicense, `Missing selected Rust standard-library license text: ${component}`);
  }
  return [
    ...Array.from(copyrights, ([license, holders]) =>
      [
        `Rust standard-library license: ${license}`,
        ...Array.from(holders, (holder) => `Copyright: ${holder}`),
        fs.readFileSync(path.join(rustDocs, "licenses", `${license}.txt`), "utf8"),
      ].join("\n\n")
    ),
    ...Array.from(notices, ([text, components]) =>
      [`Rust standard-library dependencies: ${Array.from(components).join(", ")}`, text].join("\n\n")
    ),
  ];
}

/**
 * Generate or verify the combined Cargo and Rust standard-library notices for every published target.
 * @param {string} root
 * @param {boolean} check
 */
function generateNotices(root, check) {
  const cwd = path.join(root, "packages/glob-hasher");
  /** @type {import("execa").SyncOptions<string>} */
  const options = { cwd, encoding: "utf8", maxBuffer: 16 * 1024 * 1024, stdio: ["ignore", "pipe", "inherit"] };
  const expectedVersion = `cargo-about ${cargoAboutVersion}`;
  execa.sync("cargo", ["install", "cargo-about", "--locked", "--version", cargoAboutVersion, "--features", "cli,ureq/rustls"], {
    cwd,
    stdio: "inherit",
  });
  assert.equal(
    execa.sync("cargo-about", ["--version"], options).stdout.trim(),
    expectedVersion,
    `cargo-about ${cargoAboutVersion} installation did not provide the expected version`
  );
  fs.copyFileSync(path.join(root, "LICENSE"), path.join(cwd, "LICENSE"));
  const { stdout } = execa.sync(
    "cargo-about",
    ["generate", "--locked", "--fail", "--format", "json", ...nativeTargets.flatMap(({ triple }) => ["--target", triple])],
    options
  );
  /** @type {{ crates: { package: Component, license: string }[], licenses: { name: string, id: string, text: string, source_path: string | null, used_by: { crate: Component }[] }[] }} */
  const inventory = JSON.parse(stdout);
  for (const license of inventory.licenses) {
    assert(
      license.source_path,
      `Missing upstream ${license.id} license text for ${license.used_by.map(({ crate: component }) => component.name).join(", ")}; add a checksum-verified clarification to about.toml`
    );
  }
  const sections = [
    [
      "glob-hasher bundled component notices",
      `Generated with cargo-about ${cargoAboutVersion} by the Lage native build.`,
      "This inventory covers normal Cargo dependencies across all supported targets; build-dependency and dev-dependency edges are excluded.",
      "Unmodified crate sources are available at the version-specific download URLs below.",
    ].join("\n\n"),
    [
      "Cargo components",
      ...inventory.crates.map(({ package: component, license }) =>
        [
          `${component.name} ${component.version}: ${license}`,
          component.repository || "",
          component.source ? `https://crates.io/api/v1/crates/${component.name}/${component.version}/download` : "",
        ]
          .filter(Boolean)
          .join("\n")
      ),
    ].join("\n\n"),
    "Cargo license texts",
    ...inventory.licenses.map((license) =>
      [
        `${license.name} (${license.id})`,
        `Used by: ${license.used_by.map(({ crate: component }) => `${component.name} ${component.version}`).join(", ")}`,
        license.text,
      ].join("\n\n")
    ),
  ];
  for (const { package: component } of inventory.crates) {
    const directory = path.dirname(component.manifest_path);
    if (directory === cwd) {
      continue;
    }
    for (const entry of fs
      .readdirSync(directory, { withFileTypes: true })
      .sort((left, right) => left.name.localeCompare(right.name, "en"))) {
      if (entry.isFile() && /^(?:NOTICE|COPYRIGHT|AUTHORS)(?:[._-].*)?$/i.test(entry.name)) {
        sections.push(
          [`${component.name} ${component.version}: ${entry.name}`, fs.readFileSync(path.join(directory, entry.name), "utf8")].join("\n\n")
        );
      }
    }
  }
  const sysroot = execa.sync("rustc", ["--print", "sysroot"], options).stdout.trim();
  const rustVersion = execa.sync("rustc", ["--version"], options).stdout.trim().split(" ")[1];
  sections.push(
    [`Rust ${rustVersion} standard library`, `Source: https://github.com/rust-lang/rust/tree/${rustVersion}/library`].join("\n\n"),
    ...rustStandardLibraryNotices(path.join(sysroot, "share/doc/rust"))
  );
  const notices = sections.map((section) => section.replace(/\r\n/g, "\n").trim()).join("\n\n----\n\n") + "\n";
  const destination = path.join(cwd, "NOTICE");
  if (check) {
    assert.equal(
      fs.readFileSync(destination, "utf8").replace(/\r\n/g, "\n"),
      notices,
      "NOTICE changed; run yarn workspace glob-hasher notices and review the generated changes"
    );
  } else {
    fs.writeFileSync(destination, notices);
  }
}

module.exports = { generateNotices, cargoAboutVersion };
