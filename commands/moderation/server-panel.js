const {
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  EmbedBuilder,
  ButtonStyle,
  PermissionFlagsBits,
  MessageFlags,
} = require("discord.js");
const { pool } = require("../../functions/database");
const config = require("../../config.json");

// Store active intervals per channel
const activeIntervals = new Map();
const ICON_URL =
  config.server?.logo ||
  "https://pngup.com/pUoG/file_00000000ec8482079842d776c3604f13.png";

// Helper buat format angka ribuan (contoh: 1250 -> 1.250)
const formatNum = (num) => Number(num || 0).toLocaleString("id-ID");

module.exports = {
  data: new SlashCommandBuilder()
    .setName("serverpanel")
    .setDescription("Menampilkan statistik server dan panel kontrol (Admin Only)")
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

    // Defer dulu biar nggak timeout kalau database lagi agak lambat
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const serverStats = await fetchServerStats();
      const statsEmbed = createStatsEmbed(serverStats);
      const row = createButtons();

      // Kirim langsung ke channel biar bersih tanpa header "/serverpanel"
      const message = await interaction.channel.send({
        embeds: [statsEmbed],
        components: [row],
      });

      // Hapus interval lama di channel ini jika ada
      if (activeIntervals.has(interaction.channelId)) {
        clearInterval(activeIntervals.get(interaction.channelId));
      }

      // Auto-update setiap 12 jam (43.200.000 ms)
      const interval = setInterval(async () => {
        try {
          const newStats = await fetchServerStats();
          const newEmbed = createStatsEmbed(newStats);
          await message.edit({ embeds: [newEmbed], components: [row] });
        } catch (error) {
          console.error("[ERROR] Gagal auto-update server stats:", error);
          clearInterval(interval);
          activeIntervals.delete(interaction.channelId);
        }
      }, 43_200_000);

      activeIntervals.set(interaction.channelId, interval);

      await interaction.editReply({
        content: "**Server Panel** berhasil dipasang dan akan diperbarui otomatis setiap 12 jam!",
      });
    } catch (error) {
      console.error("[ERROR] Gagal menjalankan /serverpanel:", error);
      await interaction.editReply({
        content: "Terjadi kesalahan saat mengambil data dari database!",
      });
    }
  },

  // Di-export biar bisa dipake langsung di file button "refresh_stats.js" lo!
  fetchServerStats,
  createStatsEmbed,
  createButtons,
};

function createStatsEmbed(stats) {
  const unixNow = Math.floor(Date.now() / 1000);

  return new EmbedBuilder()
    .setAuthor({
      name: "GTA: Valen County • Control Center",
      iconURL: ICON_URL,
    })
    .setTitle("Pusat Statistik & Manajemen Server")
    .setColor("#5865F2")
    .setThumbnail(ICON_URL)
    .setDescription(
      "Pantau perkembangan ekosistem dan populasi **GTA: Valen County** secara *real-time* langsung dari database utama.\n\n" +
      "### Populasi & Keamanan\n" +
      `> 👤 **Akun UCP Terdaftar:** \`${formatNum(stats.registeredPlayers)}\` Akun\n` +
      `> 🎭 **Total Karakter:** \`${formatNum(stats.totalCharacters)}\` Warga\n` +
      `> ⛔ **Akun Terblokir (Banned):** \`${formatNum(stats.bannedPlayers)}\` Player\n\n` +
      "### Ekonomi & Properti\n" +
      `> 🏠 **Rumah Warga:** \`${formatNum(stats.totalHouses)}\` Unit\n` +
      `> 💼 **Bisnis Aktif:** \`${formatNum(stats.totalBusinesses)}\` Unit\n` +
      `> 🏬 **Dealership:** \`${formatNum(stats.totalDealerships)}\` Unit\n\n` +
      "### Kendaraan & Fasilitas\n" +
      `> 🚗 **Kendaraan Pribadi:** \`${formatNum(stats.totalVehicles)}\` Unit\n` +
      `> 🅿️ **Kantong Parkir Publik:** \`${formatNum(stats.totalGarages)}\` Lokasi\n\n` +
      `*Pembaruan Terakhir: <t:${unixNow}:R> (<t:${unixNow}:T>)*`
    )
    .setFooter({
      text: "GTA: Valen County • Auto-Sync setiap 12 Jam",
      iconURL: ICON_URL,
    })
    .setTimestamp();
}

function createButtons() {
  return new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId("monitor")
      .setLabel("Monitor Server")
      .setEmoji("🖥️")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId("update-logs")
      .setLabel("Create Update Log")
      .setEmoji("🛠️")
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId("faq_button")
      .setLabel("Create FAQ")
      .setEmoji("📝")
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId("refresh_stats")
      .setLabel("Refresh Now")
      .setEmoji("🔄")
      .setStyle(ButtonStyle.Secondary)
  );
}

async function fetchServerStats() {
  // 1 Query Tunggal! Jauh lebih cepat & hemat koneksi database dibanding 8 query terpisah
  const sql = `
    SELECT
      (SELECT COUNT(*) FROM playerucp) AS registeredPlayers,
      (SELECT COUNT(*) FROM players) AS totalCharacters,
      (SELECT COUNT(*) FROM vehicle) AS totalVehicles,
      (SELECT COUNT(*) FROM dealership) AS totalDealerships,
      (SELECT COUNT(*) FROM houses) AS totalHouses,
      (SELECT COUNT(*) FROM parks) AS totalGarages,
      (SELECT COUNT(*) FROM banneds) AS bannedPlayers,
      (SELECT COUNT(*) FROM bisnis) AS totalBusinesses
  `;

  const [rows] = await pool.query(sql);
  return rows[0];
}