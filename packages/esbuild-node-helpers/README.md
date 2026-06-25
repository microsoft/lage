# @lage-run/esbuild-node-helpers

Helpers for creating Node bundles with `esbuild`.

See individual API docs for full details, but in brief:

- `bundleNode`: Bundle a package with `esbuild`, externalizing `dependencies` but bundling all other referenced deps. It also checks for duplicate dependencies and writes a `NOTICE.txt` file with licenses.
- `licensePlugin`: Generate a `NOTICE.txt` file at the package root with license information for all dependencies that are included in the bundle (excluding any packages from the same repo).
