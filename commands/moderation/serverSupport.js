const {
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  PermissionFlagsBits,
  MessageFlags,
} = require("discord.js");
const config = require("../../config.json");
const { getLogoUrl } = require("../../functions/logo");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("support")
    .setDescription("Menampilkan panel support untuk player (Admin Only)")
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction) {
    if (!interaction.inGuild()) return;

    if (!interaction.member?.roles?.cache?.has(config.roles.adminRole)) {
      return interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(0xff0000)
            .setTitle("Akses Ditolak")
            .setDescription("Anda tidak memiliki izin untuk mengakses fitur ini!"),
        ],
        flags: MessageFlags.Ephemeral,
      });
    }

    const logo = getLogoUrl();
    const embed = new EmbedBuilder()
      .setAuthor({
        name: "GTA: Valen County",
        iconURL: logo,
      })
      .setTitle("Support Panel GTA: Valen County")
      .setColor("#5865F2") // Warna biru/blurple kayak di gambar
      .setDescription(
        "Selamat datang di **Official Support Panel** GTA: Valen County.\n" +
        "Panel ini akan membantu Anda mengelola penghapusan akun dan karakter dengan mudah.\n\n" +
        "Gunakan tombol di bawah untuk mengakses fitur yang tersedia.\n\n" +
        "### 🗑️ UCP DELETE\n" +
        "Fitur ini memungkinkan Anda untuk mengajukan penghapusan akun User Control Panel (UCP) secara permanen. Pastikan Anda sudah yakin karena akun yang dihapus tidak dapat di-recover kembali.\n\n" +
        "### 🧑‍🎤 CHARACTER DELETE\n" +
        "Gunakan fitur ini untuk menghapus karakter yang terhubung dengan akun UCP Anda secara permanen. Seluruh harta, level, dan data di dalam karakter tersebut akan hilang selamanya."
      )
      .setFooter({
        text: "GTA: Valen County",
        iconURL: logo,
      })
      .setTimestamp();

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId("UcpDelete")
        .setLabel("UCP Delete")
        .setEmoji("🗑️")
        .setStyle(ButtonStyle.Danger),
      new ButtonBuilder()
        .setCustomId("CharacterDelete")
        .setLabel("Character Delete")
        .setEmoji("🧑‍🎤")
        .setStyle(ButtonStyle.Danger)
    );

    // Kirim ke channel biar bersih tanpa embel-embel command di atasnya
    await interaction.channel.send({ embeds: [embed], components: [row] });

    return interaction.reply({
      content: "Support Panel berhasil dipasang!",
      flags: MessageFlags.Ephemeral,
    });
  },
};