// ============================================
// FILE: functions/boomboxConverter.js
// Shared YouTube/Spotify/TikTok -> MP3 (ffmpeg + yt-dlp) converter
// Used by Express API (/boombox/*) for SA-MP Boombox
// ============================================
const { execFile } = require("child_process");
const crypto = require("crypto");
const axios = require("axios");
const fs = require("fs");
const path = require("path");
const FormData = require("form-data");
const config = require("../config.json");

const IS_WIN = process.platform === "win32";
const BIN_DIR = path.join(__dirname, "../bin");
const CACHE_DIR = path.join(__dirname, "../temp/boombox");

const MAX_DURATION_SEC = (config.boombox && Number(config.boombox.maxDurationSec)) || 600; // 10 minutes
const MAX_FILESIZE = (config.boombox && config.boombox.maxFilesize) || "40M";
const CACHE_TTL_MS = ((config.boombox && Number(config.boombox.cacheTtlMinutes)) || 120) * 60 * 1000;
const MAX_CACHE_FILES = (config.boombox && Number(config.boombox.maxCacheFiles)) || 50;
const JOB_TTL_MS = 10 * 60 * 1000; // keep job status 10 minutes

if (!fs.existsSync(CACHE_DIR)) {
  fs.mkdirSync(CACHE_DIR, { recursive: true });
}

// Track active jobs & cached metadata
// jobs: Map<jobId, { id, key, status: 'pending'|'ready'|'error', url, title, filename, error, createdAt, updatedAt, promise }>
const jobs = new Map();
// inFlightByKey: Map<cacheKey, jobId>
const inFlightByKey = new Map();
// titleCache: Map<cacheKey, { title, uploadedUrl, updatedAt }>
const metaCache = new Map();

function getYtDlpPath() {
  return config.ytdlp_path || path.join(BIN_DIR, IS_WIN ? "yt-dlp.exe" : "yt-dlp");
}

function getFfmpegLocalPath() {
  return config.ffmpeg_path || path.join(BIN_DIR, IS_WIN ? "ffmpeg.exe" : "ffmpeg");
}

function getCookiesPath() {
  const configured = config.ytdlp_cookies || (config.boombox && config.boombox.cookiesPath) || null;
  if (configured) {
    return path.isAbsolute(configured) ? configured : path.resolve(__dirname, "..", configured);
  }
  const defaultCookies = path.join(__dirname, "../cookies.txt");
  return fs.existsSync(defaultCookies) ? defaultCookies : null;
}

async function getTools() {
  if (global.__mediaToolsPromise) {
    return global.__mediaToolsPromise;
  }
  const localFfmpeg = getFfmpegLocalPath();
  return { ffmpegPath: fs.existsSync(localFfmpeg) ? localFfmpeg : null };
}

function sanitizeTitle(rawTitle) {
  const cleaned = String(rawTitle || "YouTube Audio")
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[^\x20-\x7E]/g, " ")
    .replace(/[\r\n\t|]+/g, " ")
    .replace(/\{[0-9a-fA-F]{6}\}/g, "") // strip SA-MP color embeds
    .replace(/[{}]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return (cleaned || "YouTube Audio").slice(0, 60);
}

function extractYouTubeId(rawUrl) {
  const input = String(rawUrl || "").trim();
  if (!input) return null;

  if (/^yt:[A-Za-z0-9_-]{11}$/i.test(input)) {
    return input.slice(3);
  }

  let parsed;
  try {
    parsed = new URL(input);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (host === "youtu.be") {
    const id = parsed.pathname.replace(/^\/+/, "").split("/")[0];
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null;
  }

  if (host === "youtube.com" || host.endsWith(".youtube.com") || host.endsWith("youtube-nocookie.com")) {
    const v = parsed.searchParams.get("v");
    if (v && /^[A-Za-z0-9_-]{11}$/.test(v)) return v;

    const match = parsed.pathname.match(/^\/(?:shorts|embed|live|v)\/([A-Za-z0-9_-]{11})/i);
    if (match) return match[1];
  }

  return null;
}

function parseInputUrl(rawUrl) {
  const input = String(rawUrl || "").trim();
  if (!input) return null;

  const ytId = extractYouTubeId(input);
  if (ytId) {
    return {
      platform: "youtube",
      ytId,
      normalizedUrl: `https://www.youtube.com/watch?v=${ytId}`,
      cacheKey: `yt_${ytId}`,
    };
  }

  let parsed;
  try {
    parsed = new URL(input);
  } catch {
    return null;
  }

  if (!["http:", "https:"].includes(parsed.protocol)) return null;

  const host = parsed.hostname.toLowerCase();
  if (host === "spotify.com" || host.endsWith(".spotify.com")) {
    if (!parsed.pathname.includes("/track/")) {
      return { error: "Only Spotify track links are supported." };
    }
    const cleanUrl = input.split("?")[0];
    const hash = crypto.createHash("sha1").update(cleanUrl).digest("hex").slice(0, 12);
    return {
      platform: "spotify",
      normalizedUrl: cleanUrl,
      cacheKey: `sp_${hash}`,
    };
  }

  if (host === "tiktok.com" || host.endsWith(".tiktok.com")) {
    const hash = crypto.createHash("sha1").update(input).digest("hex").slice(0, 12);
    return {
      platform: "tiktok",
      normalizedUrl: input,
      cacheKey: `tt_${hash}`,
    };
  }

  return null;
}

function runYtDlp(args) {
  const ytdlpPath = getYtDlpPath();
  return new Promise((resolve, reject) => {
    execFile(
      ytdlpPath,
      args,
      { timeout: 5 * 60 * 1000, maxBuffer: 20 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          if (stderr && String(stderr).trim()) {
            console.error("[BoomboxAPI] yt-dlp stderr:\n" + String(stderr).trim());
          }
          if (error.code === "ENOENT") {
            return reject(new Error(`yt-dlp not found (${ytdlpPath})`));
          }
          const errLines = String(stderr || error.message)
            .trim()
            .split("\n")
            .map((l) => l.trim())
            .filter(Boolean);
          const lastLine = errLines[errLines.length - 1] || error.message;
          return reject(new Error(lastLine));
        }
        resolve(stdout);
      }
    );
  });
}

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

  try {
    const res = await axios.get(cleanUrl, {
      headers: {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36",
        "Accept-Language": "en-US,en;q=0.9",
      },
      timeout: 20000,
    });
    const html = String(res.data);
    title = decodeHtml((html.match(/<meta property="og:title" content="([^"]*)"/i) || [])[1]);
    const desc = decodeHtml((html.match(/<meta property="og:description" content="([^"]*)"/i) || [])[1]);
    if (desc && desc.includes("·")) artist = desc.split("·")[0].trim();
  } catch (err) {
    console.error("[BoomboxAPI] Spotify page error:", err.message);
  }

  if (!title) {
    try {
      const res = await axios.get("https://open.spotify.com/oembed", {
        params: { url: cleanUrl },
        timeout: 20000,
      });
      title = res.data?.title || null;
    } catch (err) {
      console.error("[BoomboxAPI] Spotify oEmbed error:", err.message);
    }
  }

  if (!title) throw new Error("Failed to read Spotify track metadata");
  return { title, artist };
}

async function downloadToMp3(target, cacheKey, ffmpegPath) {
  const tmpPrefix = `${cacheKey}_${Date.now()}`;
  const tmpOutTemplate = path.join(CACHE_DIR, `${tmpPrefix}.%(ext)s`);
  const tmpMp3Path = path.join(CACHE_DIR, `${tmpPrefix}.mp3`);
  const finalMp3Path = path.join(CACHE_DIR, `${cacheKey}.mp3`);

  const nodeMajor = parseInt(String(process.versions.node || "0").split(".")[0], 10);
  if (nodeMajor > 0 && nodeMajor < 20) {
    console.warn(`[BoomboxAPI] WARNING: Node.js ${process.version} terdeteksi. yt-dlp membutuhkan Node.js >= 20 (atau Deno >= 2) untuk YouTube!`);
  }

  const args = [
    "-f", `bestaudio[filesize<=${MAX_FILESIZE}]/bestaudio/best`,
    "-x",
    "--audio-format", "mp3",
    "--audio-quality", "128K",
    "--js-runtimes", `node:${process.execPath}`,
    "--remote-components", "ejs:github",
    "--no-playlist",
    "--match-filter", `duration<=${MAX_DURATION_SEC}`,
    "--print-json",
    "-o", tmpOutTemplate,
  ];

  if (ffmpegPath) {
    args.push("--ffmpeg-location", ffmpegPath);
  }

  const cookies = getCookiesPath();
  if (cookies && fs.existsSync(cookies)) {
    console.log(`[BoomboxAPI] Using cookies: ${cookies}`);
    args.push("--cookies", cookies);
  }

  args.push(target);

  try {
    console.log(`[BoomboxAPI] Converting via yt-dlp + ffmpeg: ${target}`);
    const stdout = await runYtDlp(args);

    if (!fs.existsSync(tmpMp3Path) || fs.statSync(tmpMp3Path).size === 0) {
      throw new Error("Audio file empty or exceeds duration/size limit");
    }

    fs.renameSync(tmpMp3Path, finalMp3Path);

    let info = {};
    const lines = stdout.trim().split("\n").filter(Boolean);
    if (lines.length) {
      try {
        info = JSON.parse(lines[lines.length - 1]);
      } catch {
        info = {};
      }
    }

    return { filePath: finalMp3Path, filename: `${cacheKey}.mp3`, info };
  } finally {
    // Clean any leftover temp files for this prefix
    try {
      for (const f of fs.readdirSync(CACHE_DIR)) {
        if (f.startsWith(`${tmpPrefix}.`)) {
          fs.unlinkSync(path.join(CACHE_DIR, f));
        }
      }
    } catch { }
  }
}

async function uploadFallback(filePath) {
  const uploaders = [
    async () => {
      try {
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
        const urlMatch = String(res.data).match(/https?:\/\/[a-z0-9]+\.top4top\.io\/[^\s"'<>]+/i);
        if (urlMatch && urlMatch[0]) return urlMatch[0];
        const altMatch = String(res.data).match(/https?:\/\/top4top\.io\/downloadf-[^\s"'<>]+/i);
        if (altMatch && altMatch[0]) return altMatch[0];
      } catch (err) {
        console.error("[BoomboxAPI] Top4Top upload failed:", err.message);
      }
      return null;
    },
    async () => {
      try {
        const form = new FormData();
        form.append("reqtype", "fileupload");
        form.append("fileToUpload", fs.createReadStream(filePath));
        const res = await axios.post("https://catbox.moe/user/api.php", form, {
          headers: { ...form.getHeaders() },
          timeout: 180000,
          maxBodyLength: Infinity,
        });
        if (res.data && typeof res.data === "string" && res.data.includes("https://")) {
          return res.data.trim();
        }
      } catch (err) {
        console.error("[BoomboxAPI] Catbox upload failed:", err.message);
      }
      return null;
    },
    async () => {
      try {
        const form = new FormData();
        form.append("files[]", fs.createReadStream(filePath));
        const res = await axios.post("https://uguu.se/upload", form, {
          headers: { ...form.getHeaders() },
          timeout: 180000,
          maxBodyLength: Infinity,
        });
        if (res.data?.success && res.data?.files?.[0]?.url) {
          return res.data.files[0].url;
        }
      } catch (err) {
        console.error("[BoomboxAPI] Uguu upload failed:", err.message);
      }
      return null;
    },
  ];

  for (const uploader of uploaders) {
    const url = await uploader();
    if (url) return url;
  }
  return null;
}

function cleanupCache() {
  const now = Date.now();

  // Prune expired job statuses
  for (const [jobId, job] of jobs.entries()) {
    if (job.status !== "pending" && now - job.updatedAt > JOB_TTL_MS) {
      jobs.delete(jobId);
    }
  }

  // Prune cached mp3 files by TTL and max count
  try {
    const entries = fs
      .readdirSync(CACHE_DIR)
      .filter((f) => f.endsWith(".mp3") && !/_\d+\.mp3$/.test(f))
      .map((f) => {
        const fullPath = path.join(CACHE_DIR, f);
        const stat = fs.statSync(fullPath);
        return { name: f, fullPath, mtimeMs: stat.mtimeMs };
      })
      .sort((a, b) => b.mtimeMs - a.mtimeMs);

    entries.forEach((entry, idx) => {
      const expired = now - entry.mtimeMs > CACHE_TTL_MS;
      const overLimit = idx >= MAX_CACHE_FILES;
      if (expired || overLimit) {
        try {
          fs.unlinkSync(entry.fullPath);
          const key = entry.name.replace(/\.mp3$/, "");
          metaCache.delete(key);
        } catch { }
      }
    });
  } catch (err) {
    console.error("[BoomboxAPI] Cache cleanup error:", err.message);
  }
}

setInterval(cleanupCache, 15 * 60 * 1000).unref();

function buildLocalStreamUrl(baseUrl, filename) {
  const configured = config.boombox && config.boombox.publicUrl ? String(config.boombox.publicUrl).replace(/\/+$/, "") : "";
  const root = configured || String(baseUrl || "").replace(/\/+$/, "");
  return `${root}/boombox/audio/${filename}`;
}

function getDeliveryMode() {
  const mode = config.boombox && config.boombox.mode ? String(config.boombox.mode).toLowerCase() : "local";
  return mode === "upload" ? "upload" : "local";
}

function startConvertJob(rawUrl, baseUrl) {
  const parsed = parseInputUrl(rawUrl);
  if (!parsed) {
    return { error: "Invalid URL. Use a valid YouTube, Spotify track, or TikTok link." };
  }
  if (parsed.error) {
    return { error: parsed.error };
  }

  const { platform, normalizedUrl, cacheKey, ytId } = parsed;
  const filename = `${cacheKey}.mp3`;
  const finalMp3Path = path.join(CACHE_DIR, filename);
  const mode = getDeliveryMode();

  // Instant cache hit
  const existingMeta = metaCache.get(cacheKey);
  if (mode === "local" && fs.existsSync(finalMp3Path) && fs.statSync(finalMp3Path).size > 0) {
    try {
      const now = new Date();
      fs.utimesSync(finalMp3Path, now, now);
    } catch { }
    const streamUrl = buildLocalStreamUrl(baseUrl, filename);
    const title = sanitizeTitle(existingMeta?.title || (ytId ? `YouTube (${ytId})` : "Boombox Audio"));
    return {
      status: "ready",
      cached: true,
      url: streamUrl,
      title,
      filename,
    };
  }

  if (mode === "upload" && existingMeta?.uploadedUrl) {
    return {
      status: "ready",
      cached: true,
      url: existingMeta.uploadedUrl,
      title: sanitizeTitle(existingMeta.title),
      filename,
    };
  }

  // Deduplicate concurrent conversion of the same track
  const activeJobId = inFlightByKey.get(cacheKey);
  if (activeJobId && jobs.has(activeJobId)) {
    return { job: jobs.get(activeJobId) };
  }

  const jobId = crypto.randomBytes(6).toString("hex");
  const job = {
    id: jobId,
    key: cacheKey,
    status: "pending",
    url: null,
    title: null,
    filename,
    error: null,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    promise: null,
  };

  jobs.set(jobId, job);
  inFlightByKey.set(cacheKey, jobId);

  job.promise = (async () => {
    try {
      const { ffmpegPath } = await getTools();

      let target = normalizedUrl;
      let spotifyInfo = null;
      if (platform === "spotify") {
        spotifyInfo = await getSpotifyInfo(normalizedUrl);
        target = `ytsearch1:${spotifyInfo.artist ? spotifyInfo.artist + " - " : ""}${spotifyInfo.title}`;
      }

      const { filePath, info } = await downloadToMp3(target, cacheKey, ffmpegPath);

      let title = info.title || (ytId ? `YouTube (${ytId})` : "Boombox Audio");
      if (spotifyInfo) {
        title = spotifyInfo.artist ? `${spotifyInfo.artist} - ${spotifyInfo.title}` : spotifyInfo.title;
      }
      title = sanitizeTitle(title);

      let finalUrl;
      if (mode === "upload") {
        const uploaded = await uploadFallback(filePath);
        if (!uploaded) {
          throw new Error("Upload failed on all audio hosts");
        }
        finalUrl = uploaded;
        metaCache.set(cacheKey, { title, uploadedUrl: uploaded, updatedAt: Date.now() });
        try {
          fs.unlinkSync(filePath);
        } catch { }
      } else {
        finalUrl = buildLocalStreamUrl(baseUrl, filename);
        metaCache.set(cacheKey, { title, uploadedUrl: null, updatedAt: Date.now() });
      }

      job.status = "ready";
      job.url = finalUrl;
      job.title = title;
      job.updatedAt = Date.now();
      console.log(`[BoomboxAPI] Ready (${cacheKey}): ${title} -> ${finalUrl}`);

      cleanupCache();
      return job;
    } catch (err) {
      console.error(`[BoomboxAPI] Convert error (${cacheKey}):`, err.message);
      job.status = "error";
      job.error = sanitizeTitle(err.message || "Conversion failed");
      job.updatedAt = Date.now();
      return job;
    } finally {
      inFlightByKey.delete(cacheKey);
    }
  })();

  return { job };
}

function getJob(jobId) {
  return jobs.get(String(jobId || "").trim()) || null;
}

function getAudioFilePath(filename) {
  if (!/^[a-zA-Z0-9_-]+\.mp3$/.test(filename)) return null;
  const fullPath = path.join(CACHE_DIR, filename);
  if (!fs.existsSync(fullPath)) return null;
  try {
    const now = new Date();
    fs.utimesSync(fullPath, now, now);
  } catch { }
  return fullPath;
}

function getStats() {
  let cachedFiles = 0;
  try {
    cachedFiles = fs.readdirSync(CACHE_DIR).filter((f) => f.endsWith(".mp3") && !/_\d+\.mp3$/.test(f)).length;
  } catch { }
  return {
    mode: getDeliveryMode(),
    cachedFiles,
    activeJobs: inFlightByKey.size,
  };
}

module.exports = {
  startConvertJob,
  getJob,
  getAudioFilePath,
  getStats,
  parseInputUrl,
  sanitizeTitle,
};
