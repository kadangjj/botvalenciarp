const {
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ActionRowBuilder,
  EmbedBuilder,
  MessageFlags,
} = require("discord.js");
const fs = require("fs");
const path = require("path");
const moment = require("moment-timezone");
const config = require("../../config.json");

module.exports = {
  customId: "update-log-modal",
  async execute(interaction) {
    const version = interaction.fields.getTextInputValue("version");
    const logs = interaction.fields.getTextInputValue("logs");

    // Format logs dengan bullet points
    const formattedLogs = logs
      .split("|")
      .map((item) => {
        const trimmedItem = item.trim();
        return trimmedItem.startsWith("+") || trimmedItem.startsWith("-")
          ? trimmedItem
          : `+ ${trimmedItem}`;
      })
      .join("\n");

    const timestamp = moment().tz("Asia/Jakarta").format("YYYY-MM-DD HH:mm:ss");

    const updateData = {
      version: version,
      log: formattedLogs,
      timestamp: timestamp,
    };

    const dataPath = path.join(__dirname, "../", "../", "data", "updates.json");

    fs.readFile(dataPath, "utf8", async (err, data) => {
      let jsonData = { updates: [] };

      if (!err && data) {
        try {
          jsonData = JSON.parse(data);
        } catch (parseErr) {
          console.error("Error parsing JSON:", parseErr);
        }
      }

      const existingUpdate = jsonData.updates.find(
        (update) => update.version === version
      );

      if (existingUpdate) {
        await interaction.reply({
          embeds: [
            new EmbedBuilder()
              .setColor(0xff0000)
              .setDescription(`Versi **${version}** sudah ada dalam daftar update!`),
          ],
          flags: MessageFlags.Ephemeral,
        });
        return;
      }

      jsonData.updates.push(updateData);

      fs.writeFile(dataPath, JSON.stringify(jsonData, null, 2), async (err) => {
        if (err) {
          console.error("Error saving update:", err);
          await interaction.reply({
            embeds: [
              new EmbedBuilder()
                .setColor(0xff0000)
                .setDescription("Terjadi kesalahan saat menyimpan update."),
            ],
            flags: MessageFlags.Ephemeral,
          });
          return;
        }

        console.log("Update saved successfully!");

        // Reply ke interaction dulu
        await interaction.reply({
          embeds: [
            new EmbedBuilder()
              .setColor(0x00ff00)
              .setDescription(`Update version **${version}** telah disimpan dengan sukses!`),
          ],
          flags: MessageFlags.Ephemeral,
        });

        // Kirim embed ke update logs channel
        try {
          const updateChannel = interaction.client.channels.cache.get(
            config.channels.updateLogs
          );

          if (!updateChannel) {
            console.error("Update channel not found! Channel ID:", config.channels.updateLogs);
            return;
          }

          // PERBAIKAN: Definisikan ICON_URL (mengambil icon server atau foto bot)
          // Jika mau pakai link manual, ganti baris di bawah menjadi:
          // const ICON_URL = "https://link-logo-kamu.png";
          const ICON_URL =
            interaction.guild?.iconURL() ||
            interaction.client.user.displayAvatarURL();

          // Buat embed dengan styling seperti di gambar
          const embed = new EmbedBuilder()
            .setAuthor({
              name: interaction.user.username,
              iconURL: interaction.user.displayAvatarURL(),
            })
            .setTitle(`VC ${version} Forge`)
            .setDescription(`\`\`\`diff\n${formattedLogs}\nand some minor bug fixes.\n\`\`\``)
            .setColor("#2b2d31")
            .setFooter({
              text: "GTA: Valen County • Still High",
              iconURL: ICON_URL,
            })
            .setTimestamp();

          await updateChannel.send({ embeds: [embed] });
          console.log("Update log sent successfully!");
        } catch (error) {
          console.error("Error sending update log to channel:");
          console.error("Error:", error);
        }
      });
    });
  },
};