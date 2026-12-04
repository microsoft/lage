process.env.FORCE_COLOR = "0";

// Test installs resolve dependencies locally; reject accidental registry requests
// rather than requiring network access or CI registry credentials.
process.env.YARN_ENABLE_NETWORK = "0";

// Delete environment settings from local or CI builds that should not leak into tests.
// (Previously this called jest.resetModules() before and after every test, which causes unwanted
// side effects and slows down tests. If the new approach proves inadequate in the future, any
// refinements should also try to be as targeted as possible and avoid a global resetModules.)
for (const key of Object.keys(process.env)) {
  if (
    key.startsWith("BACKFILL_") ||
    key.startsWith("LAGE_") ||
    key === "AZURE_IDENTITY_CREDENTIAL_NAME" ||
    key === "YARN_NPMRC_AUTH_ENABLED"
  ) {
    delete process.env[key];
  }
}
