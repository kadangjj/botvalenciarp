const { Events } = require("discord.js");
const { startAutoUpdate } = require("../functions/connect");
const { startServerPanelAutoUpdate } = require("../commands/moderation/server-panel");

module.exports = {
  name: Events.ClientReady,
  once: true,
  execute(client) {
    console.log(`Logged in as ${client.user.tag}`);
    client.user.setActivity("GTA: Valen County");

    startAutoUpdate(client); // Live SA-MP server status embed
    startServerPanelAutoUpdate(client); // Persistent auto-refresh for Server Statistics panel
  },
};
