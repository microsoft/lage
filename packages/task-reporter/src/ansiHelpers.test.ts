import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import * as ansi from "./ansiHelpers.js";
import { ansiEscape as esc, gradient, setAnsiDisabled, stripAnsi, visibleLineCount } from "./ansiHelpers.js";
import { setStdoutOverride } from "./write.js";

type AnsiFunction = keyof {
  // eslint-disable-next-line @typescript-eslint/no-unsafe-function-type
  [K in keyof typeof ansi]: (typeof ansi)[K] extends Function ? K : never;
};

describe("ansiHelpers", () => {
  const mockWrite = jest.fn();

  beforeAll(() => {
    setStdoutOverride({ write: mockWrite, columns: 120 });
  });

  beforeEach(() => {
    // ensure the default state for jest at the start of each test
    // (each one should set state it needs)
    setAnsiDisabled(true);
  });

  afterEach(() => {
    setAnsiDisabled(true);
  });

  afterAll(() => {
    setStdoutOverride(undefined);
  });

  const lineFunctions = ["clearLine", "clearScreen", "moveUpLines", "moveDownLines"] as const;

  describe("line functions respect ansiDisabled", () => {
    it.each(lineFunctions)("%s", (name) => {
      const args = name === "clearLine" || name === "clearScreen" ? [] : [1];
      const func = ansi[name];

      setAnsiDisabled(true);
      func(...args);
      expect(mockWrite).not.toHaveBeenCalled();

      setAnsiDisabled(false);
      func(...args);
      expect(mockWrite).toHaveBeenCalled();
    });
  });

  const excludedFunctions: AnsiFunction[] = ["setAnsiDisabled", "stripAnsi", "visibleLineCount", ...lineFunctions];
  const ansiFunctions = (Object.keys(ansi) as (keyof typeof ansi)[]).filter(
    (name) => typeof ansi[name] === "function" && !excludedFunctions.includes(name)
  );

  // Test that each relevant function respects ansiDisabled.
  // This covers the basic color/formatter functions, as well as the gradient function.
  describe("formatters respect ansiDisabled", () => {
    it.each(ansiFunctions)("%s", (name) => {
      const func = ansi[name] as ansi.Formatter;

      setAnsiDisabled(true);
      expect(func("plain")).not.toContain(esc);
      expect(mockWrite).not.toHaveBeenCalled();

      setAnsiDisabled(false);
      const formatted = func("text");
      expect(formatted).toContain(esc);
      expect(formatted).not.toEqual("text");
      // If this has been called, it means a function should be added to excludedFunctions
      expect(mockWrite).not.toHaveBeenCalled();
    });
  });

  describe("formatters", () => {
    const red = `${esc}31m`;
    const cyan = `${esc}36m`;
    const reset = `${esc}39m`;

    it("can render a single color and restore the default color", () => {
      setAnsiDisabled(false);

      expect(ansi.red("text")).toEqual(`${red}text${reset}`);
    });

    it("can render multiple colors and restore the previous color", () => {
      setAnsiDisabled(false);

      expect(ansi.red(`red text with nested ${ansi.cyan("cyan text")} is fancy`)).toEqual(
        `${red}red text with nested ${cyan}cyan text${red} is fancy${reset}`
      );

      // https://github.com/microsoft/cloudpack/issues/2287
      const doubleNested = ansi.red(`Hi, ${ansi.cyan("I am cyan")}, I am red, ${ansi.cyan("I am cyan")} and I am red `);
      // Handling of nested colors varies between libraries, but this is what picocolors does,
      // and it works as expected when console logged
      expect(doubleNested).toEqual(`${red}Hi, ${cyan}I am cyan${red}, I am red, ${cyan}I am cyan${red} and I am red ${reset}`);
    });
  });

  describe("gradient", () => {
    it("returns empty for an empty string", () => {
      setAnsiDisabled(false);
      expect(gradient("")).toEqual("");
    });

    // More importantly, this shouldn't divide by 0...
    it("uses the start color for a single character", () => {
      setAnsiDisabled(false);

      const start = [250, 30, 60] as const;
      const end = [150, 60, 0] as const;
      const result = gradient("A", start, end);
      expect(result).toEqual(`${esc}38;2;${start[0]};${start[1]};${start[2]}mA${esc}39m`);
    });

    it("renders a gradient", () => {
      setAnsiDisabled(false);

      const start = [250, 30, 0] as const;
      const end = [150, 60, 0] as const;
      const result = gradient("ABC", start, end);
      // The gradient step size used should be inclusive of both ends of the range
      expect(result).toEqual(
        `${esc}38;2;${start[0]};${start[1]};0mA${esc}39m` +
          `${esc}38;2;${200};${45};0mB${esc}39m` +
          `${esc}38;2;${end[0]};${end[1]};0mC${esc}39m`
      );
    });
  });

  describe("stripAnsi", () => {
    it("removes ANSI codes", () => {
      // The function's behavior doesn't change with this option, but we use it to generate input
      setAnsiDisabled(false);
      const redText = ansi.red("text");
      const gradientText = gradient("text");
      const result = stripAnsi(ansi.bold(`${redText} ${gradientText}`));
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
      setAnsiDisabled(false);
      // "text" is 4 visible chars, well under 80 columns
      expect(visibleLineCount(ansi.red("text"), 80)).toBe(1);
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
      setAnsiDisabled(false);
      // 10 visible chars with ANSI codes — raw length is much larger but visible fits in 10 columns
      const text = ansi.red("a".repeat(10));
      expect(visibleLineCount(text, 10)).toBe(1);
      expect(visibleLineCount(text, 5)).toBe(2);
    });
  });
});
