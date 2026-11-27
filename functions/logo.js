const config = require("../config.json");

function getLogoUrl() {
  const raw =
    config.server && typeof config.server.logo === "string"
      ? config.server.logo.trim()
      : "";
  return /^https?:\/\//i.test(raw) ? raw : undefined;
}

module.exports = { getLogoUrl };
