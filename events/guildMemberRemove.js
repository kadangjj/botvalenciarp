const { Events, EmbedBuilder } = require("discord.js");
const config = require("../config.json");

module.exports = {
  name: Events.GuildMemberRemove,
  async execute(member, client) {
    const channelId = config.channels?.memberLog;
    if (!channelId) return;

    try {
      const channel = await client.channels.fetch(channelId).catch(() => null);
      if (!channel || !channel.isTextBased()) return;

      const username = member.user ? member.user.username : "Unknown User";
      const avatarUrl = member.user
        ? member.user.displayAvatarURL({ extension: "png", size: 256 })
        : undefined;

      const embed = new EmbedBuilder()
        .setColor("#FAA61A")
        .setTitle(username)
        .setDescription(
          `Just left **${member.guild.name}**\n` +
            `There are now **${member.guild.memberCount}** members.`
        );

      if (avatarUrl) embed.setThumbnail(avatarUrl);

      await channel.send({ embeds: [embed] });
    } catch (err) {
      console.error("[MemberLog] Error on guildMemberRemove:", err.message);
    }
  },
};
