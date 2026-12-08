import { query, queryOne } from "../db.js";
import { decryptSecret, encryptSecret } from "./secretCrypto.js";

const KEYS = {
  ENABLED: "gdrive_enabled",
  FOLDER_URL: "gdrive_folder_url",
  FOLDER_ID: "gdrive_folder_id",
  WEBAPP_URL: "gdrive_webapp_url",
  SECRET: "gdrive_secret",
};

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

/**
 * Extracts a Google Drive folder ID from a full folder link or raw folder ID.
 * Supports links such as:
 * - https://drive.google.com/drive/folders/1AbCdEf...
 * - https://drive.google.com/drive/u/0/folders/1AbCdEf...?usp=sharing
 * - https://drive.google.com/open?id=1AbCdEf...
 */
export function extractGoogleDriveFolderId(input) {
  const raw = String(input || "").trim();
  if (!raw) return "";

  const folderMatch = raw.match(/\/folders\/([a-zA-Z0-9_-]{10,})/);
  if (folderMatch) return folderMatch[1];

  const idMatch = raw.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (idMatch) return idMatch[1];

  if (/^[a-zA-Z0-9_-]{10,}$/.test(raw) && !raw.includes("http")) {
    return raw;
  }

  return "";
}

async function getInternalDriveConfig() {
  const [dbEnabled, dbFolderUrl, dbFolderId, dbWebAppUrl, dbSecret] = await Promise.all([
    getSetting(KEYS.ENABLED),
    getSetting(KEYS.FOLDER_URL),
    getSetting(KEYS.FOLDER_ID),
    getSetting(KEYS.WEBAPP_URL),
    getSetting(KEYS.SECRET),
  ]);

  const folderUrl = (dbFolderUrl || "").trim();
  const folderId = (dbFolderId || process.env.GDRIVE_FOLDER_ID || extractGoogleDriveFolderId(folderUrl) || "").trim();
  const webAppUrl = (dbWebAppUrl || process.env.GDRIVE_WEBAPP_URL || "").trim();
  const secret = (decryptSecret(dbSecret) || process.env.GDRIVE_SECRET || "").trim();

  // Enabled defaults to true once both webAppUrl and folderId are present, unless explicitly set false
  const configured = Boolean(folderId && webAppUrl);
  const enabled = dbEnabled === null ? configured : dbEnabled === "true";

  return {
    enabled,
    folderUrl: folderUrl || (folderId ? `https://drive.google.com/drive/folders/${folderId}` : ""),
    folderId,
    webAppUrl,
    secret,
    configured,
  };
}

export async function getDriveConfig() {
  const cfg = await getInternalDriveConfig();
  return {
    enabled: cfg.enabled,
    folderUrl: cfg.folderUrl,
    folderId: cfg.folderId,
    webAppUrl: cfg.webAppUrl,
    hasSecret: Boolean(cfg.secret),
    configured: cfg.configured,
  };
}

export async function saveDriveConfig({ enabled, folderUrl, webAppUrl, secret }) {
  if (folderUrl !== undefined) {
    const trimmedUrl = String(folderUrl).trim();
    if (!trimmedUrl) {
      await setSetting(KEYS.FOLDER_URL, "");
      await setSetting(KEYS.FOLDER_ID, "");
    } else {
      const extracted = extractGoogleDriveFolderId(trimmedUrl);
      if (!extracted) {
        throw new Error("Invalid Google Drive folder link or ID. Paste the full folder URL from drive.google.com.");
      }
      await setSetting(KEYS.FOLDER_URL, trimmedUrl);
      await setSetting(KEYS.FOLDER_ID, extracted);
    }
  }

  if (webAppUrl !== undefined) {
    await setSetting(KEYS.WEBAPP_URL, String(webAppUrl).trim());
  }

  if (secret !== undefined && String(secret).trim() !== "") {
    await setSetting(KEYS.SECRET, encryptSecret(String(secret).trim()));
  }

  if (enabled !== undefined) {
    await setSetting(KEYS.ENABLED, enabled ? "true" : "false");
  }

  return getDriveConfig();
}

export async function isGoogleDriveActive() {
  const cfg = await getInternalDriveConfig();
  return Boolean(cfg.enabled && cfg.configured);
}

async function callDriveAppsScript(cfg, payload) {
  const res = await fetch(cfg.webAppUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    redirect: "follow",
    body: JSON.stringify({
      ...payload,
      secret: cfg.secret,
    }),
  });

  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`Unexpected response from Google Apps Script (HTTP ${res.status}). Make sure Web App access is set to "Anyone".`);
  }

  if (!res.ok || data?.ok === false) {
    throw new Error(data?.error || `Google Drive request failed (HTTP ${res.status}).`);
  }
  return data;
}

export async function uploadToGoogleDrive({ fileName, mimeType, buffer, subfolderName = "" }) {
  const cfg = await getInternalDriveConfig();
  if (!cfg.enabled || !cfg.configured) {
    throw new Error("Google Drive storage is not configured.");
  }

  const data = await callDriveAppsScript(cfg, {
    action: "upload",
    folderId: cfg.folderId,
    subfolderName: String(subfolderName || "").trim(),
    fileName,
    mimeType,
    dataBase64: buffer.toString("base64"),
  });

  if (!data.fileId) {
    throw new Error("Google Drive did not return a fileId.");
  }

  return {
    fileId: String(data.fileId),
    fileName: data.fileName || fileName,
    mimeType: data.mimeType || mimeType,
  };
}

export async function downloadFromGoogleDrive(driveFileId) {
  const cfg = await getInternalDriveConfig();
  if (!cfg.webAppUrl) {
    return null;
  }

  const data = await callDriveAppsScript(cfg, {
    action: "download",
    fileId: driveFileId,
  });

  if (!data?.dataBase64) return null;
  return {
    id: `gdrive_${driveFileId}`,
    fileName: data.fileName || "attendee-list",
    mimeType: data.mimeType || "application/octet-stream",
    buffer: Buffer.from(data.dataBase64, "base64"),
  };
}

export async function testGoogleDriveConnection() {
  const cfg = await getInternalDriveConfig();
  if (!cfg.webAppUrl || !cfg.folderId) {
    return {
      ok: false,
      error: "Please enter both the Google Drive Folder Link and Apps Script Web App URL first.",
    };
  }

  try {
    const data = await callDriveAppsScript(cfg, {
      action: "ping",
      folderId: cfg.folderId,
    });
    return {
      ok: true,
      folderName: data.folderName || cfg.folderId,
    };
  } catch (err) {
    return {
      ok: false,
      error: err.message || "Google Drive connection test failed.",
    };
  }
}
