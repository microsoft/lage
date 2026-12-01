/* eslint-disable no-console -- Exercises the reporter's console interception. */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import chalk from "chalk";
import { setStdoutOverride } from "../../taskReporter/write.js";
import { defaultLoggingConfig, noLoggingConfig } from "../../taskReporter/loggingConfigs.js";
import { TaskReporter, type TaskReporterOptions } from "../../taskReporter/TaskReporter.js";
import { ansiEscape as esc, colors, stripAnsi } from "../../taskReporter/ansiHelpers.js";
import { spinCharacters } from "../../taskReporter/Sticky.js";
import { stickyUpdateIntervalMs } from "../../taskReporter/Writer.js";

const debugLoggingConfig: TaskReporterOptions = {
  ...defaultLoggingConfig,
  showCompleted: true,
  showStarted: true,
  showConsoleInfo: true,
  showTaskDetails: true,
  showConsoleDebug: true,
  showTaskExtended: true,
};

async function wait(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

const logLevels = ["debug", "info", "log", "warn", "error"] as const;
/** regexp character class for all the spinner characters */
const spinCharClass = `[${spinCharacters.join("")}]`;

describe("TaskReporter", () => {
  const stdoutWriteOverride = jest.fn();
  let reporter: TaskReporter | undefined;

  async function doAllLogs(extraConfig?: TaskReporterOptions): Promise<void> {
    reporter = new TaskReporter({
      productName: "awesome product",
      version: "1.2.3",
      plainTextMode: false,
      ...extraConfig,
    });
    const fooTask = reporter.addTask("foo");
    const barTask = reporter.addTask("bar", true /*pending*/);
    await wait();
    barTask.start();
    logLevels.forEach((level) => console[level](`test ${level} log`));
    fooTask.complete({
      status: "complete",
      message: "message for foo",
      details: "hello foo",
      extended: "foooooo",
    });
    await wait();
    barTask.complete({
      status: "fail",
      message: "message for bar",
      errors: ["bar detailed failure"],
      details: "bar details",
      extended: "bar had a bad day",
    });
    reporter.complete();
  }

  function getOutput(params: { rawAnsi?: boolean; clear?: boolean } = {}): string {
    const { rawAnsi, clear } = params;
    const lines = stdoutWriteOverride.mock.calls.flat();
    clear && stdoutWriteOverride.mockClear();

    return (
      lines
        // remove ansi codes
        .map((str) => (rawAnsi ? String(str) : stripAnsi(String(str))).trim())
        // remove lines that are empty due to ansi codes
        .filter((line) => !!line)
        .filter((str) => !!str)
        .join("\n")
        // replace timestamps and durations
        .replace(/\[\d\d?:\d\d:\d\d\]/g, "[00:00:00]")
        // replace durations
        .replace(/\(\d+ms\)/g, "(##ms)")
    );
  }

  beforeAll(() => {
    setStdoutOverride({ write: stdoutWriteOverride, columns: 120 });
  });

  beforeEach(() => {
    jest.replaceProperty(chalk, "level", 1);
    jest.replaceProperty(colors, "level", 1);
  });

  afterEach(() => {
    stdoutWriteOverride.mockClear();
    reporter?.dispose();
    reporter = undefined;
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  afterAll(() => {
    setStdoutOverride(undefined);
  });

  describe("options", () => {
    it("overwrites old options on setOptions", () => {
      reporter = new TaskReporter({ showConsoleError: true });
      console.error("initial error");
      expect(getOutput({ clear: true })).toContain("initial error");

      reporter.setOptions({ showConsoleWarn: true });
      console.error("hidden error");
      console.warn("new warning");
      expect(getOutput()).toMatch(/^.*warn +new warning$/);
    });

    it.each([
      { description: "disabled colors", level: 0 as const },
      { description: "enabled colors", level: 1 as const },
    ])("overrides and restores $description without changing shared Chalk", ({ level }) => {
      jest.replaceProperty(chalk, "level", level);

      reporter = new TaskReporter({ plainTextMode: true, showStarted: true });
      expect(colors.level).toBe(0);
      expect(chalk.level).toBe(level);
      reporter.addTask("plain task");
      const plainOutput = getOutput({ rawAnsi: true, clear: true });
      expect(plainOutput).toContain("plain task");
      expect(plainOutput).toBe(stripAnsi(plainOutput));

      reporter.setOptions({ plainTextMode: false, showStarted: true });
      expect(colors.level).toBe(level);
      expect(chalk.level).toBe(level);
      reporter.addTask("normal task");
      const normalOutput = getOutput({ rawAnsi: true });
      expect(normalOutput).toContain("normal task");
      expect(normalOutput.includes(esc)).toBe(level > 0);
    });
  });

  describe("product info", () => {
    it("logs nothing on creation if no productName is set", () => {
      reporter = new TaskReporter(debugLoggingConfig);
      expect(stdoutWriteOverride).not.toHaveBeenCalled();
      reporter.complete();
      reporter.dispose();
      stdoutWriteOverride.mockClear();

      // other product info is ignored if the name isn't set
      reporter = new TaskReporter({
        ...debugLoggingConfig,
        version: "1.2.3",
      });
      expect(stdoutWriteOverride).not.toHaveBeenCalled();
    });

    it("logs product info on creation if productName is set", () => {
      reporter = new TaskReporter({ ...debugLoggingConfig, productName: "awesome product" });
      expect(getOutput({ clear: true })).toEqual("awesome product");
      reporter.complete();
      reporter.dispose();

      reporter = new TaskReporter({
        ...debugLoggingConfig,
        productName: "awesome product",
        version: "1.2.3",
      });
      expect(getOutput()).toEqual("awesome product (v1.2.3)");
    });

    it("logs product info on productName change", () => {
      reporter = new TaskReporter(debugLoggingConfig);
      reporter.setOptions({ ...debugLoggingConfig, productName: "awesome product" });
      expect(getOutput({ clear: true })).toEqual("awesome product");

      reporter.setOptions({ ...debugLoggingConfig, productName: "new awesomeness" });
      expect(getOutput()).toEqual("new awesomeness");
    });
  });

  describe("logging options", () => {
    it("logs nothing by default", async () => {
      await doAllLogs();
      expect(stdoutWriteOverride).not.toHaveBeenCalled();
    });

    it("logs nothing with noLoggingConfig", async () => {
      await doAllLogs(noLoggingConfig);
      expect(stdoutWriteOverride).not.toHaveBeenCalled();
    });

    // this also checks the timing of logging
    it("logs all info when enabled", () => {
      jest.useFakeTimers();

      reporter = new TaskReporter({ ...debugLoggingConfig, plainTextMode: false });

      const fooTask = reporter.addTask("foo");
      jest.advanceTimersByTime(stickyUpdateIntervalMs);
      let output = getOutput({ clear: true });
      expect(output).toMatch(/^.*started +foo/);
      expect(output).toContain("Running: 1");
      expect(output).toMatch(/foo$/);

      const barTask = reporter.addTask("bar", true /*pending*/);
      jest.advanceTimersByTime(stickyUpdateIntervalMs);
      output = getOutput({ clear: true });
      expect(output).toMatch(/^.*Running: 1 | Pending: 1/);
      expect(output).toMatch(/foo$/);

      logLevels.forEach((level) => console[level](`test ${level} log`));
      output = getOutput({ clear: true });
      logLevels.forEach((level) => expect(output).toMatch(new RegExp(`test ${level} log`)));

      barTask.start();
      jest.advanceTimersByTime(stickyUpdateIntervalMs);
      output = getOutput({ clear: true });
      expect(output).toMatch(/^.*started +bar/);
      expect(output).toContain("Running: 2");
      expect(output).toMatch(new RegExp(`${spinCharClass} foo`));
      expect(output).toMatch(new RegExp(`${spinCharClass} bar`));

      barTask.complete({
        status: "fail",
        message: "message for bar",
        details: "bar detailed failure",
        extended: "bar had a bad day",
      });
      jest.advanceTimersByTime(stickyUpdateIntervalMs);
      output = getOutput({ clear: true });

      expect(output).toMatch(/^.*failed.*bar - message for bar/);
      expect(output).toContain("bar detailed failure");
      expect(output).toMatch(/Extended details:\nbar had a bad day/);
      expect(output).toMatch(/Running: 1 | Completed: 1/);
      expect(output).toMatch(/foo$/);

      fooTask.complete({
        status: "complete",
        message: "message for foo",
        details: "hello foo",
        extended: "foooooo",
      });
      jest.advanceTimersByTime(stickyUpdateIntervalMs);
      output = getOutput({ clear: true });
      expect(output).toMatch(/^.*completed foo - message for foo/);
      expect(output).toContain("hello foo");
      expect(output).toMatch(/Extended details:\nfoooooo/);
      expect(output).toMatch(/Completed: 2/);

      reporter.complete();
      output = getOutput({ clear: true });
      expect(output).toEqual("Summary:\n\n1 task(s) completed, 1 failed");
    });

    it("does not log progress or ANSI codes in plainTextMode", async () => {
      await doAllLogs({ ...debugLoggingConfig, plainTextMode: true });

      const output = getOutput();
      // no ansi codes in output
      expect(output).toEqual(getOutput({ rawAnsi: true }));
      // no progress
      expect(output).not.toContain("Waiting:");
      expect(output).not.toContain("Completed:");

      // Do a whole snapshot of the plain-text log output since it's more concise.
      // Note that instead of progress spinners, it shows the task starts.
      expect(output).toMatchInlineSnapshot(`
        "awesome product (v1.2.3)
        [00:00:00] - started   foo
        [00:00:00] - started   bar
        [00:00:00] - debug     test debug log
        [00:00:00] - info      test info log
        [00:00:00] - log       test log log
        [00:00:00] ! warn      test warn log
        [00:00:00] ✗ error     test error log
        [00:00:00] ✓ completed foo - message for foo (##ms)
        hello foo
        Extended details:
        foooooo
        [00:00:00] ✗ failed    bar - message for bar (##ms)
        bar details
        Extended details:
        bar had a bad day
          ✗ bar detailed failure
        Summary:

        1 task(s) completed, 1 failed"
      `);
    });

    it("respects defaultLoggingConfig", async () => {
      await doAllLogs({ ...defaultLoggingConfig, plainTextMode: false });

      const output = getOutput();
      expect(output).not.toMatch(/completed.*foo - message for foo/);
      expect(output).not.toContain("foooooo");
      expect(output).not.toContain("bar had a bad day");
      expect(output).not.toContain("test debug log");
      expect(output).not.toContain("test info log");
      // bar's completion message and details are shown because it failed
      expect(output).toMatch(/failed.*bar - message for bar/);
      expect(output).toContain("bar detailed failure");
      expect(output).toContain("awesome product (v1.2.3)");
      expect(output).toContain("1 task(s) completed, 1 failed");
      expect(output).toContain("Summary:");
      expect(output).toContain("test log log");
      expect(output).toContain("test warn log");
      expect(output).toContain("test error log");
    });
  });

  describe("heap usage", () => {
    it.each([
      { description: "unspecified", showHeapUsage: undefined },
      { description: "disabled", showHeapUsage: false },
    ])("does not sample heap usage when $description", ({ showHeapUsage }) => {
      const memoryUsage = jest.spyOn(process, "memoryUsage");
      reporter = new TaskReporter({ ...defaultLoggingConfig, showHeapUsage });

      reporter.addTask("foo").complete();
      reporter.complete();

      expect(memoryUsage).not.toHaveBeenCalled();
      expect(getOutput()).not.toContain("Heap:");
      expect(getOutput()).not.toContain("Max heap size:");
      expect(getOutput()).not.toContain("Top heap increments");
    });

    it("shows current heap usage in live progress when enabled", () => {
      jest.spyOn(process, "memoryUsage").mockReturnValue({ rss: 0, heapTotal: 0, heapUsed: 1024, external: 0, arrayBuffers: 0 });
      reporter = new TaskReporter({ showPending: true, showHeapUsage: true, plainTextMode: false });

      reporter.addTask("foo");

      expect(getOutput()).toContain("Heap: 1.000 KB");
    });

    it("summarizes maximum heap size and task increments in descending order when enabled", () => {
      let heapUsed = 1024;
      jest.spyOn(process, "memoryUsage").mockImplementation(() => ({ rss: 0, heapTotal: 0, heapUsed, external: 0, arrayBuffers: 0 }));
      reporter = new TaskReporter({ showSummary: true, showHeapUsage: true, plainTextMode: true });

      const smallTask = reporter.addTask("small");
      heapUsed = 2048;
      smallTask.complete();

      const largeTask = reporter.addTask("large");
      heapUsed = 6144;
      largeTask.complete();
      reporter.complete();

      const output = getOutput();
      expect(output).toContain("Max heap size: 6.000 KB");
      expect(output).toContain("Top heap increments");
      expect(output).toMatch(/large \(4\.000 KB\)\n.*small \(1\.000 KB\)/);
    });
  });

  describe("console logging", () => {
    it("handles console logs per latest options", () => {
      reporter = new TaskReporter({ showConsoleWarn: true });
      console.warn("test warn log 1");
      reporter.setOptions({ showConsoleWarn: false });
      console.warn("test warn log 2");
      expect(getOutput().split("\n")).toEqual([expect.stringContaining("test warn log 1")]);
    });

    it("treats Node.js deprecation warnings as warnings, not errors", () => {
      new TaskReporter({ ...defaultLoggingConfig, showConsoleError: true, showConsoleWarn: true, plainTextMode: true });

      // Simulate a Node.js deprecation warning that came through console.error
      console.error("(node:12345) [DEP0180] DeprecationWarning: fs.Stats constructor is deprecated.");

      // Simulate a regular error message
      console.error("This is a regular error message");

      const output = getOutput();

      // The deprecation warning should be shown as a warning, not an error
      expect(output).toContain("! warn      (node:12345) [DEP0180] DeprecationWarning: fs.Stats constructor is deprecated.");
      expect(output).not.toContain("✗ error     (node:12345) [DEP0180] DeprecationWarning");

      // Regular error messages should still be shown as errors
      expect(output).toContain("✗ error     This is a regular error message");
    });
  });

  describe("task output", () => {
    it("respects task forceShow", () => {
      reporter = new TaskReporter(noLoggingConfig);
      reporter.addTask("foo").complete({
        status: "complete",
        forceShow: true,
        message: "all done",
        details: "foo details",
        extended: "foo extended",
      });
      reporter.addTask("bar").complete({ status: "complete", message: "also done" });

      const output = getOutput();
      expect(output).toMatch(/^.*completed foo - all done.*$/);
      expect(output).not.toContain("foo details");
      expect(output).not.toContain("foo extended");
      expect(output).not.toContain("completed bar");
    });

    it("respects showErrors", () => {
      reporter = new TaskReporter({ showErrors: true });
      reporter.addTask("foo").complete({ status: "complete" });
      reporter.addTask("bar").complete({
        status: "fail",
        message: "bar failure",
        errors: ["error1", "error2"],
        details: "bar details",
        extended: "bar extended",
      });

      const output = getOutput();
      expect(output).toMatch(/^.*failed +bar - bar failure/);
      expect(output).not.toMatch(/bar details$/);
      expect(output).toContain("error1");
      expect(output).toContain("error2");
      expect(output).not.toContain("foo extended");
      expect(output).not.toContain("foo");
    });
  });

  describe("complete", () => {
    it("throws if methods are called after complete", () => {
      reporter = new TaskReporter();
      const foo = reporter.addTask("foo");
      reporter.complete();

      const error = "TaskReporter has already completed";
      expect(() => reporter?.setOptions({})).toThrow(error);
      expect(() => reporter?.addTask("bar")).toThrow(error);
      expect(() => reporter?.complete()).toThrow(error);

      // It seemed like maybe allowing this one to be called after complete makes sense,
      // since log messages are written immediately and don't impact state
      console.log("something");
      expect(getOutput()).toContain("something");

      // Also might be disruptive to throw on task completion after reporter completion
      foo.complete({ status: "complete" });
    });

    it("skips pending tasks on complete", () => {
      reporter = new TaskReporter(debugLoggingConfig);
      const foo = reporter.addTask("foo", true /*pending*/);
      reporter.complete();

      expect(foo.status).toEqual("skip");
      const output = getOutput();
      expect(output).toMatch(/skipped +foo/);
      expect(output).toContain("Summary:\n\n1 skipped");
    });

    it("aborts running tasks on complete", () => {
      reporter = new TaskReporter(debugLoggingConfig);
      const foo = reporter.addTask("foo");
      reporter.complete();

      expect(foo.status).toEqual("abort");
      const output = getOutput();
      expect(output).toMatch(/aborted +foo/);
      expect(output).toContain("Summary:\n\n1 aborted");
    });

    it("summarizes task results", () => {
      reporter = new TaskReporter(debugLoggingConfig);
      reporter.addTask("foo").complete({ status: "complete" });
      reporter.addTask("baz").complete({ status: "fail" });
      reporter.addTask("qux", true /*pending*/);
      reporter.addTask("quux");
      reporter.complete();

      expect(getOutput()).toContain("Summary:\n\n1 task(s) completed, 1 failed, 1 aborted, 1 skipped");
    });

    it("does not leak stickies into summary or after complete", () => {
      jest.useFakeTimers();

      reporter = new TaskReporter({ ...debugLoggingConfig, plainTextMode: false });

      // Start several tasks and let stickies render
      const tasks = Array.from({ length: 5 }, (_, i) => reporter!.addTask(`task-${i}`));
      jest.advanceTimersByTime(stickyUpdateIntervalMs);

      // Complete tasks rapidly (without advancing timers between completions)
      for (const task of tasks) {
        task.complete({ status: "complete" });
      }

      // Clear output so far, then complete the reporter and capture just the summary output
      stdoutWriteOverride.mockClear();
      reporter.complete();

      const summaryOutput = getOutput();
      expect(summaryOutput).toContain("5 task(s) completed");
      expect(summaryOutput).not.toContain("Running:");
      expect(summaryOutput).not.toContain("Idle");
      expect(summaryOutput).not.toMatch(new RegExp(spinCharClass));

      // Advance timers well past the throttle interval — nothing should be written after complete
      stdoutWriteOverride.mockClear();
      jest.advanceTimersByTime(stickyUpdateIntervalMs * 4);
      expect(getOutput()).toBe("");
    });
  });
});
