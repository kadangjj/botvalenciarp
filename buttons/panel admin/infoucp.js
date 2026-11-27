const {
  EmbedBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ActionRowBuilder,
  MessageFlags,
} = require("discord.js");
const config = require("../../config.json");

module.exports = {
  customId: "infoUCP",

  async execute(interaction) {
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

    // CustomId modal-nya disamain statis "modal_infoUCP" biar kebaca handler modal lo!
    const modal = new ModalBuilder()
      .setCustomId("modal_infoUCP")
      .setTitle("Lacak Informasi UCP");

    const ucpInput = new TextInputBuilder()
      .setCustomId("ucpName")
      .setLabel("Nama Akun UCP")
      .setPlaceholder("Masukkan nama UCP yang ingin diperiksa...")
      .setStyle(TextInputStyle.Short)
      .setRequired(true);

    modal.addComponents(new ActionRowBuilder().addComponents(ucpInput));

    await interaction.showModal(modal);
  },
};