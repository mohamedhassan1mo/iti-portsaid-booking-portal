import { query, queryOne } from "../db.js";
import { isSmtpConfigured, sendEmailDetailed } from "./emailService.js";
import { decryptSecret, encryptSecret } from "./secretCrypto.js";
import { detectLatestTelegramChat, sendTelegramMessage } from "./telegramService.js";

const KEYS = {
  MANAGER_EMAIL: "manager_alert_email",
  TELEGRAM_BOT_TOKEN: "telegram_bot_token",
  TELEGRAM_CHAT_ID: "telegram_chat_id",
  EMAIL_ENABLED: "manager_email_enabled",
  TELEGRAM_ENABLED: "manager_telegram_enabled",
  SMTP_HOST: "smtp_host",
  SMTP_PORT: "smtp_port",
  SMTP_USER: "smtp_user",
  SMTP_PASS: "smtp_pass",
  SMTP_FROM: "smtp_from",
};

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

async function getSetting(key) {
  const row = await queryOne("SELECT value FROM app_settings WHERE key = $1", [key]);
  return row ? row.value : null;
}

async function setSetting(key, value) {
  const nowIso = new Date().toISOString();
  const val = value === null || value === undefined ? "" : String(value);
  const existing = await queryOne("SELECT key FROM app_settings WHERE key = $1", [key]);
  if (existing) {
    await query("UPDATE app_settings SET value = $1, updated_at = $2 WHERE key = $3", [val, nowIso, key]);
  } else {
    await query("INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, $3)", [key, val, nowIso]);
  }
}

async function getInternalAlertConfig() {
  const adminUser = await queryOne("SELECT email FROM users WHERE role = 'Admin' LIMIT 1");
  const [
    dbEmail,
    dbToken,
    dbChatId,
    dbEmailEnabled,
    dbTelegramEnabled,
    dbSmtpHost,
    dbSmtpPort,
    dbSmtpUser,
    dbSmtpPass,
    dbSmtpFrom,
  ] = await Promise.all([
    getSetting(KEYS.MANAGER_EMAIL),
    getSetting(KEYS.TELEGRAM_BOT_TOKEN),
    getSetting(KEYS.TELEGRAM_CHAT_ID),
    getSetting(KEYS.EMAIL_ENABLED),
    getSetting(KEYS.TELEGRAM_ENABLED),
    getSetting(KEYS.SMTP_HOST),
    getSetting(KEYS.SMTP_PORT),
    getSetting(KEYS.SMTP_USER),
    getSetting(KEYS.SMTP_PASS),
    getSetting(KEYS.SMTP_FROM),
  ]);

  const managerEmail = (dbEmail || process.env.MANAGER_ALERT_EMAIL || adminUser?.email || "").trim();
  const telegramBotToken = (decryptSecret(dbToken) || process.env.TELEGRAM_BOT_TOKEN || "").trim();
  const telegramChatId = (dbChatId || process.env.TELEGRAM_CHAT_ID || "").trim();
  const emailEnabled = dbEmailEnabled === null ? true : dbEmailEnabled !== "false";
  const telegramEnabled = dbTelegramEnabled === null ? true : dbTelegramEnabled !== "false";

  const smtpHost = (dbSmtpHost || process.env.SMTP_HOST || "").trim();
  const smtpPort = Number(dbSmtpPort || process.env.SMTP_PORT || 587);
  const smtpUser = (dbSmtpUser || process.env.SMTP_USER || "").trim();
  const smtpPass = (decryptSecret(dbSmtpPass) || process.env.SMTP_PASS || "").trim();
  const smtpFrom = (dbSmtpFrom || process.env.SMTP_FROM || smtpUser || "").trim();

  return {
    managerEmail,
    telegramBotToken,
    telegramChatId,
    emailEnabled,
    telegramEnabled,
    smtpHost,
    smtpPort,
    smtpUser,
    smtpPass,
    smtpFrom,
    smtpConfigured: isSmtpConfigured({ host: smtpHost, port: smtpPort, user: smtpUser, pass: smtpPass }),
    telegramConfigured: Boolean(telegramBotToken && telegramChatId),
  };
}

export async function getManagerAlertConfig() {
  const cfg = await getInternalAlertConfig();
  return {
    managerEmail: cfg.managerEmail,
    telegramChatId: cfg.telegramChatId,
    hasBotToken: Boolean(cfg.telegramBotToken),
    emailEnabled: cfg.emailEnabled,
    telegramEnabled: cfg.telegramEnabled,
    smtpHost: cfg.smtpHost,
    smtpPort: String(cfg.smtpPort || 587),
    smtpUser: cfg.smtpUser,
    smtpFrom: cfg.smtpFrom,
    hasSmtpPass: Boolean(cfg.smtpPass),
    smtpConfigured: cfg.smtpConfigured,
    telegramConfigured: cfg.telegramConfigured,
  };
}

export async function saveManagerAlertConfig({
  managerEmail,
  telegramBotToken,
  telegramChatId,
  emailEnabled,
  telegramEnabled,
  clearBotToken,
  smtpHost,
  smtpPort,
  smtpUser,
  smtpPass,
  smtpFrom,
}) {
  if (managerEmail !== undefined) {
    await setSetting(KEYS.MANAGER_EMAIL, String(managerEmail).trim());
  }
  if (clearBotToken === true) {
    await setSetting(KEYS.TELEGRAM_BOT_TOKEN, "");
  } else if (telegramBotToken !== undefined && String(telegramBotToken).trim() !== "") {
    await setSetting(KEYS.TELEGRAM_BOT_TOKEN, encryptSecret(String(telegramBotToken).trim()));
  }
  if (telegramChatId !== undefined) {
    await setSetting(KEYS.TELEGRAM_CHAT_ID, String(telegramChatId).trim());
  }
  if (emailEnabled !== undefined) {
    await setSetting(KEYS.EMAIL_ENABLED, emailEnabled ? "true" : "false");
  }
  if (telegramEnabled !== undefined) {
    await setSetting(KEYS.TELEGRAM_ENABLED, telegramEnabled ? "true" : "false");
  }
  if (smtpHost !== undefined) {
    await setSetting(KEYS.SMTP_HOST, String(smtpHost).trim());
  }
  if (smtpPort !== undefined && String(smtpPort).trim() !== "") {
    await setSetting(KEYS.SMTP_PORT, String(Number(smtpPort) || 587));
  }
  if (smtpUser !== undefined) {
    await setSetting(KEYS.SMTP_USER, String(smtpUser).trim());
  }
  if (smtpPass !== undefined && String(smtpPass).trim() !== "") {
    await setSetting(KEYS.SMTP_PASS, encryptSecret(String(smtpPass).trim()));
  }
  if (smtpFrom !== undefined) {
    await setSetting(KEYS.SMTP_FROM, String(smtpFrom).trim());
  }

  return getManagerAlertConfig();
}

export async function autoDetectAndSaveTelegramChat(optionalBotToken) {
  const tokenToSave = String(optionalBotToken || "").trim();
  if (tokenToSave) {
    await setSetting(KEYS.TELEGRAM_BOT_TOKEN, encryptSecret(tokenToSave));
  }
  const cfg = await getInternalAlertConfig();
  const detected = await detectLatestTelegramChat(cfg.telegramBotToken);
  if (!detected.ok) {
    return detected;
  }

  await setSetting(KEYS.TELEGRAM_CHAT_ID, detected.chatId);
  await setSetting(KEYS.TELEGRAM_ENABLED, "true");

  await sendTelegramMessage({
    botToken: cfg.telegramBotToken,
    chatId: detected.chatId,
    text: "✅ <b>ITI Portsaid Booking Portal</b>\nTelegram alerts are now connected to the Manager account.",
  });

  return {
    ok: true,
    chatId: detected.chatId,
    displayName: detected.displayName,
    username: detected.username,
    config: await getManagerAlertConfig(),
  };
}

function buildAlertBodies({ title, message, details = {} }) {
  const portalUrl = `${process.env.APP_URL || "http://localhost:5173"}/requests`;
  const rows = [
    ["Reference", details.referenceCode],
    ["Type", details.bookingKind],
    ["Requester", details.requesterName],
    ["Organization / Entity", details.organization],
    ["Phone", details.phone],
    ["Space(s)", details.spaces],
    ["Date / Time", details.dateTime],
    ["Attendees", details.attendees !== undefined && details.attendees !== null ? String(details.attendees) : null],
  ].filter(([, val]) => val !== undefined && val !== null && String(val).trim() !== "");

  const textLines = [
    `ITI Portsaid Booking Portal — ${title}`,
    "",
    message,
    ...(rows.length ? ["", ...rows.map(([k, v]) => `${k}: ${v}`)] : []),
    "",
    `Review in Dashboard: ${portalUrl}`,
  ];

  const htmlRows = rows
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 10px;border-bottom:1px solid #eee;color:#555;font-weight:600;">${escapeHtml(k)}</td><td style="padding:6px 10px;border-bottom:1px solid #eee;color:#111;">${escapeHtml(v)}</td></tr>`
    )
    .join("");

  const html = `
    <div style="font-family:Arial,sans-serif;max-width:600px;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;">
      <div style="background:#961d2c;color:#fff;padding:16px 20px;">
        <div style="font-size:12px;opacity:0.85;">ITI Portsaid Booking Portal</div>
        <h2 style="margin:4px 0 0;font-size:18px;">${escapeHtml(title)}</h2>
      </div>
      <div style="padding:18px 20px;">
        <p style="margin:0 0 14px;color:#1f2937;font-size:14px;">${escapeHtml(message)}</p>
        ${htmlRows ? `<table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:16px;">${htmlRows}</table>` : ""}
        <a href="${escapeHtml(portalUrl)}" style="display:inline-block;background:#961d2c;color:#fff;text-decoration:none;padding:10px 16px;border-radius:8px;font-size:13px;font-weight:bold;">
          Open Manager Review Queue
        </a>
      </div>
    </div>
  `;

  const telegramLines = [
    `<b>ITI Portsaid Booking Portal</b>`,
    `<b>${escapeHtml(title)}</b>`,
    ``,
    escapeHtml(message),
    ...(rows.length ? [``, ...rows.map(([k, v]) => `<b>${escapeHtml(k)}:</b> ${escapeHtml(v)}`)] : []),
    ``,
    `<a href="${escapeHtml(portalUrl)}">Open Review Queue</a>`,
  ];

  return {
    subject: `[ITI Portsaid Booking Portal] ${title}${details.referenceCode ? ` (${details.referenceCode})` : ""}`,
    text: textLines.join("\n"),
    html,
    telegramText: telegramLines.join("\n"),
  };
}

/**
 * Sends external Email + Telegram alerts strictly to the sole ITI Manager account.
 * Never throws; returns per-channel delivery results.
 */
export async function notifyManagerExternal({ title, message, details = {} }) {
  const cfg = await getInternalAlertConfig();
  const bodies = buildAlertBodies({ title, message, details: details || {} });

  let emailSent = false;
  let emailError = null;
  let telegramSent = false;
  let telegramError = null;

  const tasks = [];

  if (cfg.emailEnabled) {
    if (!cfg.smtpConfigured) {
      emailError = "SMTP settings are not configured yet.";
    } else if (!cfg.managerEmail) {
      emailError = "Manager alert email is empty.";
    } else {
      tasks.push(
        sendEmailDetailed({
          to: cfg.managerEmail,
          subject: bodies.subject,
          text: bodies.text,
          html: bodies.html,
          smtp: {
            host: cfg.smtpHost,
            port: cfg.smtpPort,
            user: cfg.smtpUser,
            pass: cfg.smtpPass,
            from: cfg.smtpFrom,
          },
        }).then((res) => {
          emailSent = res.ok;
          if (!res.ok) emailError = res.error;
        })
      );
    }
  }

  if (cfg.telegramEnabled) {
    if (!cfg.telegramConfigured) {
      telegramError = "Telegram Bot Token or Chat ID is not configured.";
    } else {
      tasks.push(
        sendTelegramMessage({
          botToken: cfg.telegramBotToken,
          chatId: cfg.telegramChatId,
          text: bodies.telegramText,
        }).then((res) => {
          telegramSent = res.ok;
          if (!res.ok) telegramError = res.error;
        })
      );
    }
  }

  await Promise.allSettled(tasks);
  return { emailSent, telegramSent, emailError, telegramError };
}
