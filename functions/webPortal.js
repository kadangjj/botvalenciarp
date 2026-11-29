// ============================================
// FILE: functions/webPortal.js
// Web Portal Backend: Discord OAuth2 (returnTo),
// Separate Create UCP, Account Info, and IPS/JGRP-style
// Role-Based & Faction Forums
// ============================================
const crypto = require("crypto");
const dgram = require("dgram");
const dns = require("dns");
const axios = require("axios");
const config = require("../config.json");
const { pool } = require("./database");
const { isUserRegistered, insertUser, generatePin } = require("./register");
const { sendRegistrationEmail } = require("./emailService");
const { getLogoUrl } = require("./logo");

const SESSION_COOKIE = "vrp_session";
const OAUTH_STATE_COOKIE = "vrp_oauth_state";
const OAUTH_RETURN_COOKIE = "vrp_oauth_return";
const SESSION_MAX_AGE_SEC = 7 * 24 * 60 * 60; // 7 days

const memberCache = new Map();
const MEMBER_CACHE_TTL_MS = 30 * 1000;
const ucpLoginAttempts = new Map();
const UCP_LOGIN_WINDOW_MS = 10 * 60 * 1000;
const UCP_LOGIN_MAX_FAILS = 10;

let serverLiveCache = { data: null, fetchedAt: 0 };
const SERVER_LIVE_TTL_MS = 15 * 1000;

function safeEqualStr(a, b) {
  const bufA = Buffer.from(String(a || ""), "utf8");
  const bufB = Buffer.from(String(b || ""), "utf8");
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function generateSampSalt() {
  let salt = "";
  for (let i = 0; i < 16; i++) {
    salt += String.fromCharCode(33 + crypto.randomInt(0, 94));
  }
  return salt;
}

function hashSampPassword(plainPassword, salt) {
  return crypto
    .createHash("sha256")
    .update(String(plainPassword) + String(salt || ""), "utf8")
    .digest("hex")
    .toUpperCase();
}

function verifySampPassword(plainPassword, salt, storedHash) {
  return safeEqualStr(
    hashSampPassword(plainPassword, salt),
    String(storedHash || "").trim().toUpperCase()
  );
}

function isValidSampPassword(pw) {
  return /^[A-Za-z0-9\[\]()_.@#]{6,32}$/.test(String(pw || ""));
}

async function resolveServerIpv4(host) {
  const raw = String(host || "").trim() || "34.142.232.231";
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(raw)) return raw;
  try {
    const res = await dns.promises.lookup(raw, { family: 4 });
    return res.address || "34.142.232.231";
  } catch {
    return "34.142.232.231";
  }
}

function querySampUdp(ip, port, opcodeChar, timeoutMs = 3500) {
  return new Promise((resolve) => {
    const ipParts = ip.split(".").map(Number);
    if (ipParts.length !== 4 || ipParts.some((n) => Number.isNaN(n))) {
      return resolve(null);
    }

    const socket = dgram.createSocket("udp4");
    let done = false;
    const finish = (val) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      try { socket.close(); } catch { }
      resolve(val);
    };

    const timer = setTimeout(() => finish(null), timeoutMs);

    const packet = Buffer.alloc(11);
    packet.write("SAMP", 0, "ascii");
    packet[4] = ipParts[0];
    packet[5] = ipParts[1];
    packet[6] = ipParts[2];
    packet[7] = ipParts[3];
    packet[8] = port & 0xff;
    packet[9] = (port >> 8) & 0xff;
    packet[10] = opcodeChar.charCodeAt(0);

    socket.on("message", (msg) => finish(msg));
    socket.on("error", () => finish(null));
    socket.send(packet, 0, packet.length, port, ip, (err) => {
      if (err) finish(null);
    });
  });
}

function parseSampInfo(msg) {
  if (!msg || msg.length < 18) return null;
  try {
    let offset = 11;
    const password = msg[offset++] === 1;
    const players = msg.readUInt16LE(offset); offset += 2;
    const maxPlayers = msg.readUInt16LE(offset); offset += 2;

    const hostnameLen = msg.readUInt32LE(offset); offset += 4;
    const hostname = msg.toString("ascii", offset, offset + hostnameLen); offset += hostnameLen;

    const gamemodeLen = msg.readUInt32LE(offset); offset += 4;
    const gamemode = msg.toString("ascii", offset, offset + gamemodeLen); offset += gamemodeLen;

    const langLen = msg.readUInt32LE(offset); offset += 4;
    const language = msg.toString("ascii", offset, offset + langLen);

    return { online: true, password, players, maxPlayers, hostname, gamemode, language };
  } catch {
    return null;
  }
}

function parseSampRules(msg) {
  if (!msg || msg.length < 13) return {};
  try {
    let offset = 11;
    const count = msg.readUInt16LE(offset);
    offset += 2;
    const entries = [];
    for (let i = 0; i < count && offset < msg.length; i++) {
      const nameLen = msg.readUInt8(offset++);
      if (offset + nameLen > msg.length) break;
      const name = msg.toString("ascii", offset, offset + nameLen);
      offset += nameLen;
      if (offset >= msg.length) break;
      const valLen = msg.readUInt8(offset++);
      if (offset + valLen > msg.length) break;
      const value = msg.toString("ascii", offset, offset + valLen);
      offset += valLen;
      entries.push([name, value]);
    }
    entries.sort((a, b) => a[0].localeCompare(b[0]));
    const rules = {};
    for (const [k, v] of entries) rules[k] = v;
    return rules;
  } catch {
    return {};
  }
}

async function getLiveSampStatus(forceRefresh = false) {
  if (
    !forceRefresh &&
    serverLiveCache.data &&
    Date.now() - serverLiveCache.fetchedAt < SERVER_LIVE_TTL_MS
  ) {
    return serverLiveCache.data;
  }

  const host = config.server?.serverIP || "34.142.232.231";
  const port = parseInt(config.server?.serverPort, 10) || 7777;
  const ipv4 = await resolveServerIpv4(host);

  const [infoMsg, rulesMsg] = await Promise.all([
    querySampUdp(ipv4, port, "i", 3500),
    querySampUdp(ipv4, port, "r", 3500),
  ]);

  const info = parseSampInfo(infoMsg);
  const rules = parseSampRules(rulesMsg);

  const data = info
    ? {
        online: true,
        status: info.password ? "MAINTENANCE" : "ONLINE",
        password: info.password,
        players: info.players,
        maxPlayers: info.maxPlayers,
        hostname: info.hostname || "GTA: Valen County",
        gamemode: info.gamemode || "Roleplay",
        language: info.language || "Indonesian",
        address: `${host}:${port}`,
        rules,
        updatedAt: Date.now(),
      }
    : {
        online: false,
        status: "OFFLINE",
        password: false,
        players: 0,
        maxPlayers: 0,
        hostname: "GTA: Valen County",
        gamemode: "Roleplay",
        language: "Indonesian",
        address: `${host}:${port}`,
        rules,
        updatedAt: Date.now(),
      };

  serverLiveCache = { data, fetchedAt: Date.now() };
  return data;
}

function getClientIp(req) {
  const fwd = String(req.headers["x-forwarded-for"] || "").split(",")[0].trim();
  return fwd || req.ip || req.socket?.remoteAddress || "unknown";
}

const JOB_NAMES = {
  1: "Taxi Driver",
  2: "Mechanic",
  3: "Lumberjack",
  4: "Trucker",
  5: "Miner",
  6: "Production",
  7: "Farmer",
  8: "Courier",
  9: "Smuggler",
  10: "Baggager",
};

const FACTION_NAMES = {
  1: "San Andreas Police Department",
  2: "San Andreas Government",
  3: "San Andreas Medical Department",
  4: "San Andreas News Agency",
};

const VIP_NAMES = ["None", "Bronze", "Silver", "Diamond"];

function formatMoney(amount) {
  const num = Number(amount) || 0;
  const isNeg = num < 0;
  const abs = Math.abs(num);
  const intPart = Math.floor(abs / 100).toLocaleString("en-US");
  const decPart = Math.floor(abs % 100).toString().padStart(2, "0");
  return `${isNeg ? "-" : ""}$${intPart}.${decPart}`;
}

function getWebConfig() {
  const web = config.web || {};
  return {
    baseUrl: String(web.baseUrl || "").replace(/\/+$/, ""),
    clientSecret: String(web.clientSecret || "").trim(),
    sessionSecret: String(
      web.sessionSecret || config.token || "valencia-portal-default-secret"
    ),
    factionRoles: web.factionRoles || {},
  };
}

function getBaseUrl(req) {
  const cfg = getWebConfig();
  if (cfg.baseUrl) return cfg.baseUrl;
  return `${req.protocol}://${req.get("host")}`;
}

function sanitizeReturnPath(raw) {
  const val = String(raw || "").trim();
  if (/^\/[A-Za-z0-9/_#-]*$/.test(val) && !val.startsWith("//")) {
    return val;
  }
  return "/forum";
}

// ── SIGNED COOKIE HELPERS ──
function parseCookies(req) {
  const header = req.headers.cookie || "";
  const out = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  }
  return out;
}

function signToken(payloadObj) {
  const { sessionSecret } = getWebConfig();
  const body = Buffer.from(JSON.stringify(payloadObj), "utf8").toString("base64url");
  const sig = crypto
    .createHmac("sha256", sessionSecret)
    .update(body)
    .digest("base64url");
  return `${body}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== "string" || !token.includes(".")) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const { sessionSecret } = getWebConfig();
  const expected = crypto
    .createHmac("sha256", sessionSecret)
    .update(body)
    .digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (data.exp && Date.now() > data.exp) return null;
    return data;
  } catch {
    return null;
  }
}

function setCookie(res, name, value, maxAgeSec) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
  ];
  if (typeof maxAgeSec === "number") {
    parts.push(`Max-Age=${maxAgeSec}`);
  }
  const existing = res.getHeader("Set-Cookie");
  const cookieStr = parts.join("; ");
  if (!existing) {
    res.setHeader("Set-Cookie", cookieStr);
  } else if (Array.isArray(existing)) {
    res.setHeader("Set-Cookie", [...existing, cookieStr]);
  } else {
    res.setHeader("Set-Cookie", [existing, cookieStr]);
  }
}

// ── FORUM SECTIONS & CATEGORIES (IPS / JGRP STYLE) ──
const FORUM_SECTIONS = [
  { id: "info", title: "Information & Announcements" },
  { id: "character", title: "Character & Support" },
  { id: "factions", title: "Factions & Government" },
  { id: "community", title: "Community & Media (OOC)" },
  { id: "staff", title: "Staff & Administration" },
];

function getForumCategoriesConfig() {
  const roles = config.roles || {};
  const factionRoles = (config.web && config.web.factionRoles) || {};

  return [
    {
      slug: "announcements",
      section: "info",
      name: "Server News & Updates",
      description: "Official announcements, patch changelogs, and server events.",
      readAccess: "public",
      postAccess: "staff",
      requiredRoleLabel: "Everyone (Staff Post)",
    },
    {
      slug: "rules-guides",
      section: "info",
      name: "Server Rules & Guides",
      description: "Roleplay rules, beginner guides, and official server documentation.",
      readAccess: "public",
      postAccess: "staff",
      requiredRoleLabel: "Everyone (Staff Post)",
    },
    {
      slug: "character-stories",
      section: "character",
      name: "Character Stories",
      description: "Publish and archive character backstories and development logs.",
      readAccess: "public",
      postAccess: "member",
      requiredRoleLabel: "Discord Member",
    },
    {
      slug: "requests",
      section: "character",
      name: "Refund, Namechange & Technical Support",
      description: "Submit refund requests, character namechange applications, or bug reports.",
      readAccess: "public",
      postAccess: "member",
      requiredRoleLabel: "Discord Member",
    },
    {
      slug: "reports-appeals",
      section: "character",
      name: "Player Reports & Ban Appeals",
      description: "Report rule violations with evidence or submit an unban appeal.",
      readAccess: "public",
      postAccess: "member",
      requiredRoleLabel: "Discord Member",
    },
    {
      slug: "faction-sapd",
      section: "factions",
      name: "San Andreas Police Department (SAPD)",
      description: "Law enforcement briefings, recruitment, and division reports.",
      readAccess: "faction",
      postAccess: "faction",
      factionId: 1,
      allowedRoleIds: [factionRoles.sapd, roles.adminRole, roles.FounderRole].filter(Boolean),
      requiredRoleLabel: "SAPD Role / Faction Member",
    },
    {
      slug: "faction-sags",
      section: "factions",
      name: "San Andreas Government (SAGS)",
      description: "City Hall policies, taxation, licensing, and government affairs.",
      readAccess: "faction",
      postAccess: "faction",
      factionId: 2,
      allowedRoleIds: [factionRoles.sags, roles.adminRole, roles.FounderRole].filter(Boolean),
      requiredRoleLabel: "SAGS Role / Faction Member",
    },
    {
      slug: "faction-samd",
      section: "factions",
      name: "San Andreas Medical Department (SAMD)",
      description: "Hospital bureau, medical protocols, and paramedic academy.",
      readAccess: "faction",
      postAccess: "faction",
      factionId: 3,
      allowedRoleIds: [factionRoles.samd, roles.adminRole, roles.FounderRole].filter(Boolean),
      requiredRoleLabel: "SAMD Role / Faction Member",
    },
    {
      slug: "faction-sana",
      section: "factions",
      name: "San Andreas News Agency (SANA)",
      description: "Press releases, public broadcasts, and journalism desk.",
      readAccess: "faction",
      postAccess: "faction",
      factionId: 4,
      allowedRoleIds: [factionRoles.sana, roles.adminRole, roles.FounderRole].filter(Boolean),
      requiredRoleLabel: "SANA Role / Faction Member",
    },
    {
      slug: "faction-illegal",
      section: "factions",
      name: "Families & Street Factions",
      description: "Official and unofficial family threads, lore, and street faction roleplay.",
      readAccess: "illegal",
      postAccess: "illegal",
      allowedRoleIds: [factionRoles.illegal, roles.adminRole, roles.FounderRole].filter(Boolean),
      requiredRoleLabel: "Faction / Family Role",
    },
    {
      slug: "general",
      section: "community",
      name: "General Discussion",
      description: "Community lounge, server suggestions, and off-topic chat.",
      readAccess: "public",
      postAccess: "member",
      requiredRoleLabel: "Discord Member",
    },
    {
      slug: "media",
      section: "community",
      name: "Screenshots, Videos & Modding",
      description: "Share SSRP galleries, roleplay cinematics, and GTA SA mods.",
      readAccess: "public",
      postAccess: "member",
      requiredRoleLabel: "Discord Member",
    },
    {
      slug: "support-team",
      section: "staff",
      name: "Server Support Desk",
      description: "Internal workspace for Server Support & Administration.",
      readAccess: "role",
      postAccess: "role",
      allowedRoleIds: [roles.serversupport, roles.adminRole, roles.FounderRole].filter(Boolean),
      requiredRoleLabel: "Server Support / Admin",
    },
    {
      slug: "staff-lounge",
      section: "staff",
      name: "Staff & Admin Lounge",
      description: "Private administration discussions, staff policies, and internal logs.",
      readAccess: "role",
      postAccess: "role",
      allowedRoleIds: [roles.adminRole, roles.FounderRole].filter(Boolean),
      requiredRoleLabel: "Administrator / Founder",
    },
  ];
}

// ── DATABASE INIT FOR FORUMS ──
async function initWebForumTables() {
  try {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS web_forum_threads (
        id INT AUTO_INCREMENT PRIMARY KEY,
        category VARCHAR(48) NOT NULL,
        title VARCHAR(140) NOT NULL,
        content TEXT NOT NULL,
        author_discord_id VARCHAR(32) NOT NULL,
        author_name VARCHAR(64) NOT NULL,
        author_ucp VARCHAR(48) NOT NULL DEFAULT '',
        author_avatar VARCHAR(255) NOT NULL DEFAULT '',
        author_role_label VARCHAR(48) NOT NULL DEFAULT 'Member',
        author_role_color VARCHAR(16) NOT NULL DEFAULT '#9aa4b2',
        is_pinned TINYINT(1) NOT NULL DEFAULT 0,
        is_locked TINYINT(1) NOT NULL DEFAULT 0,
        views INT NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_cat_sort (category, is_pinned, updated_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS web_forum_replies (
        id INT AUTO_INCREMENT PRIMARY KEY,
        thread_id INT NOT NULL,
        content TEXT NOT NULL,
        author_discord_id VARCHAR(32) NOT NULL,
        author_name VARCHAR(64) NOT NULL,
        author_ucp VARCHAR(48) NOT NULL DEFAULT '',
        author_avatar VARCHAR(255) NOT NULL DEFAULT '',
        author_role_label VARCHAR(48) NOT NULL DEFAULT 'Member',
        author_role_color VARCHAR(16) NOT NULL DEFAULT '#9aa4b2',
        created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_thread (thread_id, created_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4
    `);

    console.log("[WebPortal] Forum tables verified.");
  } catch (err) {
    console.error("[WebPortal] Failed initializing forum tables:", err.message);
  }
}

// ── LIVE DISCORD MEMBER + ROLE + UCP RESOLVER ──
async function getGuildMemberInfo(client, discordId, forceRefresh = false) {
  const cleanId = String(discordId || "").trim();
  const fallback = {
    inGuild: false,
    roleIds: [],
    roles: [],
    nickname: null,
    username: null,
    globalName: null,
    avatar: null,
  };

  if (!cleanId || !/^\d{15,22}$/.test(cleanId)) {
    return fallback;
  }

  if (!forceRefresh) {
    const cached = memberCache.get(cleanId);
    if (cached && Date.now() - cached.fetchedAt < MEMBER_CACHE_TTL_MS) {
      return cached.data;
    }
  }

  if (!client || !client.isReady()) {
    return fallback;
  }

  try {
    let guild = null;
    if (config.guildId) {
      guild =
        client.guilds.cache.get(config.guildId) ||
        (await client.guilds.fetch(config.guildId).catch(() => null));
    }

    let member = null;
    if (guild) {
      member =
        guild.members.cache.get(cleanId) ||
        (await guild.members.fetch(cleanId).catch(() => null));
    }

    // Fallback: if guildId is empty or member wasn't found there, search bot's guilds
    if (!member) {
      for (const g of client.guilds.cache.values()) {
        if (guild && g.id === guild.id) continue;
        const m =
          g.members.cache.get(cleanId) ||
          (await g.members.fetch(cleanId).catch(() => null));
        if (m) {
          guild = g;
          member = m;
          break;
        }
      }
    }

    if (!member) {
      memberCache.set(cleanId, { data: fallback, fetchedAt: Date.now() });
      return fallback;
    }

    const rolesList = member.roles.cache
      .filter((r) => r.id !== guild.id)
      .sort((a, b) => b.position - a.position)
      .map((r) => ({
        id: r.id,
        name: r.name,
        color: r.hexColor && r.hexColor !== "#000000" ? r.hexColor : "#9aa4b2",
      }));

    const data = {
      inGuild: true,
      roleIds: rolesList.map((r) => r.id),
      roles: rolesList,
      nickname: member.displayName || null,
      username: member.user?.username || null,
      globalName: member.user?.globalName || member.user?.username || null,
      avatar: member.user
        ? member.user.displayAvatarURL({ extension: "png", size: 256 })
        : null,
    };
    memberCache.set(cleanId, { data, fetchedAt: Date.now() });
    return data;
  } catch (err) {
    console.error("[WebPortal] Guild member fetch error:", err.message);
    return fallback;
  }
}

async function resolveUserContext(req, client, forceRefresh = false) {
  const cookies = parseCookies(req);
  const session = verifyToken(cookies[SESSION_COOKIE]);
  if (!session || (!session.discordId && !session.ucpName)) return null;

  let rawDiscordId = session.discordId ? String(session.discordId).trim() : "";
  let ucp = null;
  let characters = [];
  const factionIds = new Set();
  let hasFamily = false;

  try {
    let ucpRows = [];
    if (session.ucpName) {
      const [rows] = await pool.execute(
        "SELECT ucp, email, verifycode, extrac, IsLoggedIn, CAST(DiscordID AS CHAR) AS DiscordID FROM playerucp WHERE LOWER(ucp) = LOWER(?) LIMIT 1",
        [session.ucpName]
      );
      ucpRows = rows;
    }
    if (ucpRows.length === 0 && rawDiscordId) {
      const [rows] = await pool.execute(
        "SELECT ucp, email, verifycode, extrac, IsLoggedIn, CAST(DiscordID AS CHAR) AS DiscordID FROM playerucp WHERE CAST(DiscordID AS CHAR) = ? LIMIT 1",
        [rawDiscordId]
      );
      ucpRows = rows;
    }
    if (ucpRows.length > 0) {
      ucp = ucpRows[0];
      const dbDiscordId = ucp.DiscordID ? String(ucp.DiscordID).trim() : "";
      if (/^\d{15,22}$/.test(dbDiscordId)) {
        rawDiscordId = dbDiscordId;
      }

      const [charRows] = await pool.execute(
        "SELECT * FROM players WHERE ucp = ? ORDER BY level DESC",
        [ucp.ucp]
      );
      characters = charRows.map((c) => {
        const facId = Number(c.faction) || 0;
        if (facId > 0) factionIds.add(facId);
        if (typeof c.family === "number" && c.family >= 0) hasFamily = true;
        return {
          username: c.username,
          displayName: String(c.username || "").replace(/_/g, " "),
          level: Number(c.level) || 1,
          gender: Number(c.gender) === 1 ? "Male" : "Female",
          age: c.age || "-",
          admin: Number(c.admin) || 0,
          money: Number(c.money) || 0,
          moneyFormatted: formatMoney(c.money),
          bank: Number(c.bmoney) || 0,
          bankFormatted: formatMoney(c.bmoney),
          vip: VIP_NAMES[Number(c.vip)] || "None",
          vipTime: Number(c.vip_time) || 0,
          hunger: Number(c.hunger) || 0,
          energy: Number(c.energy) || 0,
          factionId: facId,
          factionName: FACTION_NAMES[facId] || "Civilian",
          job1: JOB_NAMES[Number(c.job)] || "Unemployed",
          job2: JOB_NAMES[Number(c.job2)] || "Unemployed",
          skin: Number(c.skin) || 0,
          skinUrl: `https://assets.open.mp/assets/images/skins/${Number(c.skin) || 0}.png`,
          hours: Number(c.hours) || 0,
          minutes: Number(c.minutes) || 0,
          regDate: c.reg_date || null,
          lastLogin: c.last_login || null,
        };
      });
    }
  } catch (err) {
    console.error("[WebPortal] DB user context error:", err.message);
  }

  const guildInfo = rawDiscordId
    ? await getGuildMemberInfo(client, rawDiscordId, forceRefresh)
    : { inGuild: false, roleIds: [], roles: [], nickname: null, username: null, globalName: null, avatar: null };
  const roleSet = new Set(guildInfo.roleIds);

  const cfgRoles = config.roles || {};
  const isFounder = Boolean(cfgRoles.FounderRole && roleSet.has(cfgRoles.FounderRole));
  const isAdmin = isFounder || Boolean(cfgRoles.adminRole && roleSet.has(cfgRoles.adminRole));
  const isSupport = isAdmin || Boolean(cfgRoles.serversupport && roleSet.has(cfgRoles.serversupport));
  const isCitizen = Boolean(cfgRoles.roleCitizen && roleSet.has(cfgRoles.roleCitizen));

  let primaryRole = { name: "Member", color: "#9aa4b2" };
  if (isFounder) primaryRole = { name: "Founder", color: "#e3b341" };
  else if (isAdmin) primaryRole = { name: "Administrator", color: "#f85149" };
  else if (isSupport) primaryRole = { name: "Server Support", color: "#58a6ff" };
  else if (guildInfo.roles.length > 0) primaryRole = guildInfo.roles[0];
  else if (isCitizen || ucp) primaryRole = { name: "Citizen", color: "#3fb950" };

  const effectiveId = rawDiscordId || (ucp ? `ucp:${ucp.ucp}` : `ucp:${session.ucpName}`);
  const fallbackName = (ucp && ucp.ucp) || session.ucpName || session.username || "Player";

  return {
    authType: session.authType || "discord",
    discordId: effectiveId,
    hasDiscordLink: Boolean(rawDiscordId),
    username: guildInfo.username || session.username || fallbackName,
    globalName: guildInfo.globalName || session.globalName || fallbackName,
    displayName: guildInfo.nickname || guildInfo.globalName || session.globalName || fallbackName,
    avatar: guildInfo.avatar || session.avatar || "https://cdn.discordapp.com/embed/avatars/0.png",
    inGuild: guildInfo.inGuild,
    roles: guildInfo.roles,
    roleIds: guildInfo.roleIds,
    primaryRole,
    flags: { isFounder, isAdmin, isSupport, isCitizen },
    factionIds: Array.from(factionIds),
    hasFamily,
    ucp,
    characters,
  };
}

function checkCategoryPermissions(cat, user) {
  if (!cat) return { canRead: false, canPost: false };

  if (cat.readAccess === "public") {
    const canPost =
      cat.postAccess === "staff"
        ? Boolean(user && user.flags.isAdmin)
        : Boolean(user);
    return { canRead: true, canPost };
  }

  if (!user) return { canRead: false, canPost: false };
  if (user.flags.isAdmin) return { canRead: true, canPost: true };

  const userRoles = new Set(user.roleIds);
  const hasAllowedRole =
    Array.isArray(cat.allowedRoleIds) &&
    cat.allowedRoleIds.some((rid) => userRoles.has(rid));

  if (cat.readAccess === "role") {
    return { canRead: hasAllowedRole, canPost: hasAllowedRole };
  }

  if (cat.readAccess === "faction") {
    const hasIngameFaction =
      Boolean(cat.factionId) && user.factionIds.includes(cat.factionId);
    const allowed = hasAllowedRole || hasIngameFaction;
    return { canRead: allowed, canPost: allowed };
  }

  if (cat.readAccess === "illegal") {
    const allowed = hasAllowedRole || user.hasFamily;
    return { canRead: allowed, canPost: allowed };
  }

  return { canRead: false, canPost: false };
}

// ── REGISTER EXPRESS ROUTES ──
function registerWebPortal(app, client) {
  initWebForumTables();

  // ── DISCORD OAUTH2 LOGIN ──
  app.get("/auth/discord", (req, res) => {
    const cfg = getWebConfig();
    if (!config.clientId || !cfg.clientSecret) {
      return res
        .status(503)
        .send(
          "Discord OAuth2 belum dikonfigurasi. Isi web.clientSecret di config.json dan tambahkan Redirect URI di Discord Developer Portal."
        );
    }

    const returnTo = sanitizeReturnPath(req.query.returnTo);
    const state = signToken({
      n: crypto.randomBytes(12).toString("hex"),
      r: returnTo,
      exp: Date.now() + 10 * 60 * 1000,
    });
    setCookie(res, OAUTH_STATE_COOKIE, state, 600);
    setCookie(res, OAUTH_RETURN_COOKIE, returnTo, 600);

    const redirectUri = `${getBaseUrl(req)}/auth/discord/callback`;
    const params = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "identify",
      state,
    });

    return res.redirect(`https://discord.com/api/oauth2/authorize?${params.toString()}`);
  });

  app.get("/auth/discord/callback", async (req, res) => {
    try {
      const { code, state, error } = req.query;
      if (error) {
        return res.redirect("/forum");
      }

      const cookies = parseCookies(req);
      const statePayload = verifyToken(String(state || ""));
      const cookieMatches = Boolean(state && cookies[OAUTH_STATE_COOKIE] === String(state));

      if (!code || (!statePayload && !cookieMatches)) {
        return res
          .status(400)
          .send(
            '<html><body style="background:#090c12;color:#f1f5f9;font-family:sans-serif;padding:40px;text-align:center;">' +
              "<h3>Sesi login Discord kedaluwarsa atau tidak valid.</h3>" +
              '<p><a href="/auth/discord" style="color:#60a5fa;">Klik di sini untuk login ulang dengan Discord</a></p>' +
              "</body></html>"
          );
      }

      const returnTo = sanitizeReturnPath(
        (statePayload && statePayload.r) || cookies[OAUTH_RETURN_COOKIE] || "/forum"
      );
      const cfg = getWebConfig();
      const redirectUri = `${getBaseUrl(req)}/auth/discord/callback`;

      const tokenRes = await axios.post(
        "https://discord.com/api/oauth2/token",
        new URLSearchParams({
          client_id: config.clientId,
          client_secret: cfg.clientSecret,
          grant_type: "authorization_code",
          code: String(code),
          redirect_uri: redirectUri,
        }).toString(),
        {
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          timeout: 15000,
        }
      );

      const accessToken = tokenRes.data.access_token;
      const userRes = await axios.get("https://discord.com/api/users/@me", {
        headers: { Authorization: `Bearer ${accessToken}` },
        timeout: 15000,
      });

      const u = userRes.data;
      const avatarUrl = u.avatar
        ? `https://cdn.discordapp.com/avatars/${u.id}/${u.avatar}.png?size=256`
        : `https://cdn.discordapp.com/embed/avatars/${Number(BigInt(u.id) >> 22n) % 6}.png`;

      const sessionToken = signToken({
        discordId: u.id,
        username: u.username,
        globalName: u.global_name || u.username,
        avatar: avatarUrl,
        exp: Date.now() + SESSION_MAX_AGE_SEC * 1000,
      });

      setCookie(res, OAUTH_STATE_COOKIE, "", 0);
      setCookie(res, OAUTH_RETURN_COOKIE, "", 0);
      setCookie(res, SESSION_COOKIE, sessionToken, SESSION_MAX_AGE_SEC);
      memberCache.delete(u.id);

      return res.redirect(returnTo);
    } catch (err) {
      console.error(
        "[WebPortal] Discord OAuth2 callback error:",
        err.response?.data || err.message
      );
      return res
        .status(500)
        .send("Login Discord gagal. Periksa clientSecret dan Redirect URI di Discord Developer Portal.");
    }
  });

  app.post("/auth/logout", (req, res) => {
    setCookie(res, SESSION_COOKIE, "", 0);
    res.json({ ok: true });
  });

  app.get("/auth/logout", (req, res) => {
    const returnTo = sanitizeReturnPath(req.query.returnTo || "/");
    setCookie(res, SESSION_COOKIE, "", 0);
    res.redirect(returnTo);
  });

  // ── UCP LOGIN (USERNAME / EMAIL + IN-GAME PASSWORD OR PIN) ──
  app.post("/auth/ucp/login", async (req, res) => {
    try {
      const ip = getClientIp(req);
      const now = Date.now();
      const rec = ucpLoginAttempts.get(ip);
      if (rec && now - rec.firstAt < UCP_LOGIN_WINDOW_MS && rec.count >= UCP_LOGIN_MAX_FAILS) {
        return res.status(429).json({
          ok: false,
          error: "Terlalu banyak percobaan login gagal. Coba lagi beberapa menit lagi.",
        });
      }

      const identifier = String(req.body?.ucp || "").trim();
      const secret = String(req.body?.password || "");

      if (!identifier || !secret) {
        return res.status(400).json({
          ok: false,
          error: "Masukkan nama UCP (atau email) dan password/PIN Anda.",
        });
      }

      const [rows] = await pool.execute(
        "SELECT ucp, password, salt, verifycode, email, CAST(DiscordID AS CHAR) AS DiscordID FROM playerucp WHERE LOWER(ucp) = LOWER(?) OR LOWER(email) = LOWER(?) LIMIT 1",
        [identifier, identifier]
      );

      const recordFail = () => {
        if (!rec || now - rec.firstAt >= UCP_LOGIN_WINDOW_MS) {
          ucpLoginAttempts.set(ip, { count: 1, firstAt: now });
        } else {
          rec.count += 1;
        }
      };

      if (rows.length === 0) {
        recordFail();
        return res.status(401).json({ ok: false, error: "Akun UCP tidak ditemukan." });
      }

      const row = rows[0];
      const storedPass = String(row.password || "").trim();
      const storedSalt = String(row.salt || "");
      const storedPin = String(row.verifycode || "").trim();

      let valid = false;
      if (storedPass.length >= 32) {
        valid = verifySampPassword(secret, storedSalt, storedPass);
      } else if (storedPin.length > 0) {
        valid = safeEqualStr(secret.trim(), storedPin);
      }

      if (!valid) {
        recordFail();
        const hint =
          storedPass.length >= 32
            ? "Password UCP salah."
            : "UCP ini belum membuat password di in-game. Gunakan kode PIN verifikasi untuk login.";
        return res.status(401).json({ ok: false, error: hint });
      }

      ucpLoginAttempts.delete(ip);

      const discordId =
        row.DiscordID && /^\d{15,22}$/.test(String(row.DiscordID).trim())
          ? String(row.DiscordID).trim()
          : "";

      let username = row.ucp;
      let globalName = row.ucp;
      let avatarUrl = "https://cdn.discordapp.com/embed/avatars/0.png";

      if (discordId && client && client.isReady()) {
        try {
          const dcUser = await client.users.fetch(discordId).catch(() => null);
          if (dcUser) {
            username = dcUser.username || row.ucp;
            globalName = dcUser.globalName || dcUser.username || row.ucp;
            avatarUrl = dcUser.displayAvatarURL({ extension: "png", size: 256 });
          }
        } catch { }
        memberCache.delete(discordId);
      }

      const sessionToken = signToken({
        authType: "ucp",
        ucpName: row.ucp,
        discordId,
        username,
        globalName,
        avatar: avatarUrl,
        exp: Date.now() + SESSION_MAX_AGE_SEC * 1000,
      });

      setCookie(res, SESSION_COOKIE, sessionToken, SESSION_MAX_AGE_SEC);
      return res.json({ ok: true, ucp: row.ucp });
    } catch (err) {
      console.error("[WebPortal] UCP login error:", err.message);
      return res.status(500).json({ ok: false, error: "Gagal memproses login UCP." });
    }
  });

  // ── PUBLIC CONFIG & STATS ──
  app.get("/api/portal/config", async (req, res) => {
    const cfg = getWebConfig();
    let stats = { ucpCount: 0, charCount: 0, threadCount: 0, replyCount: 0 };
    try {
      const [[row]] = await pool.query(`
        SELECT
          (SELECT COUNT(*) FROM playerucp) AS ucpCount,
          (SELECT COUNT(*) FROM players) AS charCount,
          (SELECT COUNT(*) FROM web_forum_threads) AS threadCount,
          (SELECT COUNT(*) FROM web_forum_replies) AS replyCount
      `);
      if (row) stats = row;
    } catch { }

    res.json({
      ok: true,
      serverName: "GTA: Valen County",
      serverAddress: `${config.server?.serverIP || "34.142.232.231"}:${config.server?.serverPort || "7777"}`,
      logo: getLogoUrl() || "/logo.png",
      oauthReady: Boolean(config.clientId && cfg.clientSecret),
      redirectUri: `${getBaseUrl(req)}/auth/discord/callback`,
      stats,
    });
  });

  // ── LIVE SA-MP / OPEN.MP SERVER STATUS & RULES ──
  app.get("/api/server/live", async (req, res) => {
    try {
      const server = await getLiveSampStatus(req.query.refresh === "1");
      return res.json({ ok: true, server });
    } catch (err) {
      return res.status(500).json({ ok: false, error: "Gagal mengambil status server." });
    }
  });

  // ── CURRENT USER & ACCOUNT INFO ──
  app.get("/api/me", async (req, res) => {
    const forceRefresh = req.query.refresh === "1";
    const user = await resolveUserContext(req, client, forceRefresh);
    if (!user) return res.json({ ok: true, authenticated: false, user: null });
    return res.json({ ok: true, authenticated: true, user });
  });

  // ── CHANGE UCP PASSWORD ──
  app.post("/api/account/change-password", async (req, res) => {
    try {
      const user = await resolveUserContext(req, client);
      if (!user || !user.ucp) {
        return res.status(401).json({ ok: false, error: "Silakan login ke akun UCP Anda terlebih dahulu." });
      }

      const currentPassword = String(req.body?.currentPassword || "");
      const newPassword = String(req.body?.newPassword || "");

      if (!currentPassword || !newPassword) {
        return res.status(400).json({ ok: false, error: "Password lama dan password baru wajib diisi." });
      }

      if (!isValidSampPassword(newPassword)) {
        return res.status(400).json({
          ok: false,
          error: "Password baru harus 6-32 karakter (hanya A-Z, a-z, 0-9, _, ., @, #, [ ], ( )).",
        });
      }

      const [rows] = await pool.execute(
        "SELECT ucp, password, salt, verifycode FROM playerucp WHERE ucp = ? LIMIT 1",
        [user.ucp.ucp]
      );
      if (rows.length === 0) {
        return res.status(404).json({ ok: false, error: "Data UCP tidak ditemukan." });
      }

      const row = rows[0];
      const storedPass = String(row.password || "").trim();
      const storedSalt = String(row.salt || "");
      const storedPin = String(row.verifycode || "").trim();

      let validCurrent = false;
      if (storedPass.length >= 32) {
        validCurrent = verifySampPassword(currentPassword, storedSalt, storedPass);
      } else if (storedPin.length > 0) {
        validCurrent = safeEqualStr(currentPassword.trim(), storedPin);
      }

      if (!validCurrent) {
        return res.status(401).json({
          ok: false,
          error:
            storedPass.length >= 32
              ? "Password saat ini salah."
              : "PIN verifikasi saat ini salah.",
        });
      }

      const newSalt = generateSampSalt();
      const newHash = hashSampPassword(newPassword, newSalt);

      await pool.execute(
        "UPDATE playerucp SET password = ?, salt = ? WHERE ucp = ?",
        [newHash, newSalt, row.ucp]
      );

      return res.json({ ok: true, message: "Password UCP berhasil diperbarui." });
    } catch (err) {
      console.error("[WebPortal] Change password error:", err.message);
      return res.status(500).json({ ok: false, error: "Gagal mengubah password UCP." });
    }
  });

  // ── DELETE CHARACTER ──
  app.post("/api/account/delete-character", async (req, res) => {
    try {
      const user = await resolveUserContext(req, client);
      if (!user || !user.ucp) {
        return res.status(401).json({ ok: false, error: "Silakan login ke akun UCP Anda terlebih dahulu." });
      }

      const characterName = String(req.body?.characterName || "").trim();
      const confirmName = String(req.body?.confirmName || "").trim();
      const password = String(req.body?.password || "");

      if (!characterName || !confirmName || !password) {
        return res.status(400).json({
          ok: false,
          error: "Nama karakter, konfirmasi nama karakter, dan password/PIN wajib diisi.",
        });
      }

      const [ucpRows] = await pool.execute(
        "SELECT ucp, password, salt, verifycode, IsLoggedIn FROM playerucp WHERE ucp = ? LIMIT 1",
        [user.ucp.ucp]
      );
      if (ucpRows.length === 0) {
        return res.status(404).json({ ok: false, error: "Data UCP tidak ditemukan." });
      }

      const ucpRow = ucpRows[0];
      if (Number(ucpRow.IsLoggedIn) === 1) {
        return res.status(409).json({
          ok: false,
          error: "Anda harus keluar (offline) dari server SA-MP terlebih dahulu sebelum menghapus karakter.",
        });
      }

      const storedPass = String(ucpRow.password || "").trim();
      const storedSalt = String(ucpRow.salt || "");
      const storedPin = String(ucpRow.verifycode || "").trim();

      let validSecret = false;
      if (storedPass.length >= 32) {
        validSecret = verifySampPassword(password, storedSalt, storedPass);
      } else if (storedPin.length > 0) {
        validSecret = safeEqualStr(password.trim(), storedPin);
      }

      if (!validSecret) {
        return res.status(401).json({ ok: false, error: "Password/PIN UCP salah." });
      }

      const [charRows] = await pool.execute(
        "SELECT username FROM players WHERE username = ? AND ucp = ? LIMIT 1",
        [characterName, ucpRow.ucp]
      );
      if (charRows.length === 0) {
        return res.status(404).json({ ok: false, error: "Karakter tidak ditemukan pada UCP Anda." });
      }

      const actualUsername = String(charRows[0].username);
      const normalizedConfirm = confirmName.replace(/\s+/g, "_").toLowerCase();
      if (normalizedConfirm !== actualUsername.toLowerCase()) {
        return res.status(400).json({
          ok: false,
          error: `Konfirmasi nama karakter tidak cocok. Ketik "${actualUsername}" untuk konfirmasi.`,
        });
      }

      await pool.execute("DELETE FROM players WHERE username = ? AND ucp = ? LIMIT 1", [
        actualUsername,
        ucpRow.ucp,
      ]);

      return res.json({
        ok: true,
        deleted: actualUsername,
        message: `Karakter ${actualUsername.replace(/_/g, " ")} berhasil dihapus.`,
      });
    } catch (err) {
      console.error("[WebPortal] Delete character error:", err.message);
      return res.status(500).json({ ok: false, error: "Gagal menghapus karakter." });
    }
  });

  // ── CREATE UCP ──
  app.post("/api/ucp/create", async (req, res) => {
    try {
      const user = await resolveUserContext(req, client);
      if (!user) {
        return res.status(401).json({ ok: false, error: "Silakan login Discord terlebih dahulu." });
      }

      if (!user.inGuild) {
        return res.status(403).json({
          ok: false,
          error: "Anda harus bergabung ke server Discord GTA: Valen County terlebih dahulu.",
        });
      }

      const ucpName = String(req.body?.ucp || "").trim();
      const email = String(req.body?.email || "").trim().toLowerCase();

      if (!/^[A-Za-z0-9_]{3,20}$/.test(ucpName)) {
        return res.status(400).json({
          ok: false,
          error: "Nama UCP harus 3-20 karakter dan hanya boleh huruf, angka, atau underscore (_).",
        });
      }

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ ok: false, error: "Format email tidak valid." });
      }

      if (await isUserRegistered(user.discordId)) {
        return res.status(409).json({
          ok: false,
          error: "Akun Discord Anda sudah memiliki UCP terdaftar.",
        });
      }

      const [existingUcp] = await pool.execute(
        "SELECT ucp FROM playerucp WHERE LOWER(ucp) = LOWER(?) LIMIT 1",
        [ucpName]
      );
      if (existingUcp.length > 0) {
        return res.status(409).json({
          ok: false,
          error: "Nama UCP tersebut sudah digunakan oleh pemain lain.",
        });
      }

      const [existingEmail] = await pool.execute(
        "SELECT email FROM playerucp WHERE LOWER(email) = LOWER(?) LIMIT 1",
        [email]
      );
      if (existingEmail.length > 0) {
        return res.status(409).json({
          ok: false,
          error: "Email tersebut sudah terdaftar pada akun UCP lain.",
        });
      }

      const verifycode = generatePin();
      const inserted = await insertUser(ucpName, user.discordId, verifycode, email);
      if (!inserted) {
        return res.status(500).json({ ok: false, error: "Gagal menyimpan akun UCP ke database." });
      }

      let dmSent = false;
      try {
        if (client && client.isReady() && config.guildId) {
          const guild =
            client.guilds.cache.get(config.guildId) ||
            (await client.guilds.fetch(config.guildId));
          const member = await guild.members.fetch(user.discordId).catch(() => null);
          if (member && config.roles?.roleCitizen) {
            await member.roles.add(config.roles.roleCitizen).catch(() => {});
          }
          if (member) {
            await member.send(
              `**UCP Registration Successful (Web Portal)**\n` +
                `UCP: \`${ucpName}\`\nPIN: \`${verifycode}\`\nEmail: \`${email}\`\n\n` +
                `Gunakan UCP & PIN ini saat login pertama kali ke server SA-MP.`
            );
            dmSent = true;
          }
        }
      } catch { }

      let emailSent = false;
      try {
        const mailRes = await sendRegistrationEmail(email, ucpName, verifycode);
        emailSent = Boolean(mailRes && mailRes.success);
      } catch { }

      memberCache.delete(user.discordId);

      return res.json({
        ok: true,
        ucp: ucpName,
        verifycode,
        email,
        dmSent,
        emailSent,
      });
    } catch (err) {
      console.error("[WebPortal] Create UCP error:", err.message);
      return res.status(500).json({ ok: false, error: "Terjadi kesalahan internal server." });
    }
  });

  // ── FORUM OVERVIEW (SECTIONS + CATEGORIES + LAST POST + RECENT TOPICS) ──
  app.get("/api/forum/categories", async (req, res) => {
    try {
      const user = await resolveUserContext(req, client);
      const defs = getForumCategoriesConfig();

      const [counts] = await pool.query(`
        SELECT t.category,
               COUNT(DISTINCT t.id) AS threadCount,
               COUNT(r.id) AS replyCount,
               MAX(t.updated_at) AS lastActivity
        FROM web_forum_threads t
        LEFT JOIN web_forum_replies r ON r.thread_id = t.id
        GROUP BY t.category
      `);
      const countMap = new Map(counts.map((r) => [r.category, r]));

      const [latestRows] = await pool.query(`
        SELECT t.id, t.category, t.title, t.author_name, t.author_avatar,
               t.author_role_color, t.updated_at,
               (SELECT COUNT(*) FROM web_forum_replies r WHERE r.thread_id = t.id) AS replyCount
        FROM web_forum_threads t
        ORDER BY t.updated_at DESC
        LIMIT 80
      `);

      const latestByCat = new Map();
      for (const row of latestRows) {
        if (!latestByCat.has(row.category)) {
          latestByCat.set(row.category, row);
        }
      }

      const readableSlugs = new Set();
      const categories = defs.map((cat) => {
        const perm = checkCategoryPermissions(cat, user);
        if (perm.canRead) readableSlugs.add(cat.slug);
        const stat = countMap.get(cat.slug);
        const latest = perm.canRead ? latestByCat.get(cat.slug) || null : null;
        return {
          slug: cat.slug,
          section: cat.section,
          name: cat.name,
          description: cat.description,
          requiredRoleLabel: cat.requiredRoleLabel,
          canRead: perm.canRead,
          canPost: perm.canPost,
          threadCount: Number(stat?.threadCount) || 0,
          postCount: (Number(stat?.threadCount) || 0) + (Number(stat?.replyCount) || 0),
          lastActivity: stat?.lastActivity || null,
          lastPost: latest
            ? {
                threadId: latest.id,
                title: latest.title,
                authorName: latest.author_name,
                authorAvatar: latest.author_avatar,
                updatedAt: latest.updated_at,
              }
            : null,
        };
      });

      const catNameMap = new Map(defs.map((d) => [d.slug, d.name]));
      const recentTopics = latestRows
        .filter((r) => readableSlugs.has(r.category))
        .slice(0, 6)
        .map((r) => ({
          id: r.id,
          category: r.category,
          categoryName: catNameMap.get(r.category) || r.category,
          title: r.title,
          authorName: r.author_name,
          authorAvatar: r.author_avatar,
          replyCount: Number(r.replyCount) || 0,
          updatedAt: r.updated_at,
        }));

      res.json({ ok: true, sections: FORUM_SECTIONS, categories, recentTopics });
    } catch (err) {
      console.error("[WebPortal] Forum categories error:", err.message);
      res.status(500).json({ ok: false, error: "Gagal memuat kategori forum." });
    }
  });

  // ── SEARCH THREADS (RESPECTING ROLE ACCESS) ──
  app.get("/api/forum/search", async (req, res) => {
    try {
      const q = String(req.query.q || "").trim();
      if (q.length < 2) {
        return res.status(400).json({ ok: false, error: "Kata kunci minimal 2 karakter." });
      }
      const user = await resolveUserContext(req, client);
      const defs = getForumCategoriesConfig();
      const readable = defs.filter((c) => checkCategoryPermissions(c, user).canRead);
      if (readable.length === 0) return res.json({ ok: true, threads: [] });

      const slugs = readable.map((c) => c.slug);
      const placeholders = slugs.map(() => "?").join(",");
      const like = `%${q}%`;

      const [rows] = await pool.execute(
        `SELECT t.id, t.category, t.title, t.author_name, t.author_ucp,
                t.author_role_label, t.author_role_color, t.is_pinned, t.is_locked,
                t.views, t.updated_at,
                (SELECT COUNT(*) FROM web_forum_replies r WHERE r.thread_id = t.id) AS replyCount
         FROM web_forum_threads t
         WHERE t.category IN (${placeholders})
           AND (t.title LIKE ? OR t.content LIKE ?)
         ORDER BY t.updated_at DESC
         LIMIT 30`,
        [...slugs, like, like]
      );

      const nameMap = new Map(defs.map((d) => [d.slug, d.name]));
      res.json({
        ok: true,
        query: q,
        threads: rows.map((r) => ({ ...r, categoryName: nameMap.get(r.category) || r.category })),
      });
    } catch (err) {
      console.error("[WebPortal] Search error:", err.message);
      res.status(500).json({ ok: false, error: "Gagal mencari topik." });
    }
  });

  // ── LIST THREADS IN CATEGORY ──
  app.get("/api/forum/categories/:slug/threads", async (req, res) => {
    try {
      const user = await resolveUserContext(req, client);
      const cat = getForumCategoriesConfig().find((c) => c.slug === req.params.slug);
      if (!cat) return res.status(404).json({ ok: false, error: "Kategori tidak ditemukan." });

      const perm = checkCategoryPermissions(cat, user);
      if (!perm.canRead) {
        return res.status(403).json({
          ok: false,
          error: `Akses ditolak. Forum ini khusus untuk role: ${cat.requiredRoleLabel}.`,
        });
      }

      const [rows] = await pool.execute(
        `SELECT t.id, t.category, t.title, t.author_discord_id, t.author_name, t.author_ucp,
                t.author_avatar, t.author_role_label, t.author_role_color,
                t.is_pinned, t.is_locked, t.views, t.created_at, t.updated_at,
                (SELECT COUNT(*) FROM web_forum_replies r WHERE r.thread_id = t.id) AS replyCount
         FROM web_forum_threads t
         WHERE t.category = ?
         ORDER BY t.is_pinned DESC, t.updated_at DESC
         LIMIT 50`,
        [cat.slug]
      );

      res.json({
        ok: true,
        category: {
          slug: cat.slug,
          section: cat.section,
          name: cat.name,
          description: cat.description,
          requiredRoleLabel: cat.requiredRoleLabel,
          canPost: perm.canPost,
        },
        threads: rows,
      });
    } catch (err) {
      console.error("[WebPortal] List threads error:", err.message);
      res.status(500).json({ ok: false, error: "Gagal memuat daftar thread." });
    }
  });

  // ── CREATE THREAD ──
  app.post("/api/forum/categories/:slug/threads", async (req, res) => {
    try {
      const user = await resolveUserContext(req, client);
      if (!user) return res.status(401).json({ ok: false, error: "Silakan login terlebih dahulu." });

      const cat = getForumCategoriesConfig().find((c) => c.slug === req.params.slug);
      if (!cat) return res.status(404).json({ ok: false, error: "Kategori tidak ditemukan." });

      const perm = checkCategoryPermissions(cat, user);
      if (!perm.canPost) {
        return res.status(403).json({
          ok: false,
          error: `Anda tidak memiliki izin membuat thread di kategori ini (${cat.requiredRoleLabel}).`,
        });
      }

      const title = String(req.body?.title || "").trim();
      const content = String(req.body?.content || "").trim();

      if (title.length < 3 || title.length > 140) {
        return res.status(400).json({ ok: false, error: "Judul thread harus 3-140 karakter." });
      }
      if (content.length < 5 || content.length > 6000) {
        return res.status(400).json({ ok: false, error: "Isi thread harus 5-6000 karakter." });
      }

      const [result] = await pool.execute(
        `INSERT INTO web_forum_threads
         (category, title, content, author_discord_id, author_name, author_ucp, author_avatar, author_role_label, author_role_color)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          cat.slug,
          title,
          content,
          user.discordId,
          user.displayName,
          user.ucp ? user.ucp.ucp : "",
          user.avatar || "",
          user.primaryRole.name,
          user.primaryRole.color,
        ]
      );

      res.json({ ok: true, id: result.insertId });
    } catch (err) {
      console.error("[WebPortal] Create thread error:", err.message);
      res.status(500).json({ ok: false, error: "Gagal membuat thread baru." });
    }
  });

  // ── VIEW THREAD & REPLIES ──
  app.get("/api/forum/threads/:id", async (req, res) => {
    try {
      const threadId = Number(req.params.id);
      if (!Number.isInteger(threadId) || threadId <= 0) {
        return res.status(400).json({ ok: false, error: "ID thread tidak valid." });
      }

      const [rows] = await pool.execute(
        "SELECT * FROM web_forum_threads WHERE id = ? LIMIT 1",
        [threadId]
      );
      if (rows.length === 0) {
        return res.status(404).json({ ok: false, error: "Thread tidak ditemukan." });
      }

      const thread = rows[0];
      const user = await resolveUserContext(req, client);
      const cat = getForumCategoriesConfig().find((c) => c.slug === thread.category);
      const perm = checkCategoryPermissions(cat, user);
      if (!perm.canRead) {
        return res.status(403).json({
          ok: false,
          error: `Akses ditolak. Thread ini berada di forum khusus (${cat ? cat.requiredRoleLabel : "Private"}).`,
        });
      }

      await pool.execute("UPDATE web_forum_threads SET views = views + 1 WHERE id = ?", [threadId]);
      thread.views = Number(thread.views || 0) + 1;

      const [replies] = await pool.execute(
        "SELECT * FROM web_forum_replies WHERE thread_id = ? ORDER BY created_at ASC",
        [threadId]
      );

      const isAdmin = Boolean(user && user.flags.isAdmin);
      const canReply = Boolean(user && perm.canRead && (!thread.is_locked || isAdmin));
      const canDelete = Boolean(
        user && (isAdmin || user.discordId === thread.author_discord_id)
      );

      res.json({
        ok: true,
        category: cat
          ? { slug: cat.slug, name: cat.name, section: cat.section }
          : { slug: thread.category, name: thread.category, section: "info" },
        thread,
        replies: replies.map((r) => ({
          ...r,
          canDelete: Boolean(user && (isAdmin || user.discordId === r.author_discord_id)),
        })),
        permissions: { canReply, canModerate: isAdmin, canDelete },
      });
    } catch (err) {
      console.error("[WebPortal] Get thread error:", err.message);
      res.status(500).json({ ok: false, error: "Gagal memuat thread." });
    }
  });

  // ── REPLY TO THREAD ──
  app.post("/api/forum/threads/:id/replies", async (req, res) => {
    try {
      const user = await resolveUserContext(req, client);
      if (!user) return res.status(401).json({ ok: false, error: "Silakan login terlebih dahulu." });

      const threadId = Number(req.params.id);
      if (!Number.isInteger(threadId) || threadId <= 0) {
        return res.status(400).json({ ok: false, error: "ID thread tidak valid." });
      }

      const [rows] = await pool.execute(
        "SELECT * FROM web_forum_threads WHERE id = ? LIMIT 1",
        [threadId]
      );
      if (rows.length === 0) {
        return res.status(404).json({ ok: false, error: "Thread tidak ditemukan." });
      }

      const thread = rows[0];
      const cat = getForumCategoriesConfig().find((c) => c.slug === thread.category);
      const perm = checkCategoryPermissions(cat, user);
      if (!perm.canRead) {
        return res.status(403).json({ ok: false, error: "Anda tidak memiliki akses ke forum ini." });
      }
      if (thread.is_locked && !user.flags.isAdmin) {
        return res.status(403).json({ ok: false, error: "Thread ini sudah dikunci." });
      }

      const content = String(req.body?.content || "").trim();
      if (content.length < 2 || content.length > 4000) {
        return res.status(400).json({ ok: false, error: "Balasan harus 2-4000 karakter." });
      }

      const [result] = await pool.execute(
        `INSERT INTO web_forum_replies
         (thread_id, content, author_discord_id, author_name, author_ucp, author_avatar, author_role_label, author_role_color)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          threadId,
          content,
          user.discordId,
          user.displayName,
          user.ucp ? user.ucp.ucp : "",
          user.avatar || "",
          user.primaryRole.name,
          user.primaryRole.color,
        ]
      );

      await pool.execute("UPDATE web_forum_threads SET updated_at = CURRENT_TIMESTAMP WHERE id = ?", [
        threadId,
      ]);

      res.json({ ok: true, id: result.insertId });
    } catch (err) {
      console.error("[WebPortal] Create reply error:", err.message);
      res.status(500).json({ ok: false, error: "Gagal mengirim balasan." });
    }
  });

  // ── MODERATE THREAD (PIN / LOCK) ──
  app.post("/api/forum/threads/:id/moderate", async (req, res) => {
    try {
      const user = await resolveUserContext(req, client);
      if (!user || !user.flags.isAdmin) {
        return res.status(403).json({ ok: false, error: "Khusus Administrator." });
      }

      const threadId = Number(req.params.id);
      const action = String(req.body?.action || "");
      if (!Number.isInteger(threadId) || threadId <= 0) {
        return res.status(400).json({ ok: false, error: "ID thread tidak valid." });
      }

      if (action === "pin") {
        await pool.execute("UPDATE web_forum_threads SET is_pinned = 1 WHERE id = ?", [threadId]);
      } else if (action === "unpin") {
        await pool.execute("UPDATE web_forum_threads SET is_pinned = 0 WHERE id = ?", [threadId]);
      } else if (action === "lock") {
        await pool.execute("UPDATE web_forum_threads SET is_locked = 1 WHERE id = ?", [threadId]);
      } else if (action === "unlock") {
        await pool.execute("UPDATE web_forum_threads SET is_locked = 0 WHERE id = ?", [threadId]);
      } else {
        return res.status(400).json({ ok: false, error: "Aksi moderasi tidak dikenal." });
      }

      res.json({ ok: true });
    } catch (err) {
      console.error("[WebPortal] Moderate thread error:", err.message);
      res.status(500).json({ ok: false, error: "Gagal memoderasi thread." });
    }
  });

  // ── DELETE THREAD ──
  app.delete("/api/forum/threads/:id", async (req, res) => {
    try {
      const user = await resolveUserContext(req, client);
      if (!user) return res.status(401).json({ ok: false, error: "Silakan login terlebih dahulu." });

      const threadId = Number(req.params.id);
      const [rows] = await pool.execute(
        "SELECT author_discord_id FROM web_forum_threads WHERE id = ? LIMIT 1",
        [threadId]
      );
      if (rows.length === 0) return res.status(404).json({ ok: false, error: "Thread tidak ditemukan." });

      if (!user.flags.isAdmin && rows[0].author_discord_id !== user.discordId) {
        return res.status(403).json({ ok: false, error: "Anda tidak berhak menghapus thread ini." });
      }

      await pool.execute("DELETE FROM web_forum_replies WHERE thread_id = ?", [threadId]);
      await pool.execute("DELETE FROM web_forum_threads WHERE id = ?", [threadId]);
      res.json({ ok: true });
    } catch (err) {
      console.error("[WebPortal] Delete thread error:", err.message);
      res.status(500).json({ ok: false, error: "Gagal menghapus thread." });
    }
  });

  // ── DELETE REPLY ──
  app.delete("/api/forum/replies/:id", async (req, res) => {
    try {
      const user = await resolveUserContext(req, client);
      if (!user) return res.status(401).json({ ok: false, error: "Silakan login terlebih dahulu." });

      const replyId = Number(req.params.id);
      const [rows] = await pool.execute(
        "SELECT author_discord_id FROM web_forum_replies WHERE id = ? LIMIT 1",
        [replyId]
      );
      if (rows.length === 0) return res.status(404).json({ ok: false, error: "Balasan tidak ditemukan." });

      if (!user.flags.isAdmin && rows[0].author_discord_id !== user.discordId) {
        return res.status(403).json({ ok: false, error: "Anda tidak berhak menghapus balasan ini." });
      }

      await pool.execute("DELETE FROM web_forum_replies WHERE id = ?", [replyId]);
      res.json({ ok: true });
    } catch (err) {
      console.error("[WebPortal] Delete reply error:", err.message);
      res.status(500).json({ ok: false, error: "Gagal menghapus balasan." });
    }
  });
}

module.exports = { registerWebPortal };
