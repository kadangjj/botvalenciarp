// ============================================
// FILE: sticky.js
// ============================================
const { Events } = require("discord.js");

let stickyData = {
  messageId: null,
  cooldown: false,
};

const STICKY_CONFIG = {
  channelId: "1332506776368582670",
  cooldownTime: 5000,
  keywords: ["ip", "server", "ucp"],
  message: `📌 **Stickied Message**
Halo! Sebelum tanya-tanya, pastiin dulu kalian baca ini ya:
- <#1443947036314566656> — Info & Peraturan Server
- <#1443919005151662191> — Cara Ambil IP Address
- <#1332506776368582670> — Tempat Tanya Admin & Diskusi

Biar nggak bingung, baca dulu baru tanya. Thanks! 🙌`,
};

async function sendSticky(channel, triggeredBy) {
  if (stickyData.cooldown) return;
  stickyData.cooldown = true;

  try {
    if (stickyData.messageId) {
      const oldMsg = await channel.messages.fetch(stickyData.messageId).catch(() => null);
      if (oldMsg) await oldMsg.delete().catch(() => {});
    }

    const newMsg = await channel.send(STICKY_CONFIG.message);
    stickyData.messageId = newMsg.id;

    const now = new Date().toLocaleString("id-ID", { timeZone: "Asia/Jakarta" });
    console.log(`[STICKY] Sent at ${now} | Triggered by: ${triggeredBy}`);
  } catch (err) {
    console.error("[STICKY] Error:", err.message);
  } finally {
    setTimeout(() => {
      stickyData.cooldown = false;
    }, STICKY_CONFIG.cooldownTime);
  }
}

function initStickySystem(client) {
  client.once(Events.ClientReady, async () => {
    console.log(`[STICKY] System initialized | Keywords: ${STICKY_CONFIG.keywords.join(", ")}`);
    const channel = await client.channels.fetch(STICKY_CONFIG.channelId).catch(() => null);
    if (channel) {
      console.log("[STICKY] Channel found and ready.");
    } else {
      console.error("[STICKY] Channel not found! ID:", STICKY_CONFIG.channelId);
    }
  });

  client.on(Events.MessageCreate, async (message) => {
    if (message.author.bot) return;
    if (message.channel.id !== STICKY_CONFIG.channelId) return;

    const content = message.content.toLowerCase();
    const triggeredKeyword = STICKY_CONFIG.keywords.find((keyword) =>
      content.includes(keyword)
    );

    if (triggeredKeyword) {
      await sendSticky(message.channel, message.author.tag);
    }
  });
}

module.exports = { initStickySystem };
