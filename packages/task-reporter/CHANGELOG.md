# Change Log - @ms-cloudpack/task-reporter

<!-- This log was last generated on Thu, 24 Sep 2026 23:47:57 GMT and should not be manually modified. -->

<!-- Start content -->

## 0.21.7

Thu, 24 Sep 2026 23:47:57 GMT

### Patches

- Release with ESRP (elcraig@microsoft.com)

## 0.21.6

Fri, 17 Jul 2026 01:44:16 GMT

### Patches

- Update typescript used for transpilation to v6, and use `moduleResolution: 'bundler'` to generate CJS (renovate@whitesourcesoftware.com)

## 0.21.0

Wed, 08 Apr 2026 19:26:53 GMT

### Minor changes

- Restore original console methods on `TaskReporter#dispose()`. `TaskReporterTask#complete()` is now a no-op if called multiple times. Remove unused `TaskReporterTask#addMessage()`. (elcraig@microsoft.com)

## 0.20.1

Tue, 31 Mar 2026 22:12:37 GMT

### Patches

- Add enableReset option and if it's not set, don't track console/task outputs. Also fully clear scrollback on reset. (elcraig@microsoft.com)

## 0.20.0

Fri, 27 Mar 2026 21:17:14 GMT

### Minor changes

- Improve TaskReporter performance by reducing sticky update intervals (elcraig@microsoft.com)

## 0.19.0

Wed, 10 Dec 2025 08:28:32 GMT

### Minor changes

- Make `TaskReporter#complete()` synchronous so it can be reliably called during process shutdown, and introduce a separate async `dispose()` method (elcraig@microsoft.com)

## 0.17.4

Tue, 19 Aug 2025 08:32:19 GMT

### Patches

- The TaskReporter.reset() method now accepts an optional clearOutputs flag to also clear previously logged console outputs during a task run. (altinokd@microsoft.com)

## 0.17.3

Tue, 12 Aug 2025 08:34:17 GMT

### Patches

- Dedupe ignore log messages (dake.3601@gmail.com)

## 0.17.2

Wed, 25 Jun 2025 08:33:54 GMT

### Patches

- Lint rule updates (elcraig@microsoft.com)

## 0.17.1

Tue, 24 Jun 2025 00:58:56 GMT

### Patches

- Fix Node.js deprecation warnings being treated as errors (198982749+Copilot@users.noreply.github.com)

## 0.17.0

Fri, 20 Jun 2025 09:23:50 GMT

### Minor changes

- Adding a log file option (dake.3601@gmail.com)

## 0.16.3

Thu, 29 May 2025 08:30:50 GMT

### Patches

- Adding ability to reset task reporter (altinokd@microsoft.com)

## 0.16.2

Sat, 10 May 2025 08:29:42 GMT

### Patches

- Add pluralWords helper (elcraig@microsoft.com)

## 0.16.1

Wed, 30 Apr 2025 08:31:24 GMT

### Patches

- Show task starts in logs (elcraig@microsoft.com)

## 0.16.0

Wed, 12 Mar 2025 21:16:57 GMT

### Minor changes

- Use picocolors instead of custom implementation, and fix some formatting bugs (elcraig@microsoft.com)

## 0.15.1

Sat, 08 Feb 2025 08:31:48 GMT

### Patches

- Fix heap increment formatting (elcraig@microsoft.com)

## 0.15.0

Thu, 30 Jan 2025 08:31:02 GMT

### Minor changes

- Remove TaskReporter.runTask and clarify types (elcraig@microsoft.com)

## 0.14.8

Thu, 12 Dec 2024 08:30:28 GMT

### Patches

- Use explicit function return and module boundary types (elcraig@microsoft.com)

## 0.14.6

Wed, 06 Nov 2024 08:29:04 GMT

### Patches

- Reduce memory usage by only storing necessary parts of task objects (elcraig@microsoft.com)

## 0.14.5

Wed, 18 Sep 2024 08:28:36 GMT

### Patches

- When tasks complete with a null response, don't nullref. (dzearing@microsoft.com)

## 0.14.4

Fri, 02 Aug 2024 08:29:12 GMT

### Patches

- Export setStdoutOverride for testing (elcraig@microsoft.com)

## 0.14.3

Sat, 27 Jul 2024 08:27:48 GMT

### Patches

- Update evaluateImportsForOverride to read the generatedSnapshot for initiallyNullExports, update various tests, update signature of getPackageSettings (stchur@microsoft.com)
- Don't import from index.js internally (elcraig@microsoft.com)

## 0.14.2

Thu, 25 Jul 2024 08:31:36 GMT

### Patches

- Report help message on exit with error (dake.3601@gmail.com)

## 0.14.1

Tue, 14 May 2024 03:49:37 GMT

### Patches

- Fix empty lines when the terminal width is too small (altinokd@microsoft.com)

## 0.14.0

Thu, 02 May 2024 08:27:33 GMT

### Minor changes

- Tasks can now report errors separately from details. (dzearing@microsoft.com)

## 0.13.1

Sat, 13 Apr 2024 08:27:50 GMT

### Patches

- bulletedList: add option for custom bullet character (elcraig@microsoft.com)

## 0.13.0

Fri, 12 Apr 2024 08:26:43 GMT

### Minor changes

- Use a character for every task status and remove default value (elcraig@microsoft.com)

## 0.12.0

Thu, 11 Apr 2024 08:26:34 GMT

### Minor changes

- Remove TaskReporter.log method (use console.log instead for proper log level handling) (elcraig@microsoft.com)

## 0.11.3

Thu, 28 Mar 2024 08:19:53 GMT

### Patches

- Improve bulletedList and plural helpers (elcraig@microsoft.com)

## 0.11.2

Sat, 09 Mar 2024 08:18:22 GMT

### Patches

- Log error stacks in more cases (elcraig@microsoft.com)

## 0.11.1

Thu, 25 Jan 2024 08:17:32 GMT

### Patches

- Make TaskReporter use defaultLoggingConfig during initialization (altinokd@microsoft.com)

## 0.11.0

Sat, 13 Jan 2024 08:15:26 GMT

### Minor changes

- Adding heap usage logging to task reporter. (dzearing@microsoft.com)

## 0.10.2

Fri, 10 Nov 2023 08:21:06 GMT

### Patches

- Add `table` helper (elcraig@microsoft.com)

## 0.10.1

Thu, 09 Nov 2023 23:21:06 GMT

### Patches

- Spelling fixes (dake.3601@gmail.com)

## 0.10.0

Fri, 06 Oct 2023 08:12:25 GMT

### Minor changes

- Remove unused `showStarted` config; clean up completion flow; ensure product info is logged if initial options are set (elcraig@microsoft.com)

## 0.9.0

Sat, 30 Sep 2023 08:11:55 GMT

### Minor changes

- Add option to disable product info header, remove unused showProgress option, and update logging config typings to ensure all options are specified (elcraig@microsoft.com)

## 0.8.2

Wed, 27 Sep 2023 06:38:04 GMT

### Patches

- Adding source condition to exports. (dzearing@microsoft.com)

## 0.8.1

Wed, 13 Sep 2023 23:24:13 GMT

### Patches

- Exposing iconography for task statuses. (dzearing@microsoft.com)

## 0.8.0

Sun, 20 Aug 2023 22:15:23 GMT

### Minor changes

- Exporting formatTime helper. (dzearing@microsoft.com)

## 0.7.2

Wed, 02 Aug 2023 08:14:29 GMT

### Patches

- Slight tweaks to the end reporting to allow the caller to provide their own complete reason, which overrides the default summarization. (dzearing@microsoft.com)

## 0.7.1

Fri, 28 Jul 2023 08:15:03 GMT

### Patches

- Ensure ansi helpers respect isAnsiDisabled (elcraig@microsoft.com)

## 0.7.0

Tue, 25 Jul 2023 22:34:08 GMT

### Minor changes

- Disabled asi colors in tests (stchur@microsoft.com)

## 0.6.0

Tue, 18 Jul 2023 08:14:39 GMT

### Minor changes

- Updating ansi color to be disabled by default if environment is "test". (dzearing@microsoft.com)

## 0.5.3

Wed, 12 Jul 2023 08:12:57 GMT

### Patches

- Transpile to ES2021 (elcraig@microsoft.com)

## 0.5.2

Sat, 01 Jul 2023 08:11:25 GMT

### Patches

- Ensure isAnsiDisabled mirrors TaskReporter plainTextMode (elcraig@microsoft.com)

## 0.5.1

Tue, 27 Jun 2023 08:11:50 GMT

### Patches

- Join message args into a string before filtering it (altinokd@microsoft.com)

## 0.5.0

Sat, 24 Jun 2023 08:12:40 GMT

### Minor changes

- Removing "disableAnsi" api in favor of reading the `--no-color` argument to derive ansi usage. (dzearing@microsoft.com)
- Adding a way to suppress specific messages from logging to console. (dzearing@microsoft.com)

## 0.4.3

Fri, 23 Jun 2023 08:11:35 GMT

### Patches

- Log multiple console args on the same line (like console does) (elcraig@microsoft.com)

## 0.4.2

Thu, 22 Jun 2023 08:12:54 GMT

### Patches

- Add plural string utility (elcraig@microsoft.com)

## 0.4.1

Thu, 01 Jun 2023 08:11:01 GMT

### Patches

- Fix typos and comments (altinokd@microsoft.com)

## 0.4.0

Thu, 25 May 2023 08:10:58 GMT

### Minor changes

- Add help message (altinokd@microsoft.com)

## 0.3.3

Fri, 05 May 2023 08:12:18 GMT

### Patches

- Add missing performance imports (elcraig@microsoft.com)

## 0.3.2

Fri, 31 Mar 2023 23:25:23 GMT

### Patches

- adding support for .cjs generation and codemod to make sure the internal imports are pointing at the right file (kchau@microsoft.com)

## 0.3.1

Fri, 31 Mar 2023 17:06:47 GMT

### Patches

- adds cjs files to the package.json so they get published (kchau@microsoft.com)

## 0.3.0

Thu, 09 Mar 2023 15:02:52 GMT

### Minor changes

- Return result from `runTask`. Adding cjs modules. (dzearing@microsoft.com)

## 0.2.2

Fri, 03 Mar 2023 21:11:24 GMT

### Patches

- Initialize color settings before calling color function. (dzearing@microsoft.com)

## 0.2.1

Tue, 28 Feb 2023 08:09:49 GMT

### Patches

- Don't display undefined for ending "summary". (dzearing@microsoft.com)

## 0.2.0

Wed, 22 Feb 2023 22:58:53 GMT

### Minor changes

- Adding `disableAnsi` helper to prevent ansi codes from emitting, and `plainTextMode` option to TaskReporter, as well as adding a variety of new color functions and resolving some issues with nesting colors. (dzearing@microsoft.com)

### Patches

- Fixing a small bug where if productName is specified later, it isn't rendered. (dzearing@microsoft.com)
- Write out summary if compeleteReason is provided. (altinokd@microsoft.com)

## 0.1.1

Wed, 22 Feb 2023 08:10:16 GMT

### Patches

- Report details for failed tasks by default. (dzearing@microsoft.com)

## 0.1.0

Mon, 20 Feb 2023 08:10:19 GMT

### Minor changes

- Major fixes to the task-reporter logic so that things get cleaned up properrly. (dzearing@microsoft.com)

## 0.0.2

Fri, 17 Feb 2023 01:00:02 GMT

### Patches

- First release. (dzearing@microsoft.com)
