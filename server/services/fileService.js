import crypto from "node:crypto";
import path from "node:path";
import { query, queryOne } from "../db.js";
import {
  downloadFromGoogleDrive,
  isGoogleDriveActive,
  uploadToGoogleDrive,
} from "./googleDriveService.js";

const ALLOWED_EXTENSIONS = new Set([".pdf", ".xlsx", ".xls", ".csv"]);
const MAX_FILE_BYTES = 4 * 1024 * 1024; // 4 MB (fits safely inside Vercel 4.5 MB body cap)

export function sanitizeFolderPath(rawPath) {
  return String(rawPath || "")
    .split("/")
    .map((seg) => seg.trim().replace(/[\\:*?"<>|]+/g, "_"))
    .filter(Boolean)
    .join("/");
}

/**
 * Resolves the organized Google Drive folder path for any user:
 * - Internal entities (ITI, Creativa, NTI) -> "<EntityName>"
 * - Student Activities -> "Student Activities/<Activity Name>"
 * - Other external events -> "External Events"
 */
export function resolveUserDriveSubfolder(user) {
  const internalRoles = new Set(["EntityRep", "Instructor", "Admin"]);
  const entityName = String(user?.entityName || "").trim();
  if (internalRoles.has(user?.role) && entityName && entityName.toLowerCase() !== "shared building") {
    return sanitizeFolderPath(entityName) || "External Events";
  }

  if (user?.accountType === "StudentActivity") {
    const rawActivityName = String(user?.organizationName || user?.fullName || "General").trim();
    const cleanActivityName = sanitizeFolderPath(rawActivityName).replaceAll("/", "_") || "General";
    return `Student Activities/${cleanActivityName}`;
  }

  return "External Events";
}

export function validateAttendeeListFile(fileName, sizeBytes) {
  const safeName = path.basename(String(fileName || "attendee-list")).replace(/[/\\:*?"<>|]+/g, "_");
  const ext = path.extname(safeName).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new Error("Unsupported file type. Allowed formats: PDF, Excel (.xlsx, .xls), CSV.");
  }
  if (!sizeBytes || sizeBytes <= 0) {
    throw new Error("Uploaded file is empty.");
  }
  if (sizeBytes > MAX_FILE_BYTES) {
    throw new Error("File exceeds the 4 MB size limit.");
  }
  return safeName;
}

/**
 * Formats the saved file name using the event date + event title while preserving extension
 * and supporting both Arabic and English titles (e.g., "2026-12-20_AI_Summit.pdf").
 */
export function buildEventFileName(originalName, { eventTitle, eventDate } = {}) {
  const ext = path.extname(originalName).toLowerCase();

  let datePart = "";
  const rawDate = String(eventDate || "").trim();
  if (rawDate) {
    const isoMatch = rawDate.match(/^(\d{4}-\d{2}-\d{2})/);
    if (isoMatch) {
      datePart = isoMatch[1];
    } else {
      const parsed = new Date(rawDate);
      if (!Number.isNaN(parsed.getTime())) {
        datePart = parsed.toISOString().slice(0, 10);
      }
    }
  }

  const titlePart = String(eventTitle || "")
    .trim()
    .replace(/[/\\:*?"<>|]+/g, "_")
    .replace(/\s+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 60);

  if (!datePart && !titlePart) {
    return originalName;
  }

  const stem = [datePart, titlePart].filter(Boolean).join("_");
  return `${stem}${ext}`;
}

/**
 * Persist an uploaded attendee list using Google Drive when configured and enabled,
 * or safely inside Postgres/SQLite uploaded_files table otherwise.
 */
export async function storeAttendeeList({ fileName, mimeType, buffer, uploadedById, eventTitle, eventDate, subfolderName }) {
  const validatedName = validateAttendeeListFile(fileName, buffer.length);
  const finalName = buildEventFileName(validatedName, { eventTitle, eventDate });
  const contentType = mimeType || "application/octet-stream";
  const resolvedSubfolder = sanitizeFolderPath(subfolderName) || "External Events";

  if (await isGoogleDriveActive()) {
    const uploaded = await uploadToGoogleDrive({
      fileName: finalName,
      mimeType: contentType,
      buffer,
      subfolderName: resolvedSubfolder,
    });
    return {
      url: `/api/Files/gdrive_${uploaded.fileId}`,
      fileName: finalName,
      subfolderName: resolvedSubfolder,
      storage: "google-drive",
      driveFileId: uploaded.fileId,
    };
  }

  const fileId = crypto.randomUUID();
  await query(
    `INSERT INTO uploaded_files (id, file_name, mime_type, size_bytes, data_base64, uploaded_by_id, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      fileId,
      finalName,
      contentType,
      buffer.length,
      buffer.toString("base64"),
      uploadedById || null,
      new Date().toISOString(),
    ]
  );

  return {
    url: `/api/Files/${fileId}`,
    fileName: finalName,
    subfolderName: resolvedSubfolder,
    storage: "database",
  };
}

export async function getStoredFile(fileId) {
  const idStr = String(fileId || "");
  if (idStr.startsWith("gdrive_")) {
    const driveId = idStr.slice("gdrive_".length);
    return downloadFromGoogleDrive(driveId);
  }

  const row = await queryOne(
    "SELECT id, file_name, mime_type, size_bytes, data_base64 FROM uploaded_files WHERE id = $1",
    [idStr]
  );
  if (!row) return null;
  return {
    id: row.id,
    fileName: row.file_name,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    buffer: Buffer.from(row.data_base64, "base64"),
  };
}

export async function getDbStoredFilesStats() {
  const row = await queryOne(
    "SELECT COUNT(*) AS cnt, COALESCE(SUM(size_bytes), 0) AS total_bytes FROM uploaded_files"
  );
  return {
    count: Number(row?.cnt || 0),
    totalBytes: Number(row?.total_bytes || 0),
  };
}

/**
 * Migrates all attendee list files currently stored in the database (uploaded_files)
 * into organized entity subfolders on Google Drive, updates reservation links,
 * and optionally deletes migrated copies from the database to free space.
 */
export async function migrateDatabaseFilesToDrive({ deleteFromDb = true } = {}) {
  if (!(await isGoogleDriveActive())) {
    throw new Error("Please enable and configure Google Drive before migrating files.");
  }

  const filesRes = await query(
    "SELECT id, file_name, mime_type, size_bytes, data_base64, uploaded_by_id FROM uploaded_files ORDER BY created_at ASC"
  );

  let migrated = 0;
  let failed = 0;
  let freedBytes = 0;
  const errors = [];

  for (const file of filesRes.rows) {
    try {
      const legacyUrl = `/api/Files/${file.id}`;
      const reservation = await queryOne(
        `SELECT r.id, r.purpose, r.start_time, e.name AS entity_name
         FROM reservations r
         LEFT JOIN entities e ON r.entity_id = e.id
         WHERE r.attendee_list_url = $1
         LIMIT 1`,
        [legacyUrl]
      );

      let entityName = reservation?.entity_name || "";
      let uploaderRole = "";
      let uploaderAccountType = "";
      let uploaderOrgName = "";
      let uploaderFullName = "";
      if (file.uploaded_by_id) {
        const uploader = await queryOne(
          `SELECT u.role, u.account_type, u.organization_name, u.full_name, e.name AS entity_name
           FROM users u
           LEFT JOIN entities e ON u.entity_id = e.id
           WHERE u.id = $1`,
          [file.uploaded_by_id]
        );
        if (!entityName) entityName = uploader?.entity_name || "";
        uploaderRole = uploader?.role || "";
        uploaderAccountType = uploader?.account_type || "ExternalEvent";
        uploaderOrgName = uploader?.organization_name || "";
        uploaderFullName = uploader?.full_name || "";
      }

      const cleanEntity = String(entityName || "").trim();
      const isInternalEntity =
        cleanEntity &&
        cleanEntity.toLowerCase() !== "shared building" &&
        cleanEntity.toLowerCase() !== "external" &&
        (!uploaderRole || ["EntityRep", "Instructor", "Admin"].includes(uploaderRole));
      const subfolderName = isInternalEntity
        ? sanitizeFolderPath(cleanEntity)
        : resolveUserDriveSubfolder({
            role: uploaderRole || "Requester",
            entityName: cleanEntity,
            accountType: uploaderAccountType,
            organizationName: uploaderOrgName,
            fullName: uploaderFullName,
          });

      const alreadyDated = /^\d{4}-\d{2}-\d{2}_/.test(file.file_name);
      const finalName =
        reservation && !alreadyDated
          ? buildEventFileName(file.file_name, {
              eventTitle: reservation.purpose,
              eventDate: reservation.start_time,
            })
          : file.file_name;

      const uploaded = await uploadToGoogleDrive({
        fileName: finalName,
        mimeType: file.mime_type || "application/octet-stream",
        buffer: Buffer.from(file.data_base64, "base64"),
        subfolderName,
      });

      const newUrl = `/api/Files/gdrive_${uploaded.fileId}`;
      await query(
        `UPDATE reservations
         SET attendee_list_url = $1, attendee_list_name = $2, updated_at = $3
         WHERE attendee_list_url = $4`,
        [newUrl, finalName, new Date().toISOString(), legacyUrl]
      );
      await query(
        `UPDATE users
         SET saved_roster_url = $1, saved_roster_name = $2
         WHERE saved_roster_url = $3`,
        [newUrl, finalName, legacyUrl]
      );

      if (deleteFromDb) {
        await query("DELETE FROM uploaded_files WHERE id = $1", [file.id]);
        freedBytes += Number(file.size_bytes || 0);
      }

      migrated++;
    } catch (err) {
      failed++;
      errors.push(`${file.file_name}: ${err.message}`);
    }
  }

  return {
    total: filesRes.rows.length,
    migrated,
    failed,
    deletedFromDb: Boolean(deleteFromDb),
    freedBytes,
    errors,
    stats: await getDbStoredFilesStats(),
  };
}
