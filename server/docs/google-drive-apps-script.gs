// Paste this script into https://script.google.com under the Manager's Google account,
// then Deploy -> New deployment -> Web app (Execute as: Me, Who has access: Anyone).

const SHARED_SECRET = "CHANGE_THIS_TO_YOUR_SECRET";

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function getOrCreateSubfolder(parentFolder, subfolderPath) {
  const parts = String(subfolderPath || "")
    .split("/")
    .map(function (p) { return p.trim(); })
    .filter(Boolean);
  var current = parentFolder;
  for (var i = 0; i < parts.length; i++) {
    var existing = current.getFoldersByName(parts[i]);
    current = existing.hasNext() ? existing.next() : current.createFolder(parts[i]);
  }
  return current;
}

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents || "{}");
    if (SHARED_SECRET && body.secret !== SHARED_SECRET) {
      return jsonOut({ ok: false, error: "Invalid secret key." });
    }

    if (body.action === "ping") {
      const folder = DriveApp.getFolderById(body.folderId);
      return jsonOut({ ok: true, folderName: folder.getName() });
    }

    if (body.action === "upload") {
      const rootFolder = DriveApp.getFolderById(body.folderId);
      const targetFolder = getOrCreateSubfolder(rootFolder, body.subfolderName);
      const bytes = Utilities.base64Decode(body.dataBase64);
      const blob = Utilities.newBlob(bytes, body.mimeType || "application/octet-stream", body.fileName);
      const file = targetFolder.createFile(blob);
      return jsonOut({
        ok: true,
        fileId: file.getId(),
        fileName: file.getName(),
        folderName: targetFolder.getName(),
        mimeType: file.getMimeType(),
      });
    }

    if (body.action === "download") {
      const file = DriveApp.getFileById(body.fileId);
      const blob = file.getBlob();
      return jsonOut({
        ok: true,
        fileName: file.getName(),
        mimeType: blob.getContentType(),
        dataBase64: Utilities.base64Encode(blob.getBytes()),
      });
    }

    return jsonOut({ ok: false, error: "Unsupported action." });
  } catch (err) {
    return jsonOut({ ok: false, error: err.message || String(err) });
  }
}
