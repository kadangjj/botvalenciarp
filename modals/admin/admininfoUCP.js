const { EmbedBuilder, MessageFlags } = require("discord.js");
const { pool } = require("../../functions/database");
const config = require("../../config.json");
const { getLogoUrl } = require("../../functions/logo");

const ICON_URL = getLogoUrl();

module.exports = {
  customId: "modal_infoUCP",

  async execute(interaction) {
    if (!interaction.member?.roles?.cache?.has(config.roles.adminRole)) {
      return interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor("#ED4245")
            .setTitle("Akses Ditolak")
            .setDescription("Anda tidak memiliki izin untuk mengakses fitur ini!"),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    const ucpName = interaction.fields.getTextInputValue("ucpName").trim();

    try {
      const [characters] = await pool.execute(
        "SELECT * FROM players WHERE ucp = ?",
        [ucpName]
      );

      if (characters.length === 0) {
        return await interaction.reply({
          embeds: [
            new EmbedBuilder()
              .setAuthor({ name: "GTA: Valen County", iconURL: ICON_URL })
              .setColor("#ED4245")
              .setDescription(
                `### ❌ Data Tidak Ditemukan\n` +
                `Akun UCP **\`${ucpName}\`** tidak terdaftar di database atau belum memiliki karakter sama sekali.`
              )
              .setFooter({ text: "GTA: Valen County • Admin Panel", iconURL: ICON_URL })
              .setTimestamp(),
          ],
          flags: MessageFlags.Ephemeral,
        });
      }

      const charList = characters
        .map((char, index) => {
          const gender = char.gender === 1 ? "Laki-laki ♂️" : "Perempuan ♀️";
          const adminStatus =
            char.admin === 0 ? "Warga Biasa" : `Administrator (Lv. ${char.admin})`;
          const lastLogin = char.last_login
            ? new Date(char.last_login).toLocaleString("id-ID")
            : "Belum pernah login";

          return (
            `### ${index + 1}. ${char.username.replace(/_/g, " ")}\n` +
            `> **Level:** \`${char.level}\` | **Kelamin:** \`${gender}\`\n` +
            `> **Status:** \`${adminStatus}\`\n` +
            `> **Waktu Bermain:** \`${char.hours} Jam, ${char.minutes} Menit, ${char.seconds} Detik\`\n` +
            `> **Login Terakhir:** \`${lastLogin}\``
          );
        })
        .join("\n\n");

      const embed = new EmbedBuilder()
        .setAuthor({ name: "GTA: Valen County", iconURL: ICON_URL })
        .setTitle(`👤 Informasi Akun UCP: ${ucpName}`)
        .setColor("#5865F2")
        .setDescription(
          `Ditemukan total **${characters.length} karakter** yang terhubung dengan akun UCP **\`${ucpName}\`**:\n\n` +
          charList
        )
        .setFooter({
          text: "GTA: Valen County • Admin Management System",
          iconURL: ICON_URL,
        })
        .setTimestamp();
      if (ICON_URL) embed.setThumbnail(ICON_URL);

      await interaction.reply({
        embeds: [embed],
        flags: MessageFlags.Ephemeral,
      });
    } catch (error) {
      console.error("[ERROR] Gagal mengambil infoUCP:", error);
      await interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor("#ED4245")
            .setDescription("### ⚠️ Sistem Error\nTerjadi kesalahan saat mengambil informasi UCP."),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }
  },
};