# Change Log - @lage-run/config

<!-- This log was last generated on Wed, 30 Dec 2026 05:19:29 GMT and should not be manually modified. -->

<!-- Start content -->

## 0.9.20

Wed, 30 Dec 2026 05:19:29 GMT

### Patches

- Bump @lage-run/runners to v1.4.18
- Bump @lage-run/target-graph to v0.15.15
- Bump workspace-tools to v0.42.5

## 0.9.19

Thu, 17 Dec 2026 20:09:40 GMT

### Patches

- Bump @lage-run/runners to v1.4.17
- Bump @lage-run/target-graph to v0.15.14
- Bump workspace-tools to v0.42.4

## 0.9.18

Fri, 06 Nov 2026 19:13:27 GMT

### Patches

- Bump @lage-run/runners to v1.4.16
- Bump @lage-run/target-graph to v0.15.13
- Bump workspace-tools to v0.42.3

## 0.9.17

Tue, 11 Aug 2026 09:42:15 GMT

### Patches

- Bump @lage-run/runners to v1.4.15
- Bump @lage-run/target-graph to v0.15.12
- Bump workspace-tools to v0.42.2

## 0.9.16

Fri, 07 Aug 2026 09:19:09 GMT

### Patches

- Transpile with typescript 6 (elcraig@microsoft.com)
- Bump @lage-run/logger to v1.5.1
- Bump @lage-run/runners to v1.4.14
- Bump @lage-run/target-graph to v0.15.11
- Bump backfill-config to v6.7.5
- Bump workspace-tools to v0.42.1

## 0.9.15

Thu, 09 Jul 2026 22:12:55 GMT

### Patches

- Bump @lage-run/runners to v1.4.13
- Bump @lage-run/target-graph to v0.15.10
- Bump workspace-tools to v0.42.0

## 0.9.14

Thu, 25 Jun 2026 20:21:25 GMT

### Patches

- Bump @lage-run/runners to v1.4.12
- Bump @lage-run/target-graph to v0.15.9
- Bump workspace-tools to v0.41.10

## 0.9.13

Thu, 25 Jun 2026 04:59:29 GMT

### Patches

- Update dependency cosmiconfig to v9.0.2 (renovate@whitesourcesoftware.com)

## 0.9.12

Thu, 25 Jun 2026 02:50:11 GMT

### Patches

- Bump @lage-run/runners to v1.4.11
- Bump @lage-run/target-graph to v0.15.8
- Bump workspace-tools to v0.41.9

## 0.9.11

Fri, 12 Jun 2026 20:31:24 GMT

### Patches

- Bump @lage-run/runners to v1.4.10
- Bump @lage-run/target-graph to v0.15.7
- Bump workspace-tools to v0.41.8

## 0.9.6

Fri, 10 Apr 2026 04:04:59 GMT

### Patches

- Add `reporter` option to config file (elcraig@microsoft.com)

## 0.9.5

Wed, 08 Apr 2026 03:39:42 GMT

### Patches

- Fix output to be importable from ESM in Node (elcraig@microsoft.com)

## 0.9.2

Thu, 26 Mar 2026 19:53:28 GMT

### Patches

- Use version of workspace-tools published from lage repo (elcraig@microsoft.com)
- Address promise lint issues (elcraig@microsoft.com)

## 0.9.1

Thu, 19 Mar 2026 23:52:35 GMT

### Patches

- Share isRunningFromCI logic (elcraig@microsoft.com)
- Move backfill to lage repo (elcraig@microsoft.com)
- Move Priority type to target-graph package (elcraig@microsoft.com)

## 0.9.0

Tue, 17 Mar 2026 22:10:03 GMT

### Minor changes

- Fix bug where we have unnecessary dependency edges added to the graph when a package does not have the relevant target in scripts (1581488+christiango@users.noreply.github.com)

### Patches

- Update dependency cosmiconfig to v9.0.1 (renovate@whitesourcesoftware.com)

## 0.8.0

Fri, 27 Feb 2026 01:11:20 GMT

### Minor changes

- chore: update cosmicconfig (sanajmi@microsoft.com)

## 0.7.3

Tue, 10 Feb 2026 22:12:02 GMT

### Patches

- Update docs (elcraig@microsoft.com)
- Update dependency workspace-tools to v0.41.0 (renovate@whitesourcesoftware.com)
- Ensure only the needed files are published (elcraig@microsoft.com)
- Add ConfigFileOptions type (elcraig@microsoft.com)

## 0.7.2

Sat, 24 Jan 2026 09:01:35 GMT

### Patches

- Add explicit module boundary types and update typescript version (elcraig@microsoft.com)
- Update dependency workspace-tools to v0.40.4 and fix deprecated API usage (email not defined)

## 0.7.1

Thu, 15 Jan 2026 23:24:00 GMT

### Patches

- Update dependency workspace-tools to v0.40.0 (renovate@whitesourcesoftware.com)

## 0.7.0

Tue, 21 Oct 2025 23:42:35 GMT

### Minor changes

- Add custom reporter capability to Lage (nemanjatesic@microsoft.com)

## 0.6.0

Thu, 25 Sep 2025 18:00:51 GMT

**Potential breaking change**: For the `"azure-blob"` cache storage provider (`CacheOptions.cacheStorageConfig.provider` or `BACKFILL_CACHE_PROVIDER`), usage of [`DefaultAzureCredential`](https://learn.microsoft.com/en-us/azure/developer/javascript/sdk/authentication/credential-chains#use-defaultazurecredential-for-flexibility) has been removed.

If your `connectionString` in `cacheOptions.cacheStorageConfig.options` or `BACKFILL_CACHE_PROVIDER_OPTIONS` supplies a token or your credentials are provided as [environment variables](https://learn.microsoft.com/en-us/javascript/api/%40azure/identity/environmentcredential?view=azure-node-latest), nothing changes. Otherwise, you'll need to add a `credentialName` option (one of the type names formerly handled by the default credential, e.g. `'azure-cli'`) or a full `credential` object. `credentialName` can be added to the options object (either config file or env) or specified separately via `AZURE_IDENTITY_CREDENTIAL_NAME`. More advanced scenarios (such as chaining) with a `credential` object are only supported in code.

### Minor changes

- Enhance CredentialCache to support multiple Azure credential types and allow configuration of credentialName in cache options (brunoru@microsoft.com)


## 0.5.0

Mon, 01 Sep 2025 08:10:36 GMT

### Minor changes

- Add merge logic for targetConfig (dannyvv@microsoft.com)

## 0.4.17

Thu, 07 Aug 2025 08:10:10 GMT

### Patches

- Update backfill monorepo (email not defined)

## 0.4.16

Fri, 01 Aug 2025 08:10:15 GMT

### Patches

- Update backfill monorepo (renovate@whitesourcesoftware.com)
- Update dependency workspace-tools to v0.38.4 (renovate@whitesourcesoftware.com)

## 0.4.15

Tue, 29 Apr 2025 08:10:03 GMT

### Patches

- Make CacheOptions properties optional and document them (elcraig@microsoft.com)

## 0.4.14

Sat, 26 Apr 2025 08:08:38 GMT

### Patches

- Remove incorrect bin entries (elcraig@microsoft.com)

## 0.4.13

Thu, 17 Apr 2025 08:10:01 GMT

### Patches

- Update backfill monorepo (renovate@whitesourcesoftware.com)
- Update dependency workspace-tools to v0.38.3 (email not defined)

## 0.4.12

Wed, 15 Jan 2025 16:56:22 GMT

### Patches

- Bump @lage-run/runners to v1.2.1
- Bump @lage-run/target-graph to v0.11.1

## 0.4.11

Mon, 02 Dec 2024 17:23:22 GMT

### Patches

- Bump @lage-run/runners to v1.2.0
- Bump @lage-run/target-graph to v0.11.0

## 0.4.10

Wed, 20 Nov 2024 08:12:37 GMT

### Patches

- Update dependency workspace-tools to v0.38.1 (email not defined)
- Bump @lage-run/runners to v1.1.2
- Bump @lage-run/target-graph to v0.10.1

## 0.4.9

Wed, 20 Nov 2024 02:43:43 GMT

### Patches

- Bump @lage-run/runners to v1.1.1

## 0.4.8

Fri, 08 Nov 2024 19:45:09 GMT

### Patches

- Bump @lage-run/runners to v1.1.0
- Bump @lage-run/target-graph to v0.10.0

## 0.4.7

Fri, 01 Nov 2024 08:07:38 GMT

### Patches

- Bump @lage-run/runners to v1.0.7

## 0.4.6

Tue, 22 Oct 2024 15:19:29 GMT

### Patches

- Update dependency workspace-tools to v0.37.0 (email not defined)
- Bump @lage-run/runners to v1.0.6
- Bump @lage-run/target-graph to v0.9.3

## 0.4.5

Mon, 21 Oct 2024 22:18:54 GMT

### Patches

- Bump @lage-run/runners to v1.0.5
- Bump @lage-run/target-graph to v0.9.2

## 0.4.4

Thu, 17 Oct 2024 20:33:04 GMT

### Patches

- Bump @lage-run/runners to v1.0.4
- Bump @lage-run/target-graph to v0.9.1

## 0.4.3

Wed, 02 Oct 2024 20:26:19 GMT

### Patches

- Bump @lage-run/runners to v1.0.3
- Bump @lage-run/target-graph to v0.9.0

## 0.4.2

Fri, 13 Sep 2024 18:05:04 GMT

### Patches

- Bump @lage-run/runners to v1.0.2
- Bump @lage-run/target-graph to v0.8.10

## 0.4.1

Wed, 11 Sep 2024 20:30:48 GMT

### Patches

- Bump @lage-run/logger to v1.3.1

## 0.4.0

Sat, 07 Sep 2024 00:01:57 GMT

### Minor changes

- adding parallelism to server (kchau@microsoft.com)

## 0.3.7

Wed, 28 Aug 2024 21:12:45 GMT

### Patches

- moving runners to its own package, fixing up imports (kchau@microsoft.com)
- Bump @lage-run/runners to v1.0.1

## 0.3.6

Thu, 23 May 2024 18:15:05 GMT

### Patches

- Update backfill monorepo (renovate@whitesourcesoftware.com)

## 0.3.5

Thu, 21 Dec 2023 09:49:09 GMT

### Patches

- Pin external deps to ensure explicit updates to lage bundle (elcraig@microsoft.com)
- Bump @lage-run/scheduler-types to v0.3.13
- Bump @lage-run/target-graph to v0.8.9

## 0.3.4

Thu, 21 Dec 2023 08:37:41 GMT

### Patches

- Update backfill-config to ^6.4.1 (elcraig@microsoft.com)

## 0.3.3

Tue, 12 Dec 2023 04:22:41 GMT

### Patches

- Upgrade workspace-tools package to latest (stchur@microsoft.com)
- Bump @lage-run/scheduler-types to v0.3.12
- Bump @lage-run/target-graph to v0.8.8

## 0.3.2

Mon, 17 Jul 2023 15:14:04 GMT

### Patches

- Update lage core deps (email not defined)
- Bump @lage-run/scheduler-types to v0.3.11
- Bump @lage-run/target-graph to v0.8.7

## 0.3.1

Thu, 15 Jun 2023 17:04:58 GMT

### Patches

- Bump @lage-run/scheduler-types to v0.3.10

## 0.3.0

Thu, 25 May 2023 15:46:02 GMT

### Minor changes

- Do not read config in targetWorker, instead pass CacheOptions as part of workerdata (altinokd@microsoft.com)

## 0.2.1

Mon, 08 May 2023 22:27:16 GMT

### Patches

- Bump @lage-run/scheduler-types to v0.3.9
- Bump @lage-run/target-graph to v0.8.6

## 0.2.0

Wed, 26 Apr 2023 04:56:20 GMT

### Minor changes

- Add readConfigFile API to read the file without defaults (elcraig@microsoft.com)

## 0.1.4

Tue, 25 Apr 2023 02:51:19 GMT

### Patches

- Update repository and homepage (elcraig@microsoft.com)
- Bump @lage-run/logger to v1.3.0
- Bump @lage-run/scheduler-types to v0.3.8
- Bump @lage-run/target-graph to v0.8.4

## 0.1.3

Fri, 14 Apr 2023 04:37:54 GMT

### Patches

- making lage boot faster (kchau@microsoft.com)
- Bump @lage-run/scheduler-types to v0.3.7
- Bump @lage-run/target-graph to v0.8.3

## 0.1.2

Thu, 06 Apr 2023 22:27:50 GMT

### Patches

- bumps workspace-tools and use async packageinfos (kchau@microsoft.com)
- Bump @lage-run/scheduler-types to v0.3.6
- Bump @lage-run/target-graph to v0.8.2

## 0.1.1

Wed, 29 Mar 2023 22:41:49 GMT

### Patches

- moving config to its own package (kchau@microsoft.com)
- Bump @lage-run/scheduler-types to v0.3.5
