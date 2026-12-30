# Change Log - @lage-run/runners

<!-- This log was last generated on Wed, 30 Dec 2026 05:19:29 GMT and should not be manually modified. -->

<!-- Start content -->

## 1.4.18

Wed, 30 Dec 2026 05:19:29 GMT

### Patches

- When running package scripts with yarn or pnpm, don't add an extra `--` before the script arguments (yarn still gets it if the arguments contain another `--`) (97141225+MAmmaadTehseen@users.noreply.github.com)
- Bump @lage-run/target-graph to v0.15.15

## 1.4.17

Thu, 17 Dec 2026 20:09:40 GMT

### Patches

- Bump @lage-run/target-graph to v0.15.14

## 1.4.16

Fri, 06 Nov 2026 19:13:27 GMT

### Patches

- Bump @lage-run/target-graph to v0.15.13

## 1.4.15

Tue, 11 Aug 2026 09:42:15 GMT

### Patches

- Bump @lage-run/target-graph to v0.15.12

## 1.4.14

Fri, 07 Aug 2026 09:19:09 GMT

### Patches

- Transpile with typescript 6 (elcraig@microsoft.com)
- Bump @lage-run/target-graph to v0.15.11

## 1.4.13

Thu, 09 Jul 2026 22:12:55 GMT

### Patches

- Bump @lage-run/target-graph to v0.15.10

## 1.4.12

Thu, 25 Jun 2026 20:21:25 GMT

### Patches

- Bump @lage-run/target-graph to v0.15.9

## 1.4.11

Thu, 25 Jun 2026 02:50:11 GMT

### Patches

- Bump @lage-run/target-graph to v0.15.8

## 1.4.10

Fri, 12 Jun 2026 20:31:24 GMT

### Patches

- Bump @lage-run/target-graph to v0.15.7

## 1.4.4

Wed, 08 Apr 2026 03:39:42 GMT

### Patches

- Fix output to be importable from ESM in Node (elcraig@microsoft.com)

## 1.4.1

Thu, 26 Mar 2026 19:53:28 GMT

### Patches

- Address promise lint issues (elcraig@microsoft.com)

## 1.4.0

Thu, 19 Mar 2026 23:52:35 GMT

### Minor changes

- Use constants for built-in target types (elcraig@microsoft.com)

### Patches

- Add types for NpmScriptTargetOptions.nodeOptions (elcraig@microsoft.com)
- Add proper taskArgs types, and respect target.options.taskArgs in worker runner (elcraig@microsoft.com)

## 1.3.0

Fri, 27 Feb 2026 01:11:20 GMT

### Minor changes

- Document and export all target runner options (elcraig@microsoft.com)

## 1.2.7

Tue, 10 Feb 2026 22:12:02 GMT

### Patches

- Add/enforce explicit visibility modifiers (elcraig@microsoft.com)
- Update docs (elcraig@microsoft.com)
- Ensure only the needed files are published (elcraig@microsoft.com)

## 1.2.6

Sat, 24 Jan 2026 09:01:35 GMT

### Patches

- Add explicit module boundary types and update typescript version (elcraig@microsoft.com)

## 1.2.1

Wed, 15 Jan 2025 16:56:22 GMT

### Patches

- Bump @lage-run/target-graph to v0.11.1

## 1.2.0

Mon, 02 Dec 2024 17:23:22 GMT

### Minor changes

- adds the ability to create stagedTargets (kchau@microsoft.com)
- Bump @lage-run/target-graph to v0.11.0

## 1.1.2

Wed, 20 Nov 2024 08:12:37 GMT

### Patches

- Bump @lage-run/target-graph to v0.10.1

## 1.1.1

Wed, 20 Nov 2024 02:43:43 GMT

### Patches

- adding exit code support for executeInProcess (kchau@microsoft.com)

## 1.1.0

Fri, 08 Nov 2024 19:45:09 GMT

### Minor changes

- add "shouldRun()" config to the target config (kchau@microsoft.com)
- Bump @lage-run/target-graph to v0.10.0

## 1.0.7

Fri, 01 Nov 2024 08:07:38 GMT

### Patches

- added a fix so that the "shell" command is only applied on windows (kchau@microsoft.com)

## 1.0.6

Tue, 22 Oct 2024 15:19:29 GMT

### Patches

- Bump @lage-run/target-graph to v0.9.3

## 1.0.5

Mon, 21 Oct 2024 22:18:54 GMT

### Patches

- Bump @lage-run/target-graph to v0.9.2

## 1.0.4

Thu, 17 Oct 2024 20:33:04 GMT

### Patches

- Bump @lage-run/target-graph to v0.9.1

## 1.0.3

Wed, 02 Oct 2024 20:26:19 GMT

### Patches

- Bump @lage-run/target-graph to v0.9.0

## 1.0.2

Fri, 13 Sep 2024 18:05:04 GMT

### Patches

- Bump @lage-run/target-graph to v0.8.10

## 1.0.1

Wed, 28 Aug 2024 21:12:45 GMT

### Patches

- moving runners to its own package, fixing up imports (kchau@microsoft.com)
