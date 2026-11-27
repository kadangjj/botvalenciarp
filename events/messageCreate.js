const fs = require("fs");
const path = require("path");

const FAQ_PATH = path.join(__dirname, "../data/faq.json");
const config = require("../config.json");

const FAQ_CHANNEL_ID = config.channels.Faqchannel;

module.exports = {
  name: "messageCreate",
  async execute(message) {
    if (!message.guild || message.author.bot) {
      return;
    }

    if (message.channel.id !== FAQ_CHANNEL_ID) {
      return;
    }

    let faqData = [];
    if (fs.existsSync(FAQ_PATH)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(FAQ_PATH, "utf8"));
        if (Array.isArray(parsed)) faqData = parsed;
      } catch (err) {
        console.error("[FAQ] Error parsing faq.json:", err.message);
        return;
      }
    } else {
      return;
    }

    const question = message.content.trim().toLowerCase();
    if (!question) {
      return;
    }

    const foundFAQ = faqData.find(
      (faq) =>
        faq &&
        typeof faq.question === "string" &&
        faq.question.toLowerCase() === question
    );

    if (foundFAQ && foundFAQ.answer) {
      await message.reply(foundFAQ.answer).catch((err) => {
        console.error("[FAQ] Failed to reply:", err.message);
      });
    }
  },
};
