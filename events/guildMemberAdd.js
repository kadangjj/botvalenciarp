const { Events, EmbedBuilder } = require("discord.js");
const config = require("../config.json");

function formatCreatedDate(date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Jakarta",
    month: "2-digit",
    day: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);

  const get = (type) => parts.find((p) => p.type === type)?.value || "00";
  return `${get("month")}/${get("day")}/${get("year")} ${get("hour")}:${get("minute")}`;
}

module.exports = {
  name: Events.GuildMemberAdd,
  async execute(member, client) {
    const channelId = config.channels?.memberLog;
    if (!channelId) return;

    try {
      const channel = await client.channels.fetch(channelId).catch(() => null);
      if (!channel || !channel.isTextBased()) return;

      const createdAt = member.user.createdAt;
      const daysAgo = Math.max(
        0,
        Math.floor((Date.now() - createdAt.getTime()) / (1000 * 60 * 60 * 24))
      );
      const createdStr = formatCreatedDate(createdAt);

      const embed = new EmbedBuilder()
        .setColor("#43B581")
        .setTitle(member.user.username)
        .setThumbnail(member.user.displayAvatarURL({ extension: "png", size: 256 }))
        .setDescription(
          `Just joined **${member.guild.name}**\n` +
            `There are now **${member.guild.memberCount}** members.\n\n` +
            `User created on **${createdStr}**\n` +
            `That's **${daysAgo}** ${daysAgo === 1 ? "day" : "days"} ago`
        );

      await channel.send({ embeds: [embed] });
    } catch (err) {
      console.error("[MemberLog] Error on guildMemberAdd:", err.message);
    }
  },
};
