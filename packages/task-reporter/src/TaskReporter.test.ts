import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from "@jest/globals";
import { setStdoutOverride } from "./write.js";
import { debugLoggingConfig, defaultLoggingConfig, noLoggingConfig, verboseLoggingConfig } from "./loggingConfigs.js";
import { TaskReporter, type TaskReporterOptions } from "./TaskReporter.js";
import { ansiEscape, setAnsiDisabled, stripAnsi } from "./ansiHelpers.js";
import { spinCharacters } from "./Sticky.ts";
import { stickyUpdateIntervalMs } from "./Writer.ts";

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
      helpMessage: "much helpful",
      description: "test description",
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
    // mimic the default state in non-test mode
    setAnsiDisabled(false);
  });

  afterEach(async () => {
    stdoutWriteOverride.mockClear();
    await reporter?.dispose();
    reporter = undefined;
    jest.useRealTimers();
  });

  afterAll(() => {
    setStdoutOverride(undefined);
    setAnsiDisabled(true);
  });

  describe("options", () => {
    it("overwrites old options on setOptions", () => {
      reporter = new TaskReporter({ showConsoleError: true });
      expect(reporter.getOptions()).toEqual({ showConsoleError: true });

      reporter.setOptions({ showConsoleWarn: true });
      expect(reporter.getOptions()).toEqual({ showConsoleWarn: true });
    });
  });

  describe("product info", () => {
    it("logs nothing on creation if no productName is set", async () => {
      reporter = new TaskReporter(debugLoggingConfig);
      expect(stdoutWriteOverride).not.toHaveBeenCalled();
      reporter.complete();
      await reporter.dispose();
      stdoutWriteOverride.mockClear();

      // other product info is ignored if the name isn't set
      reporter = new TaskReporter({
        ...debugLoggingConfig,
        helpMessage: "much helpful",
        version: "1.2.3",
        description: "test description",
      });
      expect(stdoutWriteOverride).not.toHaveBeenCalled();
    });

    it("logs product info on creation if productName is set", async () => {
      reporter = new TaskReporter({ ...debugLoggingConfig, productName: "awesome product" });
      expect(getOutput({ clear: true })).toEqual("awesome product");
      reporter.complete();
      await reporter.dispose();

      reporter = new TaskReporter({
        ...debugLoggingConfig,
        productName: "awesome product",
        helpMessage: "much helpful",
        version: "1.2.3",
        description: "test description",
      });
      expect(getOutput()).toEqual("awesome product (v1.2.3) test description");
    });

    it("logs product info on productName change", () => {
      reporter = new TaskReporter(debugLoggingConfig);
      reporter.setOptions({ ...debugLoggingConfig, productName: "awesome product" });
      expect(getOutput({ clear: true })).toEqual("awesome product");

      reporter.setOptions({ ...debugLoggingConfig, productName: "new awesomeness", helpMessage: "much helpful" });
      expect(getOutput()).toEqual("new awesomeness");
    });
  });

  describe("logging configs", () => {
    it("logs nothing by default", async () => {
      await doAllLogs();
      expect(stdoutWriteOverride).not.toHaveBeenCalled();
    });

    it("logs nothing with noLoggingConfig", async () => {
      await doAllLogs(noLoggingConfig);
      expect(stdoutWriteOverride).not.toHaveBeenCalled();
    });

    // this also checks the timing of logging
    it("logs all info with debugLoggingConfig", () => {
      jest.useFakeTimers();

      reporter = new TaskReporter({ ...debugLoggingConfig, plainTextMode: false, showHeapUsage: false });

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

    it("does not log progress in plainTextMode", async () => {
      await doAllLogs({ ...debugLoggingConfig, plainTextMode: true, showHeapUsage: false });

      const output = getOutput();
      // no ansi codes in output
      expect(output).toEqual(getOutput({ rawAnsi: true }));
      // no progress
      expect(output).not.toContain("Waiting:");
      expect(output).not.toContain("Completed:");

      // Do a whole snapshot of the plain-text log output since it's more concise.
      // Note that instead of progress spinners, it shows the task starts.
      expect(output).toMatchInlineSnapshot(`
        "awesome product (v1.2.3) test description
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

    it("respects verboseLoggingConfig", async () => {
      await doAllLogs({ ...verboseLoggingConfig, plainTextMode: false });

      const output = getOutput();
      expect(output).not.toContain("bar had a bad day");
      expect(output).not.toContain("foooooo");
      expect(output).not.toContain("test debug log");
      expect(output).toContain("awesome product (v1.2.3) test description");
      expect(output).toMatch(/completed.*foo - message for foo/);
      expect(output).toContain("hello foo");
      expect(output).toMatch(/failed.*bar - message for bar/);
      expect(output).toContain("bar detailed failure");
      expect(output).toContain("1 task(s) completed, 1 failed");
      expect(output).toContain("Summary:");
      expect(output).toContain("test info log");
      expect(output).toContain("test log log");
      expect(output).toContain("test warn log");
      expect(output).toContain("test error log");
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
      expect(output).toContain("awesome product (v1.2.3) test description");
      expect(output).toContain("1 task(s) completed, 1 failed");
      expect(output).toContain("Summary:");
      expect(output).toContain("test log log");
      expect(output).toContain("test warn log");
      expect(output).toContain("test error log");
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

    it("respects ignored messages", () => {
      reporter = new TaskReporter(debugLoggingConfig);
      reporter.ignoreLogMessage("annoying");
      console.log("some message");
      console.log("annoying message");
      console.log("annoying message");
      console.log("annoying message");

      const output = getOutput();
      expect(output).toMatch(/^.*log +some message$/);
      expect(output).not.toContain("annoying message");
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

    it("overwrites default summary with custom summary", () => {
      reporter = new TaskReporter(debugLoggingConfig);
      reporter.addTask("foo").complete({ status: "complete" });
      reporter.addTask("bar").complete({ status: "complete" });
      reporter.complete({ summary: "custom reason" });

      const output = getOutput();
      expect(output).toContain("completed foo");
      expect(output).toContain("completed bar");
      expect(output).toContain("custom reason");
      expect(output).not.toContain("Summary");
      expect(output).not.toMatch(/2 task.* completed/);
    });

    it("does not log summary if custom summary is an empty string", () => {
      reporter = new TaskReporter(defaultLoggingConfig);
      reporter.addTask("foo").complete({ status: "complete", message: "done" });
      reporter.complete({ summary: "" });
      expect(getOutput()).not.toContain("Summary");
    });

    it("logs help message on completion if requested", () => {
      reporter = new TaskReporter({
        ...defaultLoggingConfig,
        helpMessage: "much helpful",
      });
      reporter.addTask("foo").complete({ status: "fail" });
      reporter.complete({ summary: "custom reason", showHelp: true });

      const output = getOutput();
      expect(output).toContain("much helpful");
    });

    it("does not leak stickies into summary or after complete", () => {
      jest.useFakeTimers();

      reporter = new TaskReporter({ ...debugLoggingConfig, plainTextMode: false, showHeapUsage: false });

      // Start several tasks and let stickies render
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      const tasks = Array.from({ length: 5 }, (_, i) => reporter!.addTask(`task-${i}`));
      jest.advanceTimersByTime(stickyUpdateIntervalMs);

      // Complete tasks rapidly (without advancing timers between completions)
      for (const task of tasks) {
        task.complete({ status: "complete" });
      }

      // Clear output so far, then complete the reporter and capture just the summary output
      stdoutWriteOverride.mockClear();
      reporter.complete({ summary: "All done" });

      const summaryOutput = getOutput();
      expect(summaryOutput).toContain("All done");
      expect(summaryOutput).not.toContain("Running:");
      expect(summaryOutput).not.toContain("Idle");
      expect(summaryOutput).not.toMatch(new RegExp(spinCharClass));

      // Advance timers well past the throttle interval — nothing should be written after complete
      stdoutWriteOverride.mockClear();
      jest.advanceTimersByTime(stickyUpdateIntervalMs * 4);
      expect(getOutput()).toBe("");
    });
  });

  describe("reset", () => {
    beforeEach(() => {
      setAnsiDisabled(false);
    });

    it("is a no-op without enableReset", () => {
      reporter = new TaskReporter({ ...debugLoggingConfig, plainTextMode: false });
      reporter.addTask("foo").complete({ status: "complete", forceShow: true, message: "done" });
      stdoutWriteOverride.mockClear();

      reporter.reset();
      // Use rawAnsi to verify it was actually a no-op
      expect(getOutput({ rawAnsi: true })).toBe("");
    });

    it("is a no-op in plainTextMode", () => {
      reporter = new TaskReporter({ ...debugLoggingConfig, plainTextMode: true, enableReset: true });
      reporter.addTask("foo").complete({ status: "complete", forceShow: true, message: "done" });
      stdoutWriteOverride.mockClear();

      reporter.reset();
      // Use rawAnsi to verify it was actually a no-op
      expect(getOutput({ rawAnsi: true })).toBe("");
    });

    it("reprints product info and tracked outputs", () => {
      reporter = new TaskReporter({
        ...debugLoggingConfig,
        plainTextMode: false,
        enableReset: true,
        productName: "awesome product",
        version: "1.2.3",
      });
      reporter.addTask("foo").complete({ status: "complete", forceShow: true, message: "done" });
      console.warn("important warning");
      stdoutWriteOverride.mockClear();

      reporter.reset();

      const output = getOutput({ rawAnsi: true });
      // verify it includes the screen clear sequence (Writer verifies more completely)
      expect(output).toContain(`${ansiEscape}2J`);

      const plainOutput = stripAnsi(output);
      expect(plainOutput).toContain("awesome product");
      expect(plainOutput).toMatch(/completed.*foo.*done/);
      expect(plainOutput).toContain("important warning");
    });

    it("clears tracked outputs when clearOutputs is true", () => {
      reporter = new TaskReporter({
        ...debugLoggingConfig,
        plainTextMode: false,
        enableReset: true,
        productName: "awesome product",
      });
      reporter.addTask("foo").complete({ status: "complete", forceShow: true, message: "done" });
      console.warn("important warning");
      stdoutWriteOverride.mockClear();

      reporter.reset(true);

      const output = getOutput({ rawAnsi: true });
      expect(output).toContain(`${ansiEscape}2J`);

      const plainOutput = stripAnsi(output);
      expect(plainOutput).toContain("awesome product");
      expect(plainOutput).not.toContain("foo");
      expect(plainOutput).not.toContain("important warning");
    });
  });
});
