import crypto from "node:crypto";

const PREFIX = "enc:v1:";

function getEncryptionKey() {
  const rawSecret = process.env.JWT_SECRET || "dev-local-iti-room-reservation-secret-key";
  return crypto.createHash("sha256").update(rawSecret).digest();
}

export function encryptSecret(plaintext) {
  const text = String(plaintext ?? "");
  if (!text) return "";

  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptSecret(stored) {
  const value = String(stored ?? "");
  if (!value) return "";
  if (!value.startsWith(PREFIX)) {
    return value;
  }

  try {
    const parts = value.slice(PREFIX.length).split(":");
    if (parts.length !== 3) return "";
    const iv = Buffer.from(parts[0], "base64");
    const tag = Buffer.from(parts[1], "base64");
    const encrypted = Buffer.from(parts[2], "base64");
    const decipher = crypto.createDecipheriv("aes-256-gcm", getEncryptionKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
  } catch {
    return "";
  }
}
