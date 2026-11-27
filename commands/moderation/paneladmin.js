const {
  SlashCommandBuilder,
  EmbedBuilder,
  ButtonBuilder,
  ActionRowBuilder,
  ButtonStyle,
  PermissionFlagsBits,
  MessageFlags,
} = require("discord.js");
const config = require("../../config.json");

const ICON_URL =
  config.server?.logo ||
  "https://pngup.com/pUoG/file_00000000ec8482079842d776c3604f13.png";

module.exports = {
  data: new SlashCommandBuilder()
    .setName("paneladmin")
    .setDescription("Panel Admin untuk melihat informasi, menghapus, atau mengganti data.")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction) {
    if (!interaction.inGuild()) return;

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

    const embed = new EmbedBuilder()
      .setAuthor({
        name: "GTA: Valen County",
        iconURL: ICON_URL,
      })
      .setTitle("Admin Control Panel GTA: Valen County")
      .setColor("#5865F2")
      .setDescription(
        "Selamat datang di **Admin Control Panel** GTA: Valen County.\n" +
        "Panel ini dirancang khusus bagi Administrator untuk memantau, mengubah, dan mengelola data pemain secara langsung dari database.\n\n" +
        "Gunakan tombol di bawah untuk mengakses fitur yang tersedia.\n\n" +
        "### 📊 CHARACTER INFO\n" +
        "Gunakan fitur ini untuk memeriksa detail lengkap mengenai karakter pemain, seperti statistik, harta, pekerjaan, dan status di dalam permainan.\n\n" +
        "### 👤 UCP INFO\n" +
        "Fitur ini memungkinkan Anda untuk melacak informasi akun UCP pemain beserta seluruh daftar karakter yang terhubung di dalamnya.\n\n" +
        "### ✏️ CHANGE DATA\n" +
        "Fitur khusus untuk memperbarui atau mengganti nama akun UCP maupun nama karakter (Change Name) pemain secara instan.\n\n" +
        "### 🗑️ DELETE DATA\n" +
        "Eksekusi penghapusan akun UCP atau karakter pemain secara permanen dari database. **Tindakan ini tidak dapat dibatalkan!**\n\n\n" +
        "**Penting!**\n" +
        "• Gunakan wewenang Administrator dengan bijak dan teliti.\n" +
        "• Pastikan data target sudah benar sebelum melakukan perubahan atau penghapusan."
      )
      .setFooter({
        text: "GTA: Valen County • Admin Management System",
        iconURL: ICON_URL,
      })
      .setTimestamp();

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId("infoCharacter")
        .setLabel("Character Info")
        .setEmoji("📊")
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId("infoUCP")
        .setLabel("UCP Info")
        .setEmoji("👤")
        .setStyle(ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId("changeAction")
        .setLabel("Change Data")
        .setEmoji("✏️")
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId("deleteAction")
        .setLabel("Delete Data")
        .setEmoji("🗑️")
        .setStyle(ButtonStyle.Danger)
    );

    // Kirim langsung ke channel biar rapi tanpa tulisan "used /paneladmin"
    await interaction.channel.send({ embeds: [embed], components: [row] });

    return interaction.reply({
      content: "✅ **Panel Admin** berhasil dipasang di channel ini!",
      flags: MessageFlags.Ephemeral,
    });
  },
};