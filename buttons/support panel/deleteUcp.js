const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  MessageFlags,
} = require("discord.js");
const {
  getUserData,
  deleteAccountByDiscordID,
} = require("../../functions/dataFunction");

const { getLogoUrl } = require("../../functions/logo");

const ICON_URL = getLogoUrl();

module.exports = {
  customId: "UcpDelete",

  async execute(interaction) {
    const discordId = interaction.user.id;

    try {
      const userData = await getUserData(discordId);

      // 1. Cek apakah akun UCP ada di database
      if (!userData) {
        const notFoundEmbed = new EmbedBuilder()
          .setAuthor({ name: "GTA: Valen County", iconURL: ICON_URL })
          .setColor("#ED4245") // Merah modern Discord
          .setDescription(
            "### Akun Tidak Ditemukan\n" +
            "Akun UCP Anda tidak terdaftar di dalam database kami. Pastikan Anda sudah melakukan registrasi terlebih dahulu."
          )
          .setFooter({ text: "GTA: Valen County • Support System", iconURL: ICON_URL })
          .setTimestamp();

        return await interaction.reply({
          embeds: [notFoundEmbed],
          flags: MessageFlags.Ephemeral,
        });
      }

      // 2. Buat Embed Konfirmasi bergaya modern
      const confirmEmbed = new EmbedBuilder()
        .setAuthor({ name: "GTA: Valen County", iconURL: ICON_URL })
        .setTitle("Konfirmasi Penghapusan UCP")
        .setColor("#FEE75C") // Kuning/Amber peringatan
        .setDescription(
          "Anda saat ini sedang mengajukan permintaan untuk menghapus akun User Control Panel (UCP) Anda secara permanen.\n\n" +
          "### Detail Akun\n" +
          `> **Nama UCP:** \`${userData.ucp}\`\n` +
          `> **Discord ID:** \`${discordId}\`\n\n` +
          "### Peringatan Keras\n" +
          "**TINDAKAN INI TIDAK DAPAT DIBATALKAN!**\n" +
          "Seluruh data karakter, harta, kendaraan, dan progres yang terhubung dengan akun UCP ini akan dihapus selamanya dari database.\n\n" +
          "*Silakan klik tombol di bawah dalam waktu **30 detik** untuk melanjutkan.*"
        )
        .setFooter({ text: "Pastikan ini adalah keputusan yang benar", iconURL: ICON_URL })
        .setTimestamp();

      const confirmRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId("confirm_delete_ucp")
          .setLabel("Ya, Hapus Permanen")
          .setEmoji("🗑️")
          .setStyle(ButtonStyle.Danger),
        new ButtonBuilder()
          .setCustomId("cancel_delete_ucp")
          .setLabel("Batalkan")
          .setEmoji("✖️")
          .setStyle(ButtonStyle.Secondary)
      );

      // 3. Kirim pesan & simpan instance message-nya dengan fetchReply
      const response = await interaction.reply({
        embeds: [confirmEmbed],
        components: [confirmRow],
        flags: MessageFlags.Ephemeral,
        fetchReply: true,
      });

      // 4. Tunggu klik tombol HANYA pada pesan konfirmasi ini (Modern & Aman)
      try {
        const confirmation = await response.awaitMessageComponent({
          filter: (i) => i.user.id === interaction.user.id,
          componentType: ComponentType.Button,
          time: 30_000, // 30 detik
        });

        if (confirmation.customId === "confirm_delete_ucp") {
          const isDeleted = await deleteAccountByDiscordID(discordId);

          if (isDeleted) {
            const successEmbed = new EmbedBuilder()
              .setColor("#57F287") // Hijau modern Discord
              .setDescription(
                "### Penghapusan Berhasil\n" +
                `Akun UCP **\`${userData.ucp}\`** beserta seluruh datanya telah berhasil dihapus secara permanen dari database.`
              )
              .setFooter({ text: "GTA: Valen County • Support System", iconURL: ICON_URL })
              .setTimestamp();

            await confirmation.update({
              embeds: [successEmbed],
              components: [],
            });
          } else {
            const failEmbed = new EmbedBuilder()
              .setColor("#ED4245")
              .setDescription(
                "### Gagal Menghapus Akun\n" +
                "Terjadi kendala pada database saat mencoba menghapus akun UCP Anda. Silakan coba beberapa saat lagi atau hubungi Administrator."
              )
              .setFooter({ text: "GTA: Valen County • Support System", iconURL: ICON_URL })
              .setTimestamp();

            await confirmation.update({
              embeds: [failEmbed],
              components: [],
            });
          }
        } else if (confirmation.customId === "cancel_delete_ucp") {
          const cancelEmbed = new EmbedBuilder()
            .setColor("#5865F2") // Biru Blurple
            .setDescription(
              "### Penghapusan Dibatalkan\n" +
              `Proses penghapusan dibatalkan. Akun UCP **\`${userData.ucp}\`** Anda tetap aman.`
            )
            .setFooter({ text: "GTA: Valen County • Support System", iconURL: ICON_URL })
            .setTimestamp();

          await confirmation.update({
            embeds: [cancelEmbed],
            components: [],
          });
        }
      } catch (collectorError) {
        // Otomatis masuk ke sini kalau 30 detik nggak diklik (Timeout)
        const timeoutEmbed = new EmbedBuilder()
          .setColor("#ED4245")
          .setDescription(
            "### Waktu Konfirmasi Habis\n" +
            "Anda tidak memberikan respon dalam waktu 30 detik. Penghapusan UCP otomatis dibatalkan demi keamanan data Anda."
          )
          .setFooter({ text: "GTA: Valen County • Support System", iconURL: ICON_URL })
          .setTimestamp();

        await interaction.editReply({
          embeds: [timeoutEmbed],
          components: [],
        }).catch(() => { });
      }
    } catch (error) {
      console.error("[ERROR] UcpDelete:", error);

      const errorEmbed = new EmbedBuilder()
        .setColor("#ED4245")
        .setDescription("### Sistem Error\nTerjadi kesalahan internal saat memproses permintaan Anda.");

      // Proteksi anti-crash kalau interaksi udah terlanjur di-reply sebelumnya
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp({ embeds: [errorEmbed], flags: MessageFlags.Ephemeral }).catch(() => { });
      } else {
        await interaction.reply({ embeds: [errorEmbed], flags: MessageFlags.Ephemeral }).catch(() => { });
      }
    }
  },
};