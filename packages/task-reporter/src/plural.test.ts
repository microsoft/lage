import { describe, it, expect } from "@jest/globals";
import { plural, pluralWords } from "./plural.js";

describe("pluralWords", () => {
  it("does not add s if count is 1", () => {
    expect(pluralWords(1, "package")).toBe("package");
  });

  it("adds s if count is not 1", () => {
    expect(pluralWords(0, "package")).toBe("packages");
    expect(pluralWords(2, "package")).toBe("packages");
  });

  it("uses pluralItem if provided if count is not 1", () => {
    expect(pluralWords(2, "package", "packageS")).toBe("packageS");
    expect(pluralWords(1, "package", "packages")).toBe("package");
  });

  it("replaces $s with s if count is not 1", () => {
    expect(pluralWords(2, "path$s missing")).toBe("paths missing");
  });

  it("removes $s if count is 1", () => {
    expect(pluralWords(1, "path$s missing")).toBe("path missing");
  });

  it("prefers pluralItem over $s replacement", () => {
    expect(pluralWords(2, "path$s missing", "pathS missing")).toBe("pathS missing");
    expect(pluralWords(1, "path$s missing", "pathS missing")).toBe("path missing");
  });
});

describe("plural", () => {
  it("does not add s if count is 1", () => {
    expect(plural(1, "package")).toBe("1 package");
  });

  it("adds s if count is not 1", () => {
    expect(plural(0, "package")).toBe("0 packages");
    expect(plural(2, "package")).toBe("2 packages");
  });

  it("uses pluralItem if provided if count is not 1", () => {
    expect(plural(2, "package", "packageS")).toBe("2 packageS");
    expect(plural(1, "package", "packages")).toBe("1 package");
  });

  it("replaces $s with s if count is not 1", () => {
    expect(plural(2, "path$s missing")).toBe("2 paths missing");
  });

  it("removes $s if count is 1", () => {
    expect(plural(1, "path$s missing")).toBe("1 path missing");
  });

  it("prefers pluralItem over $s replacement", () => {
    expect(plural(2, "path$s missing", "pathS missing")).toBe("2 pathS missing");
    expect(plural(1, "path$s missing", "pathS missing")).toBe("1 path missing");
  });
});
