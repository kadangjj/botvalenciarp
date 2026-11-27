const { EmbedBuilder } = require("discord.js");
const config = require("../../config.json");
const {
  fetchServerStats,
  createStatsEmbed,
  createButtons,
  registerServerPanelMessage,
} = require("../../commands/moderation/server-panel");

module.exports = {
  customId: "refresh_stats",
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

    await interaction.deferUpdate();

    try {
      const serverStats = await fetchServerStats();
      const statsEmbed = createStatsEmbed(serverStats);
      const row = createButtons();

      await interaction.editReply({ embeds: [statsEmbed], components: [row] });

      // Daftarkan pesan ini ke auto-refresh persisten (data/serverPanel.json)
      registerServerPanelMessage(interaction.channelId, interaction.message.id);

      await interaction.followUp({
        embeds: [
          new EmbedBuilder()
            .setColor(0x00ff00)
            .setDescription("Statistik server berhasil diperbarui & terdaftar untuk auto-refresh!"),
        ],
        ephemeral: true,
      });
    } catch (error) {
      console.error("Error refreshing stats:", error);
      await interaction.followUp({
        embeds: [
          new EmbedBuilder()
            .setColor(0xff0000)
            .setTitle("Error")
            .setDescription("Terjadi kesalahan saat memperbarui statistik server."),
        ],
        ephemeral: true,
      });
    }
  },
};
