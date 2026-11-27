// ============================================
// FILE: commands/moderation/urlbb.js
// Versi yt-dlp (yt-dlp & ffmpeg disiapkan otomatis oleh index.js)
// ============================================
const { SlashCommandBuilder, EmbedBuilder } = require("discord.js");
const { execFile } = require("child_process");
const axios = require("axios");
const fs = require("fs");
const path = require("path");
const FormData = require("form-data");

// Config (semua opsional, path di-set otomatis oleh index.js)
//   ytdlp_path    : path binary yt-dlp, default ./bin/yt-dlp
//   ffmpeg_path   : path binary ffmpeg, default ./bin/ffmpeg
//   ytdlp_cookies : path file cookies.txt (video age-restricted / bot check)
const config = require("../../config.json");

const IS_WIN = process.platform === "win32";
const BIN_DIR = path.join(__dirname, "../../bin");
const YTDLP_PATH = config.ytdlp_path || path.join(BIN_DIR, IS_WIN ? "yt-dlp.exe" : "yt-dlp");
const FFMPEG_LOCAL = config.ffmpeg_path || path.join(BIN_DIR, IS_WIN ? "ffmpeg.exe" : "ffmpeg");
const YTDLP_COOKIES = config.ytdlp_cookies || null;

const MAX_DURATION_SEC = 600; // maksimal 10 menit
const MAX_FILESIZE = "40M";

const TEMP_DIR = path.join(__dirname, "../../temp");
if (!fs.existsSync(TEMP_DIR)) fs.mkdirSync(TEMP_DIR, { recursive: true });

// ----------------------
// Tools (disiapkan index.js)
// ----------------------

let toolsReady = false;
if (global.__mediaToolsPromise) {
  global.__mediaToolsPromise.then(() => (toolsReady = true)).catch(() => { });
}

// Menunggu index.js selesai menyiapkan yt-dlp & ffmpeg.
// Return: { ffmpegPath } (null = pakai ffmpeg bawaan sistem)
async function getTools() {
  if (global.__mediaToolsPromise) return global.__mediaToolsPromise;
  return { ffmpegPath: fs.existsSync(FFMPEG_LOCAL) ? FFMPEG_LOCAL : null };
}

// ----------------------
// Command
// ----------------------

module.exports = {
  data: new SlashCommandBuilder()
    .setName("urlbb")
    .setDescription("Auto convert YouTube/Spotify/TikTok to audio URL for SAMP Boombox")
    .addStringOption((option) =>
      option.setName("url").setDescription("YouTube/Spotify/TikTok URL").setRequired(true)
    ),

  async execute(interaction) {
    const inputUrl = interaction.options.getString("url").trim();

    // Validasi URL + deteksi platform
    let parsed;
    try {
      parsed = new URL(inputUrl);
    } catch {
      parsed = null;
    }

    let platform = null;
    if (parsed && ["http:", "https:"].includes(parsed.protocol)) {
      const host = parsed.hostname.toLowerCase();
      if (host.endsWith("youtube.com") || host === "youtu.be") platform = "youtube";
      else if (host.endsWith("spotify.com")) platform = "spotify";
      else if (host.endsWith("tiktok.com")) platform = "tiktok";
    }

    if (!platform) {
      return interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(0xff0000)
            .setDescription("URL tidak valid. Gunakan YouTube, Spotify, atau TikTok URL."),
        ],
        ephemeral: true,
      });
    }

    if (platform === "spotify" && !parsed.pathname.includes("/track/")) {
      return interaction.reply({
        embeds: [
          new EmbedBuilder()
            .setColor(0xff0000)
            .setDescription("Untuk Spotify hanya link **track** yang didukung (bukan album/playlist)."),
        ],
        ephemeral: true,
      });
    }

    await interaction.deferReply();
    const timestamp = Date.now();
    const filePrefix = `audio_${timestamp}`;
    const tempFile = path.join(TEMP_DIR, `${filePrefix}.mp3`);

    try {
      // Pastikan yt-dlp & ffmpeg sudah siap (hanya menunggu kalau bot baru start)
      if (!toolsReady) {
        await interaction.editReply({
          embeds: [
            new EmbedBuilder()
              .setColor("#FFA500")
              .setTitle("Menyiapkan yt-dlp & ffmpeg...")
              .setDescription("Bot baru saja start, mohon tunggu sebentar.")
              .setTimestamp(),
          ],
        });
      }
      const { ffmpegPath } = await getTools();

      // Step 1: Download + convert ke mp3
      await interaction.editReply({
        embeds: [
          new EmbedBuilder()
            .setColor("#FFA500")
            .setTitle("Step 1/2: Downloading audio...")
            .setDescription(`Platform: **${platform.toUpperCase()}**`)
            .setTimestamp(),
        ],
      });

      let target = inputUrl;
      let spotifyInfo = null;

      if (platform === "spotify") {
        // Spotify tidak didukung yt-dlp (DRM), jadi cari lagunya di YouTube
        spotifyInfo = await getSpotifyInfo(inputUrl);
        target = `ytsearch1:${spotifyInfo.artist ? spotifyInfo.artist + " - " : ""}${spotifyInfo.title}`;
        console.log("[URLBB] Spotify -> search:", target);
      }

      const info = await downloadAudio(target, filePrefix, ffmpegPath);

      if (!fs.existsSync(tempFile) || fs.statSync(tempFile).size === 0) {
        throw new Error("File audio kosong atau gagal didownload");
      }

      const fileSize = fs.statSync(tempFile).size;
      console.log("[URLBB] Audio file size:", fileSize, "bytes");

      let title = info.title || "Audio";
      let thumbnail = info.thumbnail || null;
      let sourceUrl = info.webpage_url || inputUrl;

      if (spotifyInfo) {
        title = spotifyInfo.artist ? `${spotifyInfo.artist} - ${spotifyInfo.title}` : spotifyInfo.title;
        thumbnail = spotifyInfo.image || thumbnail;
        sourceUrl = inputUrl;
      }

      // Step 2: Upload
      await interaction.editReply({
        embeds: [
          new EmbedBuilder()
            .setColor("#FFA500")
            .setTitle("Step 2/2: Uploading audio...")
            .setDescription(`**Title:** ${title.substring(0, 200)}`)
            .setTimestamp(),
        ],
      });

      const uploadUrl = await uploadFallback(tempFile);
      if (!uploadUrl) throw new Error("Upload gagal ke semua service");

      const embedSuccess = new EmbedBuilder()
        .setColor("#00FF00")
        .setTitle("SAMP Boombox URL Ready!")
        .setDescription(`Audio berhasil diupload dari ${platform.toUpperCase()}!`)
        .addFields(
          { name: "Title", value: title.substring(0, 256), inline: false },
          { name: "Source", value: `[Open ${platform.toUpperCase()}](${sourceUrl})`, inline: false },
          { name: "File Size", value: `${(fileSize / 1024 / 1024).toFixed(2)} MB`, inline: true },
          {
            name: "Audio URL",
            value: uploadUrl.length > 1000 ? "Check message below" : `${uploadUrl}`,
            inline: false,
          },
          { name: "How to Use in SAMP", value: "```/setbb > custom url [paste URL above]```", inline: false }
        )
        .setFooter({ text: "GTA: Valen County" })
        .setTimestamp();

      if (thumbnail) embedSuccess.setThumbnail(thumbnail);

      await interaction.editReply({ embeds: [embedSuccess] });
    } catch (err) {
      console.error("[URLBB Error]", err);

      await interaction.editReply({
        embeds: [
          new EmbedBuilder()
            .setColor(0xff0000)
            .setTitle("Gagal Mendapatkan Audio URL")
            .setDescription(
              `Terjadi kesalahan: ${String(err.message).substring(0, 500)}\n\n**Kemungkinan penyebab:**\n- Content age-restricted, private, atau region-locked\n- Durasi lebih dari ${MAX_DURATION_SEC / 60} menit atau file terlalu besar\n- yt-dlp / ffmpeg gagal diunduh saat bot start (cek log konsol)`
            ),
        ],
      });
    } finally {
      cleanupTemp(filePrefix);
    }
  },
};

// ----------------------
// yt-dlp
// ----------------------

function runYtDlp(args) {
  return new Promise((resolve, reject) => {
    execFile(
      YTDLP_PATH,
      args,
      { timeout: 5 * 60 * 1000, maxBuffer: 20 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          if (error.code === "ENOENT") {
            return reject(new Error(`yt-dlp tidak ditemukan (path: ${YTDLP_PATH})`));
          }
          const lastLine = String(stderr || error.message).trim().split("\n").pop();
          return reject(new Error(lastLine));
        }
        resolve(stdout);
      }
    );
  });
}

async function downloadAudio(target, filePrefix, ffmpegPath) {
  const args = [
    "-f", "bestaudio/best",
    "-x",
    "--audio-format", "mp3",
    "--audio-quality", "5",
    "--js-runtimes", `node:${process.execPath}`,
    "--remote-components", "ejs:github",
    "--no-playlist",
    "--no-warnings",
    "--max-filesize", MAX_FILESIZE,
    "--match-filter", `duration<=${MAX_DURATION_SEC}`,
    "--print-json",
    "-o", path.join(TEMP_DIR, `${filePrefix}.%(ext)s`),
  ];

  if (ffmpegPath) args.push("--ffmpeg-location", ffmpegPath);

  const defaultCookies = path.join(__dirname, "../../cookies.txt");
  const cookiePath = YTDLP_COOKIES || (fs.existsSync(defaultCookies) ? defaultCookies : null);
  if (cookiePath && fs.existsSync(cookiePath)) {
    args.push("--cookies", cookiePath);
  }

  args.push(target);

  console.log("[URLBB] yt-dlp target:", target);
  const stdout = await runYtDlp(args);

  // --print-json mencetak satu baris JSON per video; ambil yang terakhir
  const lines = stdout.trim().split("\n").filter(Boolean);
  if (!lines.length) {
    throw new Error("Tidak ada hasil (kemungkinan durasi terlalu panjang atau file terlalu besar)");
  }

  try {
    return JSON.parse(lines[lines.length - 1]);
  } catch {
    return {};
  }
}

// ----------------------
// Spotify (ambil judul + artis, lalu dicari di YouTube)
// ----------------------

function decodeHtml(str) {
  return String(str || "")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .trim();
}

async function getSpotifyInfo(url) {
  const cleanUrl = url.split("?")[0];
  let title = null;
  let artist = null;
  let image = null;

  try {
    const res = await axios.get(cleanUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        "Accept-Language": "en-US,en;q=0.9",
      },
      timeout: 30000,
    });
    const html = String(res.data);

    title = decodeHtml((html.match(/<meta property="og:title" content="([^"]*)"/i) || [])[1]);
    const desc = decodeHtml((html.match(/<meta property="og:description" content="([^"]*)"/i) || [])[1]);
    image = (html.match(/<meta property="og:image" content="([^"]*)"/i) || [])[1] || null;

    // og:description biasanya: "Artis · Judul · Song · 2020"
    if (desc && desc.includes("·")) artist = desc.split("·")[0].trim();
  } catch (err) {
    console.error("[URLBB] Spotify page error:", err.message);
  }

  // Fallback ke oEmbed kalau halaman gagal dibaca
  if (!title) {
    try {
      const res = await axios.get("https://open.spotify.com/oembed", {
        params: { url: cleanUrl },
        timeout: 30000,
      });
      title = res.data?.title;
      image = image || res.data?.thumbnail_url || null;
    } catch (err) {
      console.error("[URLBB] Spotify oEmbed error:", err.message);
    }
  }

  if (!title) throw new Error("Gagal membaca info lagu dari Spotify");

  return { title, artist, image };
}

// ----------------------
// Helper Functions
// ----------------------

function cleanupTemp(filePrefix) {
  try {
    for (const f of fs.readdirSync(TEMP_DIR)) {
      if (f.startsWith(filePrefix)) fs.unlinkSync(path.join(TEMP_DIR, f));
    }
  } catch (err) {
    console.error("[URLBB] Cleanup error:", err.message);
  }
}

async function uploadFallback(filePath) {
  console.log("[URLBB] Trying file uploaders...");

  const uploaders = [
    // Top4Top - Primary uploader
    async () => {
      try {
        console.log("[URLBB] Trying Top4Top...");
        const form = new FormData();
        form.append("file_1_", fs.createReadStream(filePath));
        form.append("submitr", "[ رفع الملفات ]");

        const res = await axios.post("https://top4top.io/index.php", form, {
          headers: {
            ...form.getHeaders(),
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
          },
          timeout: 180000,
          maxBodyLength: Infinity,
          maxContentLength: Infinity,
        });

        console.log("[URLBB] Top4Top response length:", res.data.length);

        const urlMatch = res.data.match(/https?:\/\/[a-z0-9]+\.top4top\.io\/[^\s"'<>]+/i);
        if (urlMatch && urlMatch[0]) {
          console.log("[URLBB] Top4Top success:", urlMatch[0]);
          return urlMatch[0];
        }

        const altMatch = res.data.match(/https?:\/\/top4top\.io\/downloadf-[^\s"'<>]+/i);
        if (altMatch && altMatch[0]) {
          console.log("[URLBB] Top4Top success (alt):", altMatch[0]);
          return altMatch[0];
        }

        console.log("[URLBB] Top4Top: No URL found in response");
      } catch (err) {
        console.error("[URLBB] Top4Top failed:", err.message);
      }
      return null;
    },

    // Catbox.moe - Backup
    async () => {
      try {
        console.log("[URLBB] Trying Catbox...");
        const form = new FormData();
        form.append("reqtype", "fileupload");
        form.append("fileToUpload", fs.createReadStream(filePath));
        const res = await axios.post("https://catbox.moe/user/api.php", form, {
          headers: { ...form.getHeaders() },
          timeout: 180000,
          maxBodyLength: Infinity,
        });
        if (res.data && typeof res.data === "string" && res.data.includes("https://")) {
          console.log("[URLBB] Catbox success:", res.data.trim());
          return res.data.trim();
        }
      } catch (err) {
        console.error("[URLBB] Catbox failed:", err.message);
      }
      return null;
    },

    // File.io - Backup 2
    async () => {
      try {
        console.log("[URLBB] Trying File.io...");
        const form = new FormData();
        form.append("file", fs.createReadStream(filePath));
        const res = await axios.post("https://file.io", form, {
          headers: { ...form.getHeaders() },
          timeout: 180000,
          maxBodyLength: Infinity,
        });
        if (res.data?.success && res.data?.link) {
          console.log("[URLBB] File.io success:", res.data.link);
          return res.data.link;
        }
      } catch (err) {
        console.error("[URLBB] File.io failed:", err.message);
      }
      return null;
    },

    // Uguu.se - Backup 3
    async () => {
      try {
        console.log("[URLBB] Trying Uguu.se...");
        const form = new FormData();
        form.append("files[]", fs.createReadStream(filePath));
        const res = await axios.post("https://uguu.se/upload", form, {
          headers: { ...form.getHeaders() },
          timeout: 180000,
          maxBodyLength: Infinity,
        });
        if (res.data?.success && res.data?.files?.[0]?.url) {
          console.log("[URLBB] Uguu.se success:", res.data.files[0].url);
          return res.data.files[0].url;
        }
      } catch (err) {
        console.error("[URLBB] Uguu.se failed:", err.message);
      }
      return null;
    },
  ];

  for (const uploader of uploaders) {
    const url = await uploader();
    if (url) return url;
  }

  console.error("[URLBB] All uploaders failed");
  return null;
}