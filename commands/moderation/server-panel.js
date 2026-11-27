const {
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  EmbedBuilder,
  ButtonStyle,
  PermissionFlagsBits,
  MessageFlags,
} = require("discord.js");
const fs = require("fs");
const path = require("path");
const { pool } = require("../../functions/database");
const { getLogoUrl } = require("../../functions/logo");
const config = require("../../config.json");

const PANEL_STORE_PATH = path.join(__dirname, "../../data/serverPanel.json");
const REFRESH_MINUTES = Math.max(
  1,
  Number(config.server && config.server.statsRefreshMinutes) || 10
);
const REFRESH_INTERVAL_MS = REFRESH_MINUTES * 60 * 1000;

let autoUpdateTimer = null;
let isRefreshing = false;

const formatNum = (num) => Number(num || 0).toLocaleString("id-ID");

function loadTrackedPanels() {
  try {
    if (fs.existsSync(PANEL_STORE_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(PANEL_STORE_PATH, "utf8"));
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (err) {
    console.error("[ServerPanel] Failed reading serverPanel.json:", err.message);
  }
  return [];
}

function saveTrackedPanels(list) {
  try {
    fs.mkdirSync(path.dirname(PANEL_STORE_PATH), { recursive: true });
    fs.writeFileSync(PANEL_STORE_PATH, JSON.stringify(list, null, 2), "utf8");
  } catch (err) {
    console.error("[ServerPanel] Failed saving serverPanel.json:", err.message);
  }
}

function registerServerPanelMessage(channelId, messageId) {
  if (!channelId || !messageId) return;
  const list = loadTrackedPanels().filter((entry) => entry.channelId !== channelId);
  list.push({ channelId, messageId });
  saveTrackedPanels(list);
}

function removeTrackedPanel(channelId, messageId) {
  const list = loadTrackedPanels().filter(
    (entry) => !(entry.channelId === channelId && entry.messageId === messageId)
  );
  saveTrackedPanels(list);
}

async function refreshAllServerPanels(client) {
  if (isRefreshing) return;
  const panels = loadTrackedPanels();
  if (!panels.length) return;

  isRefreshing = true;
  try {
    const serverStats = await fetchServerStats();
    const statsEmbed = createStatsEmbed(serverStats);
    const row = createButtons();

    for (const entry of panels) {
      try {
        const channel = await client.channels.fetch(entry.channelId);
        if (!channel || !channel.isTextBased()) {
          removeTrackedPanel(entry.channelId, entry.messageId);
          continue;
        }
        const message = await channel.messages.fetch(entry.messageId);
        await message.edit({ embeds: [statsEmbed], components: [row] });
      } catch (err) {
        if (err && (err.code === 10008 || err.code === 10003)) {
          console.log(
            `[ServerPanel] Removed deleted panel (${entry.channelId}/${entry.messageId})`
          );
          removeTrackedPanel(entry.channelId, entry.messageId);
        } else {
          console.error(
            `[ServerPanel] Failed updating panel ${entry.channelId}/${entry.messageId}:`,
            err.message
          );
        }
      }
    }
  } catch (err) {
    console.error("[ServerPanel] Error fetching stats for auto-refresh:", err.message);
  } finally {
    isRefreshing = false;
  }
}

function startServerPanelAutoUpdate(client) {
  if (autoUpdateTimer) clearInterval(autoUpdateTimer);
  console.log(
    `[ServerPanel] Auto-refresh active every ${REFRESH_MINUTES} minute(s).`
  );
  refreshAllServerPanels(client);
  autoUpdateTimer = setInterval(
    () => refreshAllServerPanels(client),
    REFRESH_INTERVAL_MS
  );
}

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

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    try {
      const serverStats = await fetchServerStats();
      const statsEmbed = createStatsEmbed(serverStats);
      const row = createButtons();

      const message = await interaction.channel.send({
        embeds: [statsEmbed],
        components: [row],
      });

      registerServerPanelMessage(interaction.channelId, message.id);

      await interaction.editReply({
        content: `**Server Panel** berhasil dipasang dan akan diperbarui otomatis setiap ${REFRESH_MINUTES} menit!`,
      });
    } catch (error) {
      console.error("[ERROR] Gagal menjalankan /serverpanel:", error);
      await interaction.editReply({
        content: "Terjadi kesalahan saat mengambil data dari database!",
      });
    }
  },

  fetchServerStats,
  createStatsEmbed,
  createButtons,
  registerServerPanelMessage,
  startServerPanelAutoUpdate,
};

function createStatsEmbed(stats) {
  const unixNow = Math.floor(Date.now() / 1000);
  const logo = getLogoUrl();

  const embed = new EmbedBuilder()
    .setAuthor({
      name: "GTA: Valen County • Control Center",
      iconURL: logo,
    })
    .setTitle("🌐 Server Statistics")
    .setColor("#5865F2")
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
      text: `GTA: Valen County • Auto-Refresh setiap ${REFRESH_MINUTES} Menit`,
      iconURL: logo,
    })
    .setTimestamp();

  if (logo) embed.setThumbnail(logo);
  return embed;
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
