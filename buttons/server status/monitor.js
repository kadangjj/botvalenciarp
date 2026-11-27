const { EmbedBuilder } = require("discord.js");
const samp = require("samp-query");
const config = require("../../config.json");
const { getLogoUrl } = require("../../functions/logo");

const SERVER_IP = config.server.serverIP || "34.142.232.231";
const SERVER_PORT = Number(config.server.serverPort) || 7777;

function querySamp(options) {
  return new Promise((resolve, reject) => {
    samp(options, (error, response) => {
      if (error) return reject(error);
      resolve(response);
    });
  });
}

module.exports = {
  customId: "monitor",
  async execute(interaction) {
    if (!interaction.member?.roles?.cache?.has(config.roles.adminRole)) {
      return interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(0xff0000)
            .setTitle("Akses Ditolak")
            .setDescription("Anda tidak memiliki izin untuk mengakses fitur ini!"),
        ],
        ephemeral: true,
      });
    }

    await interaction.deferReply();

    const options = {
      host: SERVER_IP,
      port: SERVER_PORT,
      timeout: 3000,
    };
    const logo = getLogoUrl();

    try {
      const response = await querySamp(options);

      const toStr = (value) =>
        value !== undefined && value !== null ? String(value) : "Tidak diketahui";

      const hostname = toStr(response.hostname);
      const gamemode = toStr(response.gamemode);
      const mapname = toStr(response.mapname);
      const onlinePlayers = toStr(response.online);
      const maxPlayers = toStr(response.maxplayers);
      const serverVersion = toStr(response.version);
      const language = toStr(response.language);
      const weather = toStr(response.rules?.weather);
      const worldTime = toStr(response.rules?.worldtime);
      const pass = response.passworded ? "Yes" : "No";

      const rawWebUrl = String(response.rules?.weburl || "sa-mp.com").trim();
      const fullWebUrl = /^https?:\/\//i.test(rawWebUrl)
        ? rawWebUrl
        : `https://${rawWebUrl}`;

      const monitorEmbed = new EmbedBuilder()
        .setColor("#00cc66")
        .setTitle(`**${hostname}**`)
        .addFields(
          { name: "IP:PORT", value: `${options.host}:${options.port}`, inline: true },
          { name: "Pemain", value: `${onlinePlayers}/${maxPlayers}`, inline: true },
          { name: "Gamemode", value: gamemode, inline: true },
          { name: "Map", value: mapname, inline: true },
          { name: "Bahasa", value: language, inline: true },
          { name: "Cuaca - Waktu", value: `${worldTime} - ${weather}`, inline: true },
          { name: "Versi Server", value: serverVersion, inline: true },
          { name: "Password", value: pass, inline: true },
          { name: "URL", value: `[Klik di sini](${fullWebUrl})`, inline: true }
        )
        .setTimestamp()
        .setFooter({ text: "GTA: Valen County • Server Monitor", iconURL: logo });

      if (logo) monitorEmbed.setThumbnail(logo);

      return interaction.editReply({ embeds: [monitorEmbed] });
    } catch (error) {
      console.error("[Monitor] Gagal mengakses server:", error.message || error);
      const offlineEmbed = new EmbedBuilder()
        .setColor("#FF0000")
        .setTitle(`${options.host}:${options.port}`)
        .setDescription("Server sedang offline atau tidak merespons query.")
        .setFooter({ text: "GTA: Valen County • Server Monitor", iconURL: logo })
        .setTimestamp();

      if (logo) offlineEmbed.setThumbnail(logo);

      return interaction.editReply({ embeds: [offlineEmbed] });
    }
  },
};
