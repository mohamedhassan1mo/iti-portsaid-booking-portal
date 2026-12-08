/**
 * Send a Telegram Bot API message without throwing on network/config failures.
 */
export async function sendTelegramMessage({ botToken, chatId, text, parseMode = "HTML" }) {
  const token = String(botToken || "").trim();
  const chat = String(chatId || "").trim();

  if (!token || !chat) {
    return { ok: false, error: "Telegram bot token or chat ID is not configured." };
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chat,
        text,
        parse_mode: parseMode,
        disable_web_page_preview: true,
      }),
    });

    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      const description = data.description || `HTTP ${res.status}`;
      console.error("Telegram delivery failed:", description);
      return { ok: false, error: description };
    }

    return { ok: true };
  } catch (err) {
    console.error("Telegram request error:", err);
    return { ok: false, error: err.message || "Telegram network error." };
  }
}

/**
 * Queries recent Telegram bot updates to auto-detect the Manager's chat ID
 * after they tap Start in the bot.
 */
export async function detectLatestTelegramChat(botToken) {
  const token = String(botToken || "").trim();
  if (!token) {
    return { ok: false, error: "Please enter your Telegram Bot Token first." };
  }

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/getUpdates?limit=20`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.ok === false) {
      return { ok: false, error: data.description || `Telegram API error (${res.status}).` };
    }

    const updates = Array.isArray(data.result) ? [...data.result].reverse() : [];
    for (const u of updates) {
      const chat = u.message?.chat || u.edited_message?.chat || u.my_chat_member?.chat;
      if (chat?.id !== undefined && chat?.id !== null) {
        const fullName = [chat.first_name, chat.last_name].filter(Boolean).join(" ").trim();
        return {
          ok: true,
          chatId: String(chat.id),
          displayName: fullName || chat.title || chat.username || String(chat.id),
          username: chat.username || null,
        };
      }
    }

    return {
      ok: false,
      error: "No /start message found yet. Open your bot in Telegram on the Manager's phone, tap Start, then click Auto-Detect again.",
    };
  } catch (err) {
    console.error("Telegram getUpdates error:", err);
    return { ok: false, error: err.message || "Failed to contact Telegram." };
  }
}
