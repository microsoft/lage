# Temporary release tooling

This private workspace installs Beachball v3 for Lage's release pipeline while local change-file commands continue to use Beachball v2 on Node 18. Its `installConfig.hoistingLimits` setting keeps v3 and its dependencies inside this workspace, preventing its `beachball` binary from colliding with the root v2 binary.

The root `beachball-v3` and `beachball-auth-helper` scripts invoke this workspace's binaries from the repository root. Releases use a separate v3 config that adapts the main v2 config's changelog exclusion patterns.

Remove this workspace once Lage's development environment and CI have fully moved to a newer Node version supported by Beachball v3, and v3 is the default at the repository root. Merge the exclusion fixes into the main config, remove the temporary v3 config, update the release commands, remove this workspace's registration and Syncpack version group, and regenerate the root lockfile.
