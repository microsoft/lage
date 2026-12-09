// See release-temp/README.md for context on this temporary beachball v3 configuration.
// It can be removed at the same time as release-temp.

const config = require("./beachball.config.js");

module.exports = {
  ...config,
  // preserve both json and md changelogs for now
  generateChangelog: true,
  changelog: {
    ...config.changelog,
    groups: config.changelog.groups.map((group) => ({
      ...group,
      exclude: group.exclude?.map((pattern) => pattern.replace(/^!/, "")),
    })),
  },
};
