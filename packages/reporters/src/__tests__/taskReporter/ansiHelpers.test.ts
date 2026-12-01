import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import chalk from "chalk";
import * as ansi from "../../taskReporter/ansiHelpers.js";
import { ansiEscape as esc, colors, gradient, stripAnsi, visibleLineCount } from "../../taskReporter/ansiHelpers.js";
import { setStdoutOverride } from "../../taskReporter/write.js";

describe("ansiHelpers", () => {
  const mockWrite = jest.fn();

  beforeAll(() => {
    setStdoutOverride({ write: mockWrite, columns: 120 });
  });

  beforeEach(() => {
    jest.replaceProperty(chalk, "level", 1);
    jest.replaceProperty(colors, "level", 1);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(() => {
    setStdoutOverride(undefined);
  });

  const lineFunctions = ["clearLine", "moveUpLines", "moveDownLines"] as const;

  describe("line functions respect Chalk's color level", () => {
    it.each(lineFunctions)("%s", (name) => {
      const args = name === "clearLine" ? [] : [1];
      const func = ansi[name];

      jest.replaceProperty(colors, "level", 0);
      func(...args);
      expect(mockWrite).not.toHaveBeenCalled();

      jest.replaceProperty(colors, "level", 1);
      func(...args);
      expect(mockWrite).toHaveBeenCalled();
    });
  });

  describe("gradient", () => {
    beforeEach(() => {
      jest.replaceProperty(colors, "level", 3);
    });

    it("returns empty for an empty string", () => {
      expect(gradient("")).toBe("");
    });

    it("uses the start color for a single character", () => {
      expect(gradient("A")).toBe(`${esc}38;2;255;0;0mA${esc}39m`);
    });

    it("includes the default start and end colors in the gradient", () => {
      expect(gradient("ABC")).toBe(`${esc}38;2;255;0;0mA${esc}39m` + `${esc}38;2;255;82;0mB${esc}39m` + `${esc}38;2;255;165;0mC${esc}39m`);
    });

    it("supports custom start and end colors", () => {
      expect(gradient("ABC", [237, 178, 77], [0, 255, 255])).toBe(
        `${esc}38;2;237;178;77mA${esc}39m` + `${esc}38;2;118;216;166mB${esc}39m` + `${esc}38;2;0;255;255mC${esc}39m`
      );
    });

    it("applies endpoint colors to whole Unicode characters", () => {
      expect(gradient("A\u{1f600}")).toBe(`${esc}38;2;255;0;0mA${esc}39m${esc}38;2;255;165;0m\u{1f600}${esc}39m`);
    });

    it("returns plain text when colors are disabled", () => {
      jest.replaceProperty(colors, "level", 0);
      expect(gradient("ABC")).toBe("ABC");
    });
  });

  describe("stripAnsi", () => {
    it("removes ANSI codes", () => {
      const redText = chalk.red("text");
      const rgbText = chalk.rgb(237, 178, 77)("text");
      const result = stripAnsi(chalk.bold(`${redText} ${rgbText}`));
      expect(result).toEqual("text text");
    });
  });

  describe("visibleLineCount", () => {
    it("returns 1 for empty string", () => {
      expect(visibleLineCount("", 80)).toBe(1);
    });

    it("returns 1 for text shorter than columns", () => {
      expect(visibleLineCount("hello", 80)).toBe(1);
    });

    it("returns 1 when text exactly fits columns", () => {
      expect(visibleLineCount("a".repeat(80), 80)).toBe(1);
    });

    it("returns 2 when text wraps once", () => {
      expect(visibleLineCount("a".repeat(81), 80)).toBe(2);
    });

    it("counts newlines as line breaks", () => {
      expect(visibleLineCount("a\nb\nc", 80)).toBe(3);
    });

    it("handles wrapping and newlines together", () => {
      // 81 chars wraps to 2 lines, then newline starts a 3rd
      expect(visibleLineCount("a".repeat(81) + "\nb", 80)).toBe(3);
    });

    it("ignores ANSI codes when counting width", () => {
      // "text" is 4 visible chars, well under 80 columns
      expect(visibleLineCount(chalk.red("text"), 80)).toBe(1);
    });

    it("counts tab characters as 1 column (no tab-stop expansion)", () => {
      // Tabs are counted as single characters, matching the old _countLines behavior.
      // The reporter never generates tabs itself; they could only come from console.log output.
      expect(visibleLineCount("\t\t\t", 80)).toBe(1);
      expect(visibleLineCount("a\tb", 3)).toBe(1);
      expect(visibleLineCount("a\tb", 2)).toBe(2);
    });

    it("counts trailing newline as an additional line", () => {
      expect(visibleLineCount("a\n", 80)).toBe(2);
      expect(visibleLineCount("a\nb\n", 80)).toBe(3);
      expect(visibleLineCount("\n", 80)).toBe(2);
    });

    it("wraps based on visible width, not raw length", () => {
      // 10 visible chars with ANSI codes — raw length is much larger but visible fits in 10 columns
      const text = chalk.red("a".repeat(10));
      expect(visibleLineCount(text, 10)).toBe(1);
      expect(visibleLineCount(text, 5)).toBe(2);
    });
  });
});
