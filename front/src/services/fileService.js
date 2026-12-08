import api from "./api";

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Failed to read file."));
    reader.readAsDataURL(file);
  });
}

export const uploadAttendeeList = async (file, meta = {}) => {
  if (!file) throw new Error("No file selected.");
  if (file.size > 4 * 1024 * 1024) {
    throw new Error("File size exceeds 4 MB limit.");
  }
  const dataBase64 = await fileToBase64(file);
  const response = await api.post("/Files/upload", {
    fileName: file.name,
    mimeType: file.type || "application/octet-stream",
    dataBase64,
    eventTitle: meta?.eventTitle || "",
    eventDate: meta?.eventDate || "",
  });
  return response.data; // { url, fileName, storage }
};

export const getDownloadUrl = (url) => {
  if (!url) return "#";
  if (url.startsWith("http://") || url.startsWith("https://")) {
    return url;
  }
  const token = localStorage.getItem("token") || "";
  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}token=${encodeURIComponent(token)}`;
};

export const getDriveSettings = async () => {
  const response = await api.get("/Files/drive-settings");
  return response.data;
};

export const saveDriveSettings = async (payload) => {
  const response = await api.put("/Files/drive-settings", payload);
  return response.data;
};

export const testDriveConnection = async () => {
  const response = await api.post("/Files/drive-settings/test");
  return response.data;
};

export const migrateDbFilesToDrive = async (deleteFromDb = true) => {
  const response = await api.post("/Files/drive-settings/migrate", { deleteFromDb });
  return response.data;
};
