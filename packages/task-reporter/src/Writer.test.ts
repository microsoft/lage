import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { Writer, stickyUpdateIntervalMs } from "./Writer.js";
import { ansiEscape as esc, setAnsiDisabled, stripAnsi } from "./ansiHelpers.js";
import { setStdoutOverride } from "./write.js";
import { Sticky } from "./Sticky.js";

describe("Writer", () => {
  const mockWrite = jest.fn();
  let writer: Writer;

  // ANSI cursor movement sequences emitted by the Writer
  const moveUp = (n: number) => `${esc}${n}A`;
  const clearLine = `${esc}2K`;
  const moveDown = (n: number) => `${esc}${n}B`;
  const fullClear = `${esc}2J${esc}3J${esc}H`;

  /**
   * The sequence emitted to clear N sticky lines:
   * move up N, then for each line (clearLine + moveDown 1), then move up N again.
   */
  function clearStickyLines(n: number): string[] {
    return [moveUp(n), ...Array.from({ length: n }, () => [clearLine, moveDown(1)]).flat(), moveUp(n)];
  }

  /** Get raw output lines (trimmed, non-empty) */
  function getOutput(options?: {
    /** If true, remove timestamps and strip ANSI codes from lines with timestamps */
    cleanTimestampLines?: boolean;
    /** Clear the mock output */
    clear?: boolean;
  }): string[] {
    const lines = mockWrite.mock.calls.flat();
    if (options?.clear) {
      mockWrite.mockClear();
    }
    return lines.map((str) => {
      let line = String(str).trim();
      if (options?.cleanTimestampLines && line.includes(":")) {
        line = stripAnsi(line).replace(/\d\d:\d\d:\d\d/, "[hh:mm:ss]");
      }
      return line;
    });
  }

  beforeAll(() => {
    setStdoutOverride({ write: mockWrite, columns: 80 });
    setAnsiDisabled(false);
  });

  beforeEach(() => {
    jest.useFakeTimers();
    writer = new Writer();
  });

  afterEach(async () => {
    jest.useRealTimers();
    await writer.dispose();
    mockWrite.mockClear();
  });

  afterAll(() => {
    setStdoutOverride(undefined);
    setAnsiDisabled(true);
  });

  describe("write", () => {
    it("writes text to stdout", () => {
      writer.write("hello");
      expect(getOutput()).toEqual(["hello"]);
    });

    it("writes multiple lines", () => {
      writer.write("line 1");
      writer.write("line 2");
      expect(getOutput()).toEqual(["line 1", "line 2"]);
    });
  });

  describe("stickies", () => {
    it("prints stickies after a write", () => {
      writer.setStickies(["sticky1", "sticky2"]);
      writer.write("log message");
      // setStickies prints sticky, then write() clears it, writes message, reprints sticky
      expect(getOutput()).toEqual(["sticky1", "sticky2", ...clearStickyLines(2), "log message", "sticky1", "sticky2"]);
    });

    it("throttles sticky reprints", () => {
      writer.setStickies(["sticky"]);
      writer.write("first");
      expect(getOutput({ clear: true })).toEqual(["sticky", ...clearStickyLines(1), "first", "sticky"]);

      // The throttled reprint should not fire yet
      jest.advanceTimersByTime(stickyUpdateIntervalMs - 1);
      expect(getOutput({ clear: true })).toEqual([]);

      // Now it should fire — clears old stickies, reprints
      jest.advanceTimersByTime(1);
      expect(getOutput()).toEqual([...clearStickyLines(1), "sticky"]);
    });

    it("does not reset the reprint timer when write is called", () => {
      writer.setStickies(["sticky"]);
      writer.write("first");
      mockWrite.mockClear();

      // Advance most of the way through the interval, then write again
      jest.advanceTimersByTime(stickyUpdateIntervalMs - 10);
      writer.write("second");
      mockWrite.mockClear();

      // The original timer should still fire on schedule (10ms left), not reset to a full interval
      jest.advanceTimersByTime(10);
      const output = getOutput();
      expect(output).toEqual([...clearStickyLines(1), "sticky"]);
    });

    it("updates stickies when setStickies is called with new values", () => {
      writer.setStickies(["sticky A"]);
      writer.write("message");
      mockWrite.mockClear();

      writer.setStickies(["sticky B"]);
      jest.advanceTimersByTime(stickyUpdateIntervalMs);
      const output = getOutput();
      expect(output).toContain("sticky B");
      expect(output).not.toContain("sticky A");
    });

    it("clears stickies immediately when set to empty", () => {
      writer.setStickies(["will be removed"]);
      writer.write("message");
      mockWrite.mockClear();

      writer.setStickies([]);
      writer.write("after clear");
      const output = getOutput();
      expect(output).toEqual([...clearStickyLines(1), "after clear"]);
    });

    it("handles spinning stickies", () => {
      writer.setStickies([new Sticky("building", "spinning")]);
      writer.write("log");
      const output = getOutput({ cleanTimestampLines: true });
      expect(output).toEqual([
        // The sticky has a timestamp, and the character rotates on each reprint
        "[[hh:mm:ss]] ⠋ building",
        ...clearStickyLines(1),
        "log",
        "[[hh:mm:ss]] ⠙ building",
      ]);
    });

    it("clears the correct number of lines when a sticky wraps", () => {
      // columns is 80, so a 120-char sticky wraps to 2 terminal lines
      const longSticky = "x".repeat(120);
      writer.setStickies([longSticky]);
      writer.write("msg");
      // The sticky occupies 2 lines, so clearing it should clear 2 lines
      expect(getOutput()).toEqual([longSticky, ...clearStickyLines(2), "msg", longSticky]);
    });

    it("clears the correct number of lines with multiple wrapping stickies", () => {
      // First sticky wraps to 2 lines, second fits in 1 line = 3 total lines to clear
      const wrappingSticky = "y".repeat(100);
      writer.setStickies([wrappingSticky, "short"]);
      writer.write("msg");
      expect(getOutput()).toEqual([wrappingSticky, "short", ...clearStickyLines(3), "msg", wrappingSticky, "short"]);
    });

    it("preserves empty string stickies", () => {
      // Empty string stickies should be kept (they represent placeholders).
      // Verify by checking that 3 sticky lines are cleared on the next write
      // (2 if the empty string were dropped, 3 if preserved).
      writer.setStickies(["a", "", "b"]);
      writer.write("msg");
      expect(getOutput({ clear: true })).toEqual(["a", "", "b", ...clearStickyLines(3), "msg", "a", "", "b"]);

      // The next write should also clear 3 sticky lines
      writer.write("msg2");
      expect(getOutput()).toEqual([...clearStickyLines(3), "msg2", "a", "", "b"]);
    });
  });

  describe("cancelPendingReprint", () => {
    it("prevents a scheduled reprint from firing", () => {
      writer.setStickies(["sticky"]);
      writer.write("message");
      mockWrite.mockClear();

      writer.cancelPendingReprint();
      jest.advanceTimersByTime(stickyUpdateIntervalMs * 2);
      expect(getOutput()).toEqual([]);
    });
  });

  describe("removeSticky", () => {
    it("removes a specific sticky", () => {
      const sticky = new Sticky("remove me");
      writer.setStickies([sticky, "keep me"]);
      writer.write("msg");
      mockWrite.mockClear();

      writer.removeSticky(sticky);
      jest.advanceTimersByTime(stickyUpdateIntervalMs);
      const output = getOutput();
      expect(output).toContain("keep me");
      expect(output).not.toContain("remove me");
    });
  });

  describe("clear", () => {
    it("clears all lines and cancels pending reprints", () => {
      writer.setStickies(["sticky"]);
      writer.write("message");
      mockWrite.mockClear();

      writer.clear();
      // clear() emits a full screen + scrollback clear
      const clearOutput = getOutput({ clear: true });
      expect(clearOutput).toEqual([fullClear]);

      // No reprints should fire after clear
      jest.advanceTimersByTime(stickyUpdateIntervalMs * 2);
      expect(getOutput()).toEqual([]);
    });

    it("removes saved stickies so subsequent writes do not reprint them", () => {
      writer.setStickies(["sticky"]);
      writer.write("before");
      mockWrite.mockClear();

      writer.clear();
      mockWrite.mockClear();

      // A write after clear should not include the old sticky
      writer.write("after");
      expect(getOutput()).toEqual(["after"]);
    });
  });

  describe("dispose", () => {
    it("cancels pending reprints", async () => {
      writer.setStickies(["sticky"]);
      writer.write("message");
      mockWrite.mockClear();

      await writer.dispose();
      jest.advanceTimersByTime(stickyUpdateIntervalMs * 2);
      expect(getOutput()).toEqual([]);
    });
  });

  describe("no stickies leak after setStickies([])", () => {
    it("does not reprint stickies after clearing them", () => {
      writer.setStickies(["active"]);
      writer.write("log");
      jest.advanceTimersByTime(stickyUpdateIntervalMs);

      // setStickies([]) clears immediately, emitting cursor movements
      mockWrite.mockClear();
      writer.setStickies([]);
      const clearOutput = getOutput({ clear: true });
      // Should only be cursor movement codes (clearing), no sticky text
      expect(clearOutput.every((line) => line.startsWith(esc))).toBe(true);

      // No further output after the clear
      jest.advanceTimersByTime(stickyUpdateIntervalMs * 4);
      expect(getOutput()).toEqual([]);
    });
  });
});
