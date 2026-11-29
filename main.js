const { Client, GatewayIntentBits, Collection } = require("discord.js");
const fs = require("fs");
const path = require("path");
const zlib = require("zlib");
const { execFile } = require("child_process");
const { pipeline } = require("stream/promises");
const express = require("express");
const axios = require("axios");
const config = require("./config.json");
const deployCommands = require("./functions/deploy-commands");
const { initStickySystem } = require("./sticky");

// ── AUTO DOWNLOAD YT-DLP & FFMPEG ──
// Kalau yt-dlp / ffmpeg belum ada, otomatis diunduh saat bot start.
// Path bisa diatur lewat "ytdlp_path" dan "ffmpeg_path" di config.json,
// default: ./bin/yt-dlp dan ./bin/ffmpeg
const IS_WIN = process.platform === "win32";
const PLATFORM_KEY = `${process.platform}-${process.arch}`;

const YTDLP_ASSETS = {
  "linux-x64": "yt-dlp_linux",
  "linux-arm64": "yt-dlp_linux_aarch64",
  "linux-arm": "yt-dlp_linux_armv7l",
  "win32-x64": "yt-dlp.exe",
  "darwin-x64": "yt-dlp_macos",
  "darwin-arm64": "yt-dlp_macos",
};

// Binary ffmpeg statis (format .gz) dari rilis ffmpeg-static
const FFMPEG_BASE_URL = "https://github.com/eugeneware/ffmpeg-static/releases/download/b6.0/";
const FFMPEG_ASSETS = {
  "linux-x64": "ffmpeg-linux-x64.gz",
  "linux-arm64": "ffmpeg-linux-arm64.gz",
  "linux-arm": "ffmpeg-linux-arm.gz",
  "linux-ia32": "ffmpeg-linux-ia32.gz",
  "win32-x64": "ffmpeg-win32-x64.gz",
  "darwin-x64": "ffmpeg-darwin-x64.gz",
  "darwin-arm64": "ffmpeg-darwin-arm64.gz",
};

const BIN_DIR = path.join(__dirname, "bin");
const YTDLP_TARGET = config.ytdlp_path || path.join(BIN_DIR, IS_WIN ? "yt-dlp.exe" : "yt-dlp");
const FFMPEG_TARGET = config.ffmpeg_path || path.join(BIN_DIR, IS_WIN ? "ffmpeg.exe" : "ffmpeg");

// Set sekarang (sebelum command di-load) supaya urlbb.js membaca path yang sama
config.ytdlp_path = YTDLP_TARGET;
config.ffmpeg_path = FFMPEG_TARGET;

function fileOk(p) {
  try {
    return fs.existsSync(p) && fs.statSync(p).size > 0;
  } catch {
    return false;
  }
}

function canRun(cmd) {
  return new Promise((resolve) => {
    execFile(cmd, ["-version"], { timeout: 10000 }, (err) => resolve(!err));
  });
}

async function downloadBinary(url, dest, gunzip) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  const tmp = `${dest}.${process.pid}.${Date.now()}.tmp`;

  try {
    const res = await axios.get(url, {
      responseType: "stream",
      timeout: 180000,
      maxRedirects: 5,
    });

    const streams = [res.data];
    if (gunzip) streams.push(zlib.createGunzip());
    streams.push(fs.createWriteStream(tmp));
    await pipeline(...streams);

    if (!fileOk(tmp)) throw new Error("File hasil unduhan kosong");

    fs.renameSync(tmp, dest);
    fs.chmodSync(dest, 0o755);
  } catch (err) {
    try {
      fs.unlinkSync(tmp);
    } catch { }
    throw err;
  }
}

async function ensureYtDlp() {
  console.log(`[Tools] Node.js version: ${process.version} (${process.execPath})`);
  if (fileOk(YTDLP_TARGET)) {
    console.log(`[yt-dlp] Sudah ada: ${YTDLP_TARGET}, memeriksa update...`);
    await new Promise((resolve) => {
      execFile(YTDLP_TARGET, ["-U"], { timeout: 60000 }, (err, stdout, stderr) => {
        const out = String(stdout || stderr || "").trim().split("\n").pop();
        if (err) console.log(`[yt-dlp] Skip auto-update: ${out || err.message}`);
        else if (out) console.log(`[yt-dlp] ${out}`);
        resolve();
      });
    });
    await new Promise((resolve) => {
      execFile(YTDLP_TARGET, ["--version"], { timeout: 10000 }, (err, stdout) => {
        if (!err && stdout) console.log(`[yt-dlp] Version: ${String(stdout).trim()}`);
        resolve();
      });
    });
    return;
  }

  const asset = YTDLP_ASSETS[PLATFORM_KEY];
  if (!asset) throw new Error(`Platform ${PLATFORM_KEY} tidak didukung untuk auto download yt-dlp`);

  console.log(`[yt-dlp] Tidak ditemukan, mengunduh ${asset}...`);
  await downloadBinary(
    `https://github.com/yt-dlp/yt-dlp/releases/latest/download/${asset}`,
    YTDLP_TARGET,
    false
  );
  console.log(`[yt-dlp] Berhasil diunduh: ${YTDLP_TARGET}`);
}

// Return: path ffmpeg, atau null kalau ffmpeg sudah ada di PATH sistem
async function ensureFfmpeg() {
  if (fileOk(FFMPEG_TARGET)) {
    console.log(`[ffmpeg] Sudah ada: ${FFMPEG_TARGET}`);
    return FFMPEG_TARGET;
  }

  if (await canRun("ffmpeg")) {
    console.log("[ffmpeg] Memakai ffmpeg bawaan sistem");
    return null;
  }

  try {
    const staticPath = require("ffmpeg-static");
    if (staticPath && fileOk(staticPath)) {
      console.log("[ffmpeg] Memakai ffmpeg-static");
      return staticPath;
    }
  } catch { }

  let url = config.ffmpeg_download_url;
  if (!url) {
    const asset = FFMPEG_ASSETS[PLATFORM_KEY];
    if (!asset) throw new Error(`Platform ${PLATFORM_KEY} tidak didukung untuk auto download ffmpeg`);
    url = FFMPEG_BASE_URL + asset;
  }

  console.log(`[ffmpeg] Tidak ditemukan, mengunduh: ${url}`);
  await downloadBinary(url, FFMPEG_TARGET, true);
  console.log(`[ffmpeg] Berhasil diunduh: ${FFMPEG_TARGET}`);
  return FFMPEG_TARGET;
}

async function ensureMediaTools() {
  await ensureYtDlp();
  const ffmpegPath = await ensureFfmpeg();
  return { ffmpegPath };
}

// Dibagikan ke urlbb.js lewat global supaya tidak mengunduh dua kali
const mediaToolsPromise = ensureMediaTools();
mediaToolsPromise.catch((err) => {
  console.error("[Tools] Gagal menyiapkan yt-dlp/ffmpeg:", err.message);
  global.__mediaToolsPromise = null;
});
global.__mediaToolsPromise = mediaToolsPromise;

const boomboxConverter = require("./functions/boomboxConverter");
const { getLogoUrl } = require("./functions/logo");
const { registerWebPortal } = require("./functions/webPortal");

process.on("unhandledRejection", (reason) => {
  console.error("[Process] Unhandled Rejection:", reason);
});
process.on("uncaughtException", (err) => {
  console.error("[Process] Uncaught Exception:", err);
});

// ── WEB SERVER ──
const app = express();
const PORT = process.env.SERVER_PORT || process.env.PORT || (config.boombox && config.boombox.port) || 7779;
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Serve SA-MP 0.3.DL / open.mp artwork (.dff / .txd) with strict binary headers (no tuxedo MIME, no keep-alive stall)
app.all("/models/:filename", (req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD") return next();
  const safeName = path.basename(req.params.filename);
  const filePath = path.join(__dirname, "public", "models", safeName);
  if (!fs.existsSync(filePath)) return res.status(404).end();
  const stat = fs.statSync(filePath);
  res.writeHead(200, {
    "Content-Type": "application/octet-stream",
    "Content-Length": stat.size,
    "Cache-Control": "no-transform",
    "Connection": "close",
  });
  if (req.method === "HEAD") return res.end();
  fs.createReadStream(filePath).pipe(res);
});

app.use(express.static(path.join(__dirname, "public")));
app.get("/", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});
app.get("/forum", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "forum.html"));
});
app.get("/ucp", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "ucp.html"));
});
app.get("/account", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "account.html"));
});
app.get("/portal", (req, res) => {
  res.redirect("/forum");
});

// ── BOOMBOX YOUTUBE -> MP3 API (yt-dlp + ffmpeg) ──
function extractBoomboxUrlFromReq(req) {
  if (req.query && typeof req.query.url === "string" && req.query.url.trim()) {
    return req.query.url.trim();
  }
  if (typeof req.body === "string") {
    try {
      const parsed = JSON.parse(req.body);
      if (parsed && typeof parsed.url === "string") return parsed.url.trim();
    } catch { }
    const params = new URLSearchParams(req.body);
    if (params.get("url")) return params.get("url").trim();
    return req.body.trim();
  }
  if (req.body && typeof req.body === "object") {
    if (typeof req.body.url === "string" && req.body.url.trim()) {
      return req.body.url.trim();
    }
    const firstKey = Object.keys(req.body)[0];
    if (firstKey && firstKey.startsWith("{")) {
      try {
        const parsed = JSON.parse(firstKey);
        if (parsed && typeof parsed.url === "string") return parsed.url.trim();
      } catch { }
    }
  }
  return "";
}

function sendBoomboxResponse(req, res, payload) {
  const wantsJson =
    req.query.format === "json" ||
    (req.headers.accept && req.headers.accept.includes("application/json"));

  if (wantsJson) {
    const httpCode = payload.status === "error" ? (payload.httpCode || 400) : 200;
    return res.status(httpCode).json(payload);
  }

  res.type("text/plain; charset=utf-8");
  if (payload.status === "ready") {
    return res.status(200).send(`OK|${payload.url}|${payload.title}`);
  }
  if (payload.status === "pending") {
    return res.status(200).send(`PENDING|${payload.jobId}`);
  }
  return res.status(200).send(`ERR|${payload.error || "Conversion failed"}`);
}

async function handleBoomboxConvert(req, res) {
  try {
    const rawUrl = extractBoomboxUrlFromReq(req);
    if (!rawUrl) {
      return sendBoomboxResponse(req, res, {
        ok: false,
        status: "error",
        error: "Missing url parameter",
        httpCode: 400,
      });
    }

    const baseUrl = `${req.protocol}://${req.get("host")}`;
    const result = boomboxConverter.startConvertJob(rawUrl, baseUrl);

    if (result.error) {
      return sendBoomboxResponse(req, res, {
        ok: false,
        status: "error",
        error: result.error,
        httpCode: 400,
      });
    }

    if (result.status === "ready") {
      return sendBoomboxResponse(req, res, {
        ok: true,
        status: "ready",
        url: result.url,
        title: result.title,
        cached: true,
      });
    }

    const job = result.job;
    const waitMs = Math.min(Math.max(Number(req.query.wait) || 8000, 0), 15000);

    if (waitMs > 0 && job.status === "pending") {
      await Promise.race([
        job.promise,
        new Promise((resolve) => setTimeout(resolve, waitMs)),
      ]);
    }

    if (job.status === "ready") {
      return sendBoomboxResponse(req, res, {
        ok: true,
        status: "ready",
        url: job.url,
        title: job.title,
        cached: false,
      });
    }

    if (job.status === "error") {
      return sendBoomboxResponse(req, res, {
        ok: false,
        status: "error",
        error: job.error || "Conversion failed",
        httpCode: 500,
      });
    }

    return sendBoomboxResponse(req, res, {
      ok: true,
      status: "pending",
      jobId: job.id,
    });
  } catch (err) {
    console.error("[BoomboxAPI] Route error:", err.message);
    return sendBoomboxResponse(req, res, {
      ok: false,
      status: "error",
      error: boomboxConverter.sanitizeTitle(err.message || "Internal server error"),
      httpCode: 500,
    });
  }
}

app.get("/boombox/convert", handleBoomboxConvert);
app.post("/boombox/convert", handleBoomboxConvert);

app.get("/boombox/status/:jobId", (req, res) => {
  const job = boomboxConverter.getJob(req.params.jobId);
  if (!job) {
    return sendBoomboxResponse(req, res, {
      ok: false,
      status: "error",
      error: "Conversion job expired or not found",
      httpCode: 404,
    });
  }

  if (job.status === "ready") {
    return sendBoomboxResponse(req, res, {
      ok: true,
      status: "ready",
      url: job.url,
      title: job.title,
    });
  }

  if (job.status === "error") {
    return sendBoomboxResponse(req, res, {
      ok: false,
      status: "error",
      error: job.error || "Conversion failed",
      httpCode: 500,
    });
  }

  return sendBoomboxResponse(req, res, {
    ok: true,
    status: "pending",
    jobId: job.id,
  });
});

app.get("/boombox/audio/:filename", (req, res) => {
  const filePath = boomboxConverter.getAudioFilePath(req.params.filename);
  if (!filePath) {
    return res.status(404).send("Audio file not found");
  }
  res.setHeader("Content-Type", "audio/mpeg");
  res.setHeader("Cache-Control", "public, max-age=3600");
  return res.sendFile(filePath);
});

app.get("/boombox/health", (req, res) => {
  res.json({ ok: true, ...boomboxConverter.getStats() });
});

// ── PRICE UPDATE ──
const PRICE_CHANNEL_ID = "1479562103944642591";
const LAST_PRICES_FILE = path.join(__dirname, "data", "lastPrices.json");

function loadSavedPrices() {
  try {
    if (fs.existsSync(LAST_PRICES_FILE)) {
      const raw = fs.readFileSync(LAST_PRICES_FILE, "utf8");
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === "object") return parsed;
    }
  } catch (err) {
    console.error("[Price] Failed reading lastPrices.json:", err.message);
  }
  return null;
}

function saveLastPrices(pricesObj) {
  try {
    fs.mkdirSync(path.dirname(LAST_PRICES_FILE), { recursive: true });
    fs.writeFileSync(LAST_PRICES_FILE, JSON.stringify(pricesObj, null, 2), "utf8");
  } catch (err) {
    console.error("[Price] Failed saving lastPrices.json:", err.message);
  }
}

function formatMoney(amount) {
  const num = Number(amount) || 0;
  const isNegative = num < 0;
  const absAmount = Math.abs(num);
  const integerPart = Math.floor(absAmount / 100);
  const decimalPart = Math.floor(absAmount % 100);
  let txt = integerPart.toString();
  const l = txt.length;
  if (l > 3) {
    const parts = [];
    let remaining = txt;
    while (remaining.length > 3) {
      parts.unshift(remaining.slice(-3));
      remaining = remaining.slice(0, -3);
    }
    if (remaining.length > 0) parts.unshift(remaining);
    txt = parts.join(",");
  }
  const decimalStr = decimalPart.toString().padStart(2, "0");
  txt = `$${txt}.${decimalStr}`;
  return isNegative ? `-${txt}` : txt;
}

const getIndicator = (current, previous) => {
  const cur = Number(current);
  const prev = Number(previous);
  if (!Number.isFinite(cur) || !Number.isFinite(prev) || prev <= 0 || cur === prev) return "⚪";
  return cur > prev ? "🔺" : "🔻";
};

const formatPrice = (val) => formatMoney(val);

app.post("/price-update", async (req, res) => {
  try {
    let prices, previousPrices;

    if (typeof req.body === "string") {
      const parsed = JSON.parse(req.body);
      prices = parsed.prices;
      previousPrices = parsed.previousPrices;
    } else if (req.body && req.body.prices) {
      prices = req.body.prices;
      previousPrices = req.body.previousPrices;
    } else {
      const key = Object.keys(req.body)[0];
      const parsed = JSON.parse(key);
      prices = parsed.prices;
      previousPrices = parsed.previousPrices;
    }

    if (!prices || typeof prices !== "object") {
      return res.status(400).json({ ok: false, error: "Invalid prices payload" });
    }

    // Bandingkan dengan harga terakhir yang benar-benar terkirim ke Discord (fallback ke previousPrices dari SA-MP)
    const savedPrev = loadSavedPrices();
    const basePrev = savedPrev || previousPrices || {};

    const keys = [
      { key: "material", name: "Material" },
      { key: "lumber", name: "Lumber" },
      { key: "metal", name: "Metal" },
      { key: "component", name: "Component" },
      { key: "gasoil", name: "GasOil" },
      { key: "coal", name: "Coal" },
      { key: "product", name: "Product" },
      { key: "medicine", name: "Medicine" },
      { key: "medkit", name: "Medkit" },
      { key: "food", name: "Food" },
      { key: "seed", name: "Seed" },
      { key: "potato", name: "Potato" },
      { key: "wheat", name: "Wheat" },
      { key: "orange", name: "Orange" },
      { key: "marijuana", name: "Marijuana" },
      { key: "fish", name: "Fish" },
      { key: "meat", name: "Meat" },
      { key: "gstation", name: "GStation" },
      { key: "obat", name: "Obat" },
    ];

    const normalizedCurrent = {};
    const fields = keys.map((item) => {
      const curVal = Number(prices[item.key]) || 0;
      const prevVal = Number(basePrev[item.key]) || 0;
      normalizedCurrent[item.key] = curVal;
      return { name: item.name, val: curVal, prev: prevVal };
    });

    const priceList = fields
      .map((f, i) => {
        const num = i + 1 < 10 ? `\u00a0${i + 1}` : `${i + 1}`;
        return `**${num}.** ${f.name} ${getIndicator(f.val, f.prev)} — \`${formatPrice(f.val)}\``;
      })
      .join("\n");

    const logo = getLogoUrl();
    const embedObj = {
      title: "💰 Price List Updated (12 hours)",
      color: 0xf5a623,
      description:
        "**Harga jual barang periode baru!**\n" +
        "Cek list di bawah:\n\n" +
        priceList +
        "\n\n**Keterangan**\n🔺 Naik • 🔻 Turun • ⚪ Stabil",
      timestamp: new Date().toISOString(),
      footer: logo ? { text: "Rotate Price", icon_url: logo } : { text: "Rotate Price" },
    };
    if (logo) embedObj.thumbnail = { url: logo };

    const channel = await client.channels.fetch(PRICE_CHANNEL_ID);
    await channel.send({ embeds: [embedObj] });

    saveLastPrices(normalizedCurrent);
    console.log(`[Price] Sent to Discord`);
    res.json({ ok: true });
  } catch (err) {
    console.error("[Price] Error:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ── BOT SETUP ──
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
    GatewayIntentBits.GuildPresences,
    GatewayIntentBits.GuildModeration,
  ],
});
client.commands = new Collection();

// Register Web Portal routes (OAuth2, Create UCP, Account Info, Role & Faction Forums)
registerWebPortal(app, client);

app.listen(PORT, "0.0.0.0", () => {
  console.log(`Web server running on 0.0.0.0:${PORT}`);
});

// Load commands
const commandFolders = fs.readdirSync("./commands");
for (const folder of commandFolders) {
  const folderPath = path.join("./commands", folder);
  if (!fs.statSync(folderPath).isDirectory()) continue;
  const commandFiles = fs
    .readdirSync(`./commands/${folder}`)
    .filter((file) => file.endsWith(".js"));
  for (const file of commandFiles) {
    const command = require(`./commands/${folder}/${file}`);
    if ("data" in command && "execute" in command) {
      client.commands.set(command.data.name, command);
      console.log(`Loaded command: ${command.data.name}`);
    }
  }
}

// Load events
const eventFiles = fs
  .readdirSync("./events")
  .filter((file) => file.endsWith(".js"));
for (const file of eventFiles) {
  const event = require(`./events/${file}`);
  if (event.once) {
    client.once(event.name, (...args) => event.execute(...args, client));
  } else {
    client.on(event.name, (...args) => event.execute(...args, client));
  }
  console.log(`Loaded event: ${event.name}`);
}

client.buttons = new Collection();
client.modals = new Collection();

function getAllFiles(dir, fileList = []) {
  const files = fs.readdirSync(dir);
  files.forEach((file) => {
    const filePath = path.join(dir, file);
    if (fs.statSync(filePath).isDirectory()) {
      getAllFiles(filePath, fileList);
    } else if (file.endsWith(".js")) {
      fileList.push(filePath);
    }
  });
  return fileList;
}

// Load buttons
const buttonFiles = getAllFiles(path.join(__dirname, "buttons"));
for (const file of buttonFiles) {
  const button = require(file);
  if (button.customId && typeof button.execute === "function") {
    client.buttons.set(button.customId, button);
    console.log(`Loaded button: ${button.customId}`);
  }
}

// Load modals
const modalFiles = getAllFiles(path.join(__dirname, "modals"));
for (const file of modalFiles) {
  const modal = require(file);
  if (modal.customId && typeof modal.execute === "function") {
    client.modals.set(modal.customId, modal);
    console.log(`Loaded modal: ${modal.customId}`);
  }
}

// Initialize sticky message system
initStickySystem(client);

// Deploy commands
deployCommands();

// Login
client.login(config.token);