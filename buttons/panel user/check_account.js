const { EmbedBuilder, MessageFlags } = require("discord.js");
const { pool } = require("../../functions/database");
const { getUserCharacters } = require("../../functions/dataFunction");
const { sendAccountInfo } = require("../../functions/emailService");
const { getLogoUrl } = require("../../functions/logo");

module.exports = {
  customId: "check_account",
  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const logo = getLogoUrl();
    const DiscordID = interaction.user.id;

    const [userData] = await pool.execute(
      "SELECT * FROM playerucp WHERE DiscordID = ?",
      [DiscordID]
    );

    if (userData.length === 0) {
      const notFoundEmbed = new EmbedBuilder()
        .setAuthor({ name: "GTA: Valen County • UCP", iconURL: logo })
        .setColor("#ED4245")
        .setDescription(
          "### Akun Tidak Terdaftar\n" +
            "Akun Discord Anda belum terhubung dengan akun UCP manapun.\n" +
            "Silakan klik tombol **Register** terlebih dahulu."
        )
        .setFooter({ text: "User Control Panel • Check Account", iconURL: logo })
        .setTimestamp();

      return interaction.editReply({ embeds: [notFoundEmbed] });
    }

    const ucpName = userData[0].ucp;
    const verifycode = userData[0].verifycode;
    const email = userData[0].email;

    if (!email) {
      const noEmailEmbed = new EmbedBuilder()
        .setAuthor({ name: "GTA: Valen County • UCP", iconURL: logo })
        .setColor("#ED4245")
        .setDescription(
          "### Email Tidak Ditemukan\n" +
            "Alamat email belum terdaftar pada akun UCP Anda. Silakan hubungi Administrator."
        )
        .setFooter({ text: "User Control Panel • Check Account", iconURL: logo })
        .setTimestamp();

      return interaction.editReply({ embeds: [noEmailEmbed] });
    }

    const characters = await getUserCharacters(ucpName);

    const emailResult = await sendAccountInfo(email, {
      ucpName,
      verifycode,
      characters,
    });

    if (!emailResult.success) {
      const mailErrEmbed = new EmbedBuilder()
        .setAuthor({ name: "GTA: Valen County • UCP", iconURL: logo })
        .setColor("#ED4245")
        .setDescription(
          "### Email Gagal Dikirim\n" +
            `Terjadi kendala saat mengirim informasi ke email Anda.\n` +
            `> **Detail:** \`${emailResult.error}\``
        )
        .setFooter({ text: "User Control Panel • Check Account", iconURL: logo })
        .setTimestamp();

      return interaction.editReply({ embeds: [mailErrEmbed] });
    }

    const charList =
      characters.length > 0
        ? characters
            .map((char, index) => `> **${index + 1}.** \`${char.replace(/_/g, " ")}\` (${char})`)
            .join("\n")
        : "> *Belum ada karakter yang dibuat.*";

    const dmEmbed = new EmbedBuilder()
      .setAuthor({ name: "GTA: Valen County • Account Information", iconURL: logo })
      .setTitle("Informasi Akun UCP Anda")
      .setColor("#5865F2")
      .setDescription(
        "Berikut adalah ringkasan kredensial dan daftar karakter yang terhubung dengan akun Discord Anda.\n\n" +
          "### Kredensial Akun\n" +
          `> **UCP:** \`${ucpName || "Tidak ditemukan"}\`\n` +
          `> **PIN:** ||\`${String(verifycode)}\`||\n` +
          `> **Email:** \`${String(email)}\`\n\n` +
          `### Daftar Karakter (${characters.length})\n` +
          `${charList}\n\n` +
          "### Keamanan\n" +
          "• Jangan pernah membagikan **PIN** atau **Password** Anda kepada siapapun, termasuk staf.\n" +
          "• Salinan informasi ini juga telah dikirim ke alamat email Anda."
      )
      .setFooter({ text: "GTA: Valen County • User Control Panel", iconURL: logo })
      .setTimestamp();

    if (logo) dmEmbed.setThumbnail(logo);

    try {
      await interaction.user.send({ embeds: [dmEmbed] });

      const successEmbed = new EmbedBuilder()
        .setAuthor({ name: "GTA: Valen County • UCP", iconURL: logo })
        .setColor("#57F287")
        .setDescription(
          "### Informasi Akun Terkirim\n" +
            "Detail akun UCP Anda telah berhasil dikirimkan melalui:\n" +
            `> **Email:** \`${email}\`\n` +
            "> **Direct Message (DM):** Terkirim\n\n" +
            "*Silakan cek DM Discord atau inbox/spam email Anda.*"
        )
        .setFooter({ text: "User Control Panel • Check Account", iconURL: logo })
        .setTimestamp();

      await interaction.editReply({ embeds: [successEmbed] });
    } catch (error) {
      console.error("[CheckAccount] Gagal mengirim DM:", error.message);

      const partialEmbed = new EmbedBuilder()
        .setAuthor({ name: "GTA: Valen County • UCP", iconURL: logo })
        .setColor("#FEE75C")
        .setDescription(
          "### Informasi Terkirim ke Email\n" +
            `> **Email:** \`${email}\` (Terkirim)\n` +
            "> **Direct Message (DM):** Gagal dikirim\n\n" +
            "*Pastikan pengaturan **Allow direct messages from server members** aktif jika ingin menerima salinan via DM.*"
        )
        .setFooter({ text: "User Control Panel • Check Account", iconURL: logo })
        .setTimestamp();

      await interaction.editReply({ embeds: [partialEmbed] });
    }
  },
};
