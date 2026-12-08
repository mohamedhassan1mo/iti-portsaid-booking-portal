import nodemailer from "nodemailer";

function resolveSmtp(smtpOverride = {}) {
  const host = String(smtpOverride.host || process.env.SMTP_HOST || "").trim();
  const port = Number(smtpOverride.port || process.env.SMTP_PORT || 587);
  const user = String(smtpOverride.user || process.env.SMTP_USER || "").trim();
  const pass = String(smtpOverride.pass || process.env.SMTP_PASS || "").trim();
  const from = String(smtpOverride.from || process.env.SMTP_FROM || user || "").trim();
  return { host, port, user, pass, from };
}

export function isSmtpConfigured(smtpOverride = {}) {
  const { host, user, pass } = resolveSmtp(smtpOverride);
  return Boolean(host && user && pass);
}

/**
 * Send transactional email via SMTP and return detailed status { ok, error }.
 */
export async function sendEmailDetailed({ to, subject, html, text, smtp }) {
  const cfg = resolveSmtp(smtp);
  if (!cfg.host || !cfg.user || !cfg.pass) {
    return { ok: false, error: "SMTP host, email/username, or password is not configured." };
  }
  if (!to) {
    return { ok: false, error: "Recipient email is empty." };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.port === 465,
      auth: {
        user: cfg.user,
        pass: cfg.pass,
      },
    });

    await transporter.sendMail({
      from: cfg.from || cfg.user,
      to,
      subject,
      text,
      html,
    });
    return { ok: true };
  } catch (err) {
    console.error("Email delivery failed:", err);
    return { ok: false, error: err.message || "SMTP delivery failed." };
  }
}

/**
 * Send transactional email via SMTP when configured; otherwise no-op cleanly.
 */
export async function sendEmail({ to, subject, html, text, smtp }) {
  const res = await sendEmailDetailed({ to, subject, html, text, smtp });
  return res.ok;
}
