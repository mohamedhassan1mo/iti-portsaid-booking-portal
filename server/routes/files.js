import express from "express";
import jwt from "jsonwebtoken";
import { authenticate, authorizeRoles } from "../middleware/auth.js";
import {
  getDbStoredFilesStats,
  getStoredFile,
  migrateDatabaseFilesToDrive,
  storeAttendeeList,
} from "../services/fileService.js";
import {
  getDriveConfig,
  saveDriveConfig,
  testGoogleDriveConnection,
} from "../services/googleDriveService.js";

const router = express.Router();
const JWT_SECRET = process.env.JWT_SECRET || "dev-local-iti-room-reservation-secret-key";

function resolveUploadSubfolder(user, requestedSubfolder) {
  const cleanOverride = String(requestedSubfolder || "")
    .trim()
    .replace(/[/\\:*?"<>|]+/g, "_");
  if (user?.role === "Admin" && cleanOverride) {
    return cleanOverride;
  }
  const internalRoles = new Set(["EntityRep", "Instructor", "Admin"]);
  const entityName = String(user?.entityName || "").trim();
  if (internalRoles.has(user?.role) && entityName && entityName.toLowerCase() !== "shared building") {
    return entityName.replace(/[/\\:*?"<>|]+/g, "_");
  }
  return "External Events";
}

/**
 * Upload an attendee list (PDF / Excel / CSV <= 4MB) via JSON base64 payload.
 */
router.post("/upload", authenticate, async (req, res) => {
  try {
    const fileName = String(req.body?.fileName || "").trim();
    const mimeType = String(req.body?.mimeType || "application/octet-stream");
    const dataBase64 = String(req.body?.dataBase64 || "");

    if (!fileName || !dataBase64) {
      return res.status(400).json({ error: "fileName and dataBase64 are required." });
    }

    const cleanBase64 = dataBase64.includes(",") ? dataBase64.split(",").pop() : dataBase64;
    const buffer = Buffer.from(cleanBase64, "base64");
    const eventTitle = String(req.body?.eventTitle || "").trim();
    const eventDate = String(req.body?.eventDate || "").trim();
    const subfolderName = resolveUploadSubfolder(req.user, req.body?.subfolderName);

    const stored = await storeAttendeeList({
      fileName,
      mimeType,
      buffer,
      uploadedById: req.user.userId,
      eventTitle,
      eventDate,
      subfolderName,
    });

    return res.status(201).json(stored);
  } catch (err) {
    console.error("File upload error:", err);
    return res.status(400).json({ error: err.message || "File upload failed." });
  }
});

/**
 * Admin-only Google Drive folder & Apps Script bridge configuration.
 */
router.get("/drive-settings", authenticate, authorizeRoles("Admin"), async (_req, res) => {
  try {
    const [cfg, stats] = await Promise.all([getDriveConfig(), getDbStoredFilesStats()]);
    return res.json({
      ...cfg,
      dbFilesCount: stats.count,
      dbFilesBytes: stats.totalBytes,
    });
  } catch (err) {
    console.error("Get Drive settings error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.put("/drive-settings", authenticate, authorizeRoles("Admin"), async (req, res) => {
  try {
    const cfg = await saveDriveConfig(req.body || {});
    return res.json(cfg);
  } catch (err) {
    console.error("Save Drive settings error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.post("/drive-settings/test", authenticate, authorizeRoles("Admin"), async (_req, res) => {
  try {
    const result = await testGoogleDriveConnection();
    return res.json(result);
  } catch (err) {
    console.error("Test Drive connection error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.post("/drive-settings/migrate", authenticate, authorizeRoles("Admin"), async (req, res) => {
  try {
    const deleteFromDb = req.body?.deleteFromDb !== false;
    const result = await migrateDatabaseFilesToDrive({ deleteFromDb });
    return res.json(result);
  } catch (err) {
    console.error("Migrate DB files to Drive error:", err);
    return res.status(400).json({ error: err.message });
  }
});

/**
 * Download an attendee list stored in the database (supports Authorization header or ?token= for browser links).
 */
router.get("/:id", async (req, res) => {
  try {
    const authHeader = req.headers.authorization || "";
    const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : String(req.query.token || "");
    if (!token) {
      return res.status(401).json({ error: "Authentication required." });
    }
    try {
      jwt.verify(token, JWT_SECRET);
    } catch {
      return res.status(401).json({ error: "Invalid or expired token." });
    }

    const file = await getStoredFile(req.params.id);
    if (!file) {
      return res.status(404).json({ error: "File not found." });
    }

    const asciiFallback = String(file.fileName || "attendee-list")
      .replace(/[^\x20-\x7E]+/g, "_")
      .replace(/["\\]/g, "_");
    res.setHeader("Content-Type", file.mimeType);
    res.setHeader(
      "Content-Disposition",
      `attachment; filename="${asciiFallback || "attendee-list"}"; filename*=UTF-8''${encodeURIComponent(file.fileName)}`
    );
    return res.send(file.buffer);
  } catch (err) {
    console.error("File download error:", err);
    return res.status(400).json({ error: err.message });
  }
});

export default router;
