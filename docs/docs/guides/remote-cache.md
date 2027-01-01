---
sidebar_position: 5

title: Remote cache
---

As your repo grows in size and complexity, the build takes longer and longer even locally. `lage` elegantly provides an incremental build capability given a locally available cache. When we pair the caching capability of `lage` with a cloud storage provider, we can speed up local builds with remote cache made available by Continuous Integration, or CI, jobs.

The theory is that when the CI job runs, it'll produce a "last known good" cache to be uploaded in a cloud storage, like Azure Blob Storage. The remote cache has been made available both for build-over-build speed ups in future CI jobs, as well as the local first build scenario.

`lage` has a "fallback cache" mechanism. `lage` will look for cache in layers: first on disk, then on remote server. `lage` will fill the local cache with the remote one if there is a remote cache hit. Next, `lage` will save the locally built cache into the remote cache if writing to the remote cache is enabled.

:::warning Uploading the cache to a remote is _not_ the default!

`lage` writes to the remote cache if it's running in CI (the environment variable `CI` or `TF_BUILD` is set), if `cacheOptions.writeRemoteCache` is `true` in `lage.config.js`, or if the environment variable `LAGE_WRITE_CACHE` is `true`. Set `LAGE_WRITE_CACHE` to `false` to prevent writes, even in CI.

Don't rely on this setting alone to protect the remote cache: if the provider is set using `BACKFILL_CACHE_PROVIDER`, it currently replaces the local cache too, so results are uploaded whenever the credentials allow it. Only use a **read-only** connection string for local development.

:::

## Setting up remote cache - Azure Blob Storage

Follow these steps to set up a remote cache.

### 1. Upgrade to latest `lage`

See the [migration guide](../cookbook/migration.mdx) for more details.

```
yarn upgrade lage
```

### 2. Create `.env` and add to `.gitignore`

Create the file:

```
touch .env
```

Be sure to add it to your `.gitignore` to avoid checking in secrets!

```txt title=".gitignore"
.env
node_modules
lib
dist
```

### 3. Generate auth tokens from Azure storage account

Prerequisite is to have a working Storage Account with Blob Storage Container created. Note that container name, it'll be needed for Steps 4 and 5.

1. Select the following for a **read-only** connection string:
2. Set the start & expiry time to something appropriate
3. Click "Generate SAS and connection string" button
4. Save the "connection string" - this is your **read-only** connection string
5. Click on "Access Keys" tab on the left
6. Click "show keys"
7. Save the "connection string" - this is your **read-write** connection string (alternatively, you can create a read-write SAS connection string)

### 4. Set the remote cache connection information for local development

`lage` reads the remote cache settings from environment variables. Add them to the `.env` file:

```txt title=".env"
## This is required as of right now
BACKFILL_CACHE_PROVIDER="azure-blob"

## READ-ONLY SAS
BACKFILL_CACHE_PROVIDER_OPTIONS='{"connectionString":"the **read-only** connection string","container":"CONTAINER NAME"}'
```

`lage` does **not** load the `.env` file itself. To load it whenever `lage` runs, install [`dotenv`](https://www.npmjs.com/package/dotenv) as a dev dependency at the root of your repo, and call it at the top of `lage.config.js`:

```js title="lage.config.js"
const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env"), quiet: true });

/** @type {import("lage").ConfigFileOptions} */
const config = {
  // ...
};
module.exports = config;
```

`dotenv` doesn't override variables that are already set, and does nothing if the file doesn't exist, so this is safe to run in CI.

Alternatively, skip the `.env` file and set the same variables in your shell before running `lage`.

### 5. Create a "secret" in the CI system for a Read/Write token

Here's an example snippet of Github Action with the correct environment variable set:

```yaml
- run: yarn lage build test --verbose
  env:
    BACKFILL_CACHE_PROVIDER: azure-blob
    BACKFILL_CACHE_PROVIDER_OPTIONS: ${{ secrets.BACKFILL_CACHE_PROVIDER_OPTIONS }}
```

GitHub Actions sets `CI`, so `lage` will write to the remote cache. If your CI system doesn't set `CI` or `TF_BUILD`, also set `LAGE_WRITE_CACHE: true`.

Create a secret named "BACKFILL_CACHE_PROVIDER_OPTIONS":

```
{"connectionString":"the **read-write** connection string","container":"CONTAINER NAME"}
```

`process.env.BACKFILL_CACHE_PROVIDER_OPTIONS` is evaluated via backfill (see [`getEnvConfig()`](https://github.com/microsoft/lage/blob/main/packages/backfill-config/src/envConfig.ts) in `backfill-config`).

For the "azure-blob" cache provider with a `connectionString` that doesn't contain a SAS or account key (a storage account endpoint), which requires Azure identity authentication:

- Set the `provider`, `connectionString`, and `container` under `cacheOptions.cacheStorageConfig` in `lage.config.js`. Do not set `BACKFILL_CACHE_PROVIDER` or `BACKFILL_CACHE_PROVIDER_OPTIONS`, since they override the whole `cacheStorageConfig`.
- Choose the credential with `cacheOptions.cacheStorageConfig.options.credentialName` in `lage.config.js`, or with the environment variable `AZURE_IDENTITY_CREDENTIAL_NAME`. The default is `"environment"`.
- Set the environment variables required by that credential. (See [Azure Identity SDK](https://learn.microsoft.com/en-us/javascript/api/overview/azure/identity-readme).)

The supported credential names are:

- `"azure-cli"`
- `"managed-identity"`
- `"visual-studio-code"`
- `"environment"`
- `"workload-identity"`

Note that all are part of the [DefaultAzureCredential](https://learn.microsoft.com/en-us/azure/developer/javascript/sdk/authentication/credential-chains#use-defaultazurecredential-for-flexibility) credential chain, but `DefaultAzureCredential` itself is not used.

## Accessing environment variables

Environment variables that are set when `lage` starts, or loaded in `lage.config.js` as shown above, are also passed to the npm scripts that `lage` runs.

Need to access environment variables from the `.env` file when running your application without `lage`? You would need to set up a mechanism to inject them. Try using utilities like `dotenv` (for Node.js) or [`env-cmd`](https://www.npmjs.com/package/env-cmd) (for executing commands).

## Disabling remote cache for specific targets

You can disable remote cache for individual targets by setting `skipRemoteCache: true` in the pipeline configuration. This is useful when:

- The package output is large and storing it in remote cache is costly.
- It is faster to rebuild the package locally than to download it from the remote cache.

```js
/** @type {import("lage").ConfigFileOptions} */
const config = {
  pipeline: {
    build: {
      dependsOn: ["^build"]
    },
    // Keep local cache but skip remote cache for this specific package
    "my-package#build": {
      dependsOn: ["^build"],
      cache: true,
      skipRemoteCache: true
    }
  }
};
module.exports = config;
```
