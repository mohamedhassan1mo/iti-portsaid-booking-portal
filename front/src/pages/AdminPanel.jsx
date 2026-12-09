import { useState, useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { getAllRooms, createRoom, updateRoom, deleteRoom, toggleRoomStatus } from "../services/roomService";
import {
  getAllUsers,
  createUserByAdmin,
  updateUserRole,
  resetUserPasswordByAdmin,
  updateUserColorByAdmin,
  deleteUser,
} from "../services/userService";
import { getRoomUsageReport, downloadCsvReport } from "../services/reportService";
import { getAllReservations } from "../services/reservationService";
import { getPublicMeta, createEntity, deleteEntity, createRoomType, deleteRoomType } from "../services/metaService";
import {
  detectTelegramChat,
  getManagerAlertSettings,
  saveManagerAlertSettings,
  sendTestManagerAlert,
} from "../services/notificationService";
import {
  getDriveSettings,
  migrateDbFilesToDrive,
  saveDriveSettings,
  testDriveConnection,
} from "../services/fileService";

const APPS_SCRIPT_CODE = `const SHARED_SECRET = "CHANGE_THIS_TO_YOUR_SECRET";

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
      return jsonOut({ ok: true, fileId: file.getId(), fileName: file.getName(), folderName: targetFolder.getName(), mimeType: file.getMimeType() });
    }
    if (body.action === "download") {
      const file = DriveApp.getFileById(body.fileId);
      const blob = file.getBlob();
      return jsonOut({ ok: true, fileName: file.getName(), mimeType: blob.getContentType(), dataBase64: Utilities.base64Encode(blob.getBytes()) });
    }
    return jsonOut({ ok: false, error: "Unsupported action." });
  } catch (err) {
    return jsonOut({ ok: false, error: err.message || String(err) });
  }
}`;

const emptyRoomForm = {
  id: "",
  name: "",
  floor: "1",
  type: "Room",
  capacity: "30",
  amenities: "",
  entityId: "",
  bookingMode: "RequiresApproval",
};

const emptyUserForm = {
  fullName: "",
  email: "",
  password: "",
  phoneNumber: "",
  positionTitle: "",
  role: "Instructor",
  entityId: "",
};

const getContrastText = (hex) => {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? "#1e293b" : "#ffffff";
};

const getBaseThemeMeta = (u) => {
  if (u.role === "Admin") {
    return {
      card: "border border-red-200 border-l-4 border-l-[#961d2c] bg-red-50/40",
      roleBadge: "bg-[#961d2c] text-white",
      tag: "Internal • ITI Manager",
      tagBadge: "bg-red-100 text-[#961d2c]",
      defaultHex: "#961d2c",
    };
  }
  if (u.role === "Security") {
    return {
      card: "border border-slate-200 border-l-4 border-l-slate-800 bg-slate-50/80",
      roleBadge: "bg-slate-800 text-white",
      tag: "Internal • Gate Security",
      tagBadge: "bg-slate-200 text-slate-800",
      defaultHex: "#1e293b",
    };
  }
  if (u.role === "Instructor") {
    return {
      card: "border border-indigo-200 border-l-4 border-l-indigo-600 bg-indigo-50/40",
      roleBadge: "bg-indigo-600 text-white",
      tag: "Internal • ITI Instructors",
      tagBadge: "bg-indigo-100 text-indigo-800",
      defaultHex: "#4f46e5",
    };
  }
  if (u.role === "EntityRep") {
    const entityLower = (u.entityName || "").toLowerCase();
    if (entityLower.includes("creativa")) {
      return {
        card: "border border-purple-200 border-l-4 border-l-purple-600 bg-purple-50/40",
        roleBadge: "bg-purple-600 text-white",
        tag: "Internal • Creativa",
        tagBadge: "bg-purple-100 text-purple-800",
        defaultHex: "#9333ea",
      };
    }
    if (entityLower.includes("nti")) {
      return {
        card: "border border-teal-200 border-l-4 border-l-teal-600 bg-teal-50/40",
        roleBadge: "bg-teal-600 text-white",
        tag: "Internal • NTI",
        tagBadge: "bg-teal-100 text-teal-800",
        defaultHex: "#0d9488",
      };
    }
    return {
      card: "border border-amber-200 border-l-4 border-l-amber-600 bg-amber-50/40",
      roleBadge: "bg-amber-600 text-white",
      tag: `Internal • ${u.entityName || "Resident Entity"}`,
      tagBadge: "bg-amber-100 text-amber-800",
      defaultHex: "#d97706",
    };
  }
  if (u.accountType === "StudentActivity" || u.isStudentActivity) {
    return {
      card: "border border-yellow-300 border-l-4 border-l-yellow-500 bg-yellow-50/70",
      roleBadge: "bg-yellow-400 text-slate-900",
      tag: "Student Activity",
      tagBadge: "bg-yellow-100 text-yellow-900",
      defaultHex: "#eab308",
    };
  }
  return {
    card: "border border-gray-200 border-l-4 border-l-gray-400 bg-white",
    roleBadge: "bg-gray-200 text-gray-800",
    tag: "External Event Organizer",
    tagBadge: "bg-gray-100 text-gray-600",
    defaultHex: "#64748b",
  };
};

const getUserTheme = (u) => {
  const base = getBaseThemeMeta(u);
  const customHex = u.accentColor && /^#[0-9a-fA-F]{6}$/.test(u.accentColor) ? u.accentColor : null;
  if (!customHex) return base;

  const badgeText = getContrastText(customHex);
  return {
    ...base,
    card: "border border-l-4",
    cardStyle: {
      backgroundColor: `${customHex}16`,
      borderColor: `${customHex}55`,
      borderLeftColor: customHex,
    },
    roleBadge: "",
    roleBadgeStyle: {
      backgroundColor: customHex,
      color: badgeText,
    },
    tagBadge: "",
    tagBadgeStyle: {
      backgroundColor: `${customHex}26`,
      color: badgeText === "#1e293b" ? "#334155" : customHex,
    },
    activeHex: customHex,
  };
};

const AdminPanel = () => {
  const location = useLocation();
  const [rooms, setRooms] = useState([]);
  const [users, setUsers] = useState([]);
  const [entities, setEntities] = useState([]);
  const [roomTypes, setRoomTypes] = useState([]);
  const [reports, setReports] = useState([]);
  const [allReservations, setAllReservations] = useState([]);
  const [timeFilter, setTimeFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState("rooms");

  // Room Modal
  const [showRoomModal, setShowRoomModal] = useState(false);
  const [editingRoom, setEditingRoom] = useState(null);
  const [roomForm, setRoomForm] = useState(emptyRoomForm);
  const [roomError, setRoomError] = useState("");

  // Entity & RoomType Forms
  const [newEntity, setNewEntity] = useState({ name: "", description: "", defaultBookingMode: "ListOnly" });
  const [newType, setNewType] = useState({ name: "", isEventSpace: false });

  // User Create & Instructor Room Assignment Modals
  const [showUserModal, setShowUserModal] = useState(false);
  const [userForm, setUserForm] = useState(emptyUserForm);
  const [userError, setUserError] = useState("");
  const [assigningUser, setAssigningUser] = useState(null);
  const [selectedAssignedRooms, setSelectedAssignedRooms] = useState([]);
  const [passwordUser, setPasswordUser] = useState(null);
  const [newUserPassword, setNewUserPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const colorSaveTimersRef = useRef({});

  // Manager Email + Telegram Alert Settings
  const [alertSettings, setAlertSettings] = useState({
    managerEmail: "",
    telegramBotToken: "",
    telegramChatId: "",
    hasBotToken: false,
    emailEnabled: true,
    telegramEnabled: true,
    smtpHost: "",
    smtpPort: "587",
    smtpUser: "",
    smtpPass: "",
    smtpFrom: "",
    hasSmtpPass: false,
    smtpConfigured: false,
    telegramConfigured: false,
  });
  const [alertSaving, setAlertSaving] = useState(false);
  const [alertTesting, setAlertTesting] = useState(false);
  const [detectingTelegram, setDetectingTelegram] = useState(false);
  const [alertStatus, setAlertStatus] = useState(null);
  const [showSenderConfig, setShowSenderConfig] = useState(false);
  const [showAdvancedSmtp, setShowAdvancedSmtp] = useState(false);

  // Google Drive Storage Settings
  const [driveSettings, setDriveSettings] = useState({
    enabled: false,
    folderUrl: "",
    folderId: "",
    webAppUrl: "",
    secret: "",
    hasSecret: false,
    configured: false,
    dbFilesCount: 0,
    dbFilesBytes: 0,
  });
  const [driveSaving, setDriveSaving] = useState(false);
  const [driveTesting, setDriveTesting] = useState(false);
  const [migratingDrive, setMigratingDrive] = useState(false);
  const [deleteAfterMigrate, setDeleteAfterMigrate] = useState(true);
  const [driveStatus, setDriveStatus] = useState(null);
  const [copiedScript, setCopiedScript] = useState(false);

  const fetchData = async () => {
    try {
      setLoading(true);
      const [roomsData, usersData, metaData, reportsData, allResData, alertsData, driveData] = await Promise.all([
        getAllRooms(),
        getAllUsers(),
        getPublicMeta(),
        getRoomUsageReport(),
        getAllReservations(),
        getManagerAlertSettings().catch(() => null),
        getDriveSettings().catch(() => null),
      ]);
      const safeRooms = Array.isArray(roomsData) ? roomsData : [];
      setRooms(safeRooms);
      setUsers(Array.isArray(usersData) ? usersData : []);
      setEntities(metaData?.entities || []);
      setRoomTypes(metaData?.roomTypes || []);
      setReports(Array.isArray(reportsData) ? reportsData : []);
      setAllReservations(Array.isArray(allResData) ? allResData : []);
      if (driveData) {
        setDriveSettings((prev) => ({
          ...prev,
          enabled: Boolean(driveData.enabled),
          folderUrl: driveData.folderUrl || "",
          folderId: driveData.folderId || "",
          webAppUrl: driveData.webAppUrl || "",
          hasSecret: Boolean(driveData.hasSecret),
          configured: Boolean(driveData.configured),
          dbFilesCount: Number(driveData.dbFilesCount || 0),
          dbFilesBytes: Number(driveData.dbFilesBytes || 0),
        }));
      }
      if (alertsData) {
        setAlertSettings((prev) => ({
          ...prev,
          managerEmail: alertsData.managerEmail || "",
          telegramChatId: alertsData.telegramChatId || "",
          hasBotToken: Boolean(alertsData.hasBotToken),
          emailEnabled: Boolean(alertsData.emailEnabled),
          telegramEnabled: Boolean(alertsData.telegramEnabled),
          smtpHost: alertsData.smtpHost || "",
          smtpPort: alertsData.smtpPort || "587",
          smtpUser: alertsData.smtpUser || "",
          smtpFrom: alertsData.smtpFrom || "",
          hasSmtpPass: Boolean(alertsData.hasSmtpPass),
          smtpConfigured: Boolean(alertsData.smtpConfigured),
          telegramConfigured: Boolean(alertsData.telegramConfigured),
        }));
      }

      // Handle ?editRoom=<id> deep-link from /rooms
      const editId = new URLSearchParams(location.search).get("editRoom");
      if (editId) {
        const match = safeRooms.find((r) => String(r.id) === editId);
        if (match) handleOpenEditRoom(match);
      }
    } catch (err) {
      console.error("Failed to load admin data", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleOpenCreateRoom = () => {
    setEditingRoom(null);
    setRoomForm({
      ...emptyRoomForm,
      type: roomTypes[0]?.name || "Room",
      entityId: entities[0]?.id ? String(entities[0].id) : "",
    });
    setRoomError("");
    setShowRoomModal(true);
  };

  const handleOpenEditRoom = (room) => {
    setEditingRoom(room);
    setRoomForm({
      id: String(room.id),
      name: room.name || "",
      floor: String(room.floor),
      type: room.type || "Room",
      capacity: String(room.capacity),
      amenities: room.amenities || "",
      entityId: room.entityId ? String(room.entityId) : "",
      bookingMode: room.bookingMode || "RequiresApproval",
    });
    setRoomError("");
    setShowRoomModal(true);
  };

  const handleSaveRoom = async () => {
    if (!roomForm.capacity || (!editingRoom && !roomForm.id)) {
      setRoomError("Room ID and capacity are required.");
      return;
    }

    const payload = {
      id: editingRoom ? editingRoom.id : parseInt(roomForm.id, 10),
      name: roomForm.name.trim() || `Room ${editingRoom ? editingRoom.id : roomForm.id}`,
      floor: parseInt(roomForm.floor, 10),
      type: roomForm.type,
      capacity: parseInt(roomForm.capacity, 10),
      amenities: roomForm.amenities || "",
      entityId: roomForm.entityId ? parseInt(roomForm.entityId, 10) : null,
      bookingMode: roomForm.bookingMode,
      isActive: editingRoom ? editingRoom.isActive : true,
    };

    try {
      if (editingRoom) {
        await updateRoom(payload);
      } else {
        await createRoom(payload);
      }
      setShowRoomModal(false);
      await fetchData();
    } catch (err) {
      const data = err.response?.data;
      setRoomError(typeof data === "string" ? data : data?.error || "Failed to save room.");
    }
  };

  const handleDeleteRoom = async (id) => {
    if (!window.confirm("Delete this room/space?")) return;
    try {
      await deleteRoom(id);
      await fetchData();
    } catch (err) {
      alert(err.response?.data?.error || "Failed to delete room.");
    }
  };

  const handleToggleActive = async (id) => {
    try {
      await toggleRoomStatus(id);
      setRooms((prev) => prev.map((r) => (r.id === id ? { ...r, isActive: !r.isActive } : r)));
    } catch {
      alert("Failed to update room status.");
    }
  };

  const handleAddEntity = async (e) => {
    e.preventDefault();
    if (!newEntity.name.trim()) return;
    try {
      await createEntity(newEntity);
      setNewEntity({ name: "", description: "", defaultBookingMode: "ListOnly" });
      await fetchData();
    } catch (err) {
      alert(err.response?.data?.error || "Failed to add entity.");
    }
  };

  const handleAddRoomType = async (e) => {
    e.preventDefault();
    if (!newType.name.trim()) return;
    try {
      await createRoomType(newType);
      setNewType({ name: "", isEventSpace: false });
      await fetchData();
    } catch (err) {
      alert(err.response?.data?.error || "Failed to add room type.");
    }
  };

  const handleCreateUser = async () => {
    setUserError("");
    try {
      await createUserByAdmin({
        ...userForm,
        entityId: userForm.entityId ? Number(userForm.entityId) : null,
      });
      setShowUserModal(false);
      setUserForm(emptyUserForm);
      await fetchData();
    } catch (err) {
      setUserError(err.response?.data?.error || "Failed to create user.");
    }
  };

  const handleRoleOrEntityChange = async (user, updates) => {
    try {
      await updateUserRole(user.id, {
        role: updates.role ?? user.role,
        entityId: updates.entityId !== undefined ? updates.entityId : user.entityId,
      });
      await fetchData();
    } catch (err) {
      alert(err.response?.data?.error || "Failed to update user.");
    }
  };

  const handleResetUserPassword = async () => {
    setPasswordError("");
    if (!newUserPassword || newUserPassword.length < 6) {
      setPasswordError("New password must be at least 6 characters.");
      return;
    }
    try {
      await resetUserPasswordByAdmin(passwordUser.id, newUserPassword);
      setPasswordUser(null);
      setNewUserPassword("");
      alert(`Password updated for ${passwordUser.name}.`);
    } catch (err) {
      setPasswordError(err.response?.data?.error || "Failed to update password.");
    }
  };

  const handleDeleteUser = async (userId) => {
    if (!window.confirm("Delete this user account permanently?")) return;
    try {
      await deleteUser(userId);
      await fetchData();
    } catch (err) {
      alert(err.response?.data?.error || "Failed to delete user.");
    }
  };

  const openAssignRoomsModal = (user) => {
    setAssigningUser(user);
    setSelectedAssignedRooms(user.assignedRoomIds || []);
  };

  const handleSaveAssignedRooms = async () => {
    try {
      await updateUserRole(assigningUser.id, {
        role: assigningUser.role,
        entityId: assigningUser.entityId,
        assignedRoomIds: selectedAssignedRooms,
      });
      setAssigningUser(null);
      await fetchData();
    } catch (err) {
      alert(err.response?.data?.error || "Failed to assign rooms.");
    }
  };

  const handleUserColorChange = (userId, hexColor) => {
    setUsers((prev) => prev.map((usr) => (usr.id === userId ? { ...usr, accentColor: hexColor } : usr)));
    if (colorSaveTimersRef.current[userId]) {
      clearTimeout(colorSaveTimersRef.current[userId]);
    }
    colorSaveTimersRef.current[userId] = setTimeout(async () => {
      try {
        await updateUserColorByAdmin(userId, hexColor);
      } catch (err) {
        alert(err.response?.data?.error || "Failed to save account color.");
        fetchData();
      }
    }, 250);
  };

  const handleUserColorReset = async (userId) => {
    if (colorSaveTimersRef.current[userId]) {
      clearTimeout(colorSaveTimersRef.current[userId]);
    }
    setUsers((prev) => prev.map((usr) => (usr.id === userId ? { ...usr, accentColor: null } : usr)));
    try {
      await updateUserColorByAdmin(userId, null);
    } catch (err) {
      alert(err.response?.data?.error || "Failed to reset account color.");
      fetchData();
    }
  };

  const handleSaveAlertSettings = async (e) => {
    e.preventDefault();
    setAlertSaving(true);
    setAlertStatus(null);
    try {
      const resolvedHost = (alertSettings.smtpHost || "").trim() || "smtp.gmail.com";
      const resolvedPort = String(alertSettings.smtpPort || "").trim() || "587";
      const updated = await saveManagerAlertSettings({
        managerEmail: alertSettings.managerEmail,
        telegramBotToken: alertSettings.telegramBotToken,
        telegramChatId: alertSettings.telegramChatId,
        emailEnabled: alertSettings.emailEnabled,
        telegramEnabled: alertSettings.telegramEnabled,
        smtpHost: resolvedHost,
        smtpPort: resolvedPort,
        smtpUser: alertSettings.smtpUser,
        smtpPass: alertSettings.smtpPass,
        smtpFrom: alertSettings.smtpFrom,
      });
      setAlertSettings((prev) => ({
        ...prev,
        telegramBotToken: "",
        smtpPass: "",
        managerEmail: updated.managerEmail || "",
        telegramChatId: updated.telegramChatId || "",
        hasBotToken: Boolean(updated.hasBotToken),
        emailEnabled: Boolean(updated.emailEnabled),
        telegramEnabled: Boolean(updated.telegramEnabled),
        smtpHost: updated.smtpHost || "",
        smtpPort: updated.smtpPort || "587",
        smtpUser: updated.smtpUser || "",
        smtpFrom: updated.smtpFrom || "",
        hasSmtpPass: Boolean(updated.hasSmtpPass),
        smtpConfigured: Boolean(updated.smtpConfigured),
        telegramConfigured: Boolean(updated.telegramConfigured),
      }));
      setAlertStatus({ type: "success", text: "Alert settings saved." });
    } catch (err) {
      setAlertStatus({ type: "error", text: err.response?.data?.error || "Failed to save alert settings." });
    } finally {
      setAlertSaving(false);
    }
  };

  const handleDetectTelegram = async () => {
    setDetectingTelegram(true);
    setAlertStatus(null);
    try {
      const res = await detectTelegramChat(alertSettings.telegramBotToken);
      const updated = res.config || {};
      setAlertSettings((prev) => ({
        ...prev,
        telegramBotToken: "",
        telegramChatId: res.chatId || updated.telegramChatId || "",
        hasBotToken: Boolean(updated.hasBotToken ?? true),
        telegramEnabled: true,
        telegramConfigured: Boolean(updated.telegramConfigured ?? true),
      }));
      setAlertStatus({
        type: "success",
        text: `Telegram connected to ${res.displayName}${res.username ? ` (@${res.username})` : ""} (Chat ID: ${res.chatId})! A confirmation message was sent.`,
      });
    } catch (err) {
      setAlertStatus({
        type: "error",
        text: err.response?.data?.error || "Could not detect Telegram chat. Open your bot on Telegram, tap Start, then try again.",
      });
    } finally {
      setDetectingTelegram(false);
    }
  };

  const handleTestAlerts = async () => {
    setAlertTesting(true);
    setAlertStatus(null);
    try {
      const res = await sendTestManagerAlert();
      const parts = [];
      parts.push(res.emailSent ? "Email sent ✓" : `Email not sent (${res.emailError || "disabled"})`);
      parts.push(res.telegramSent ? "Telegram sent ✓" : `Telegram not sent (${res.telegramError || "disabled"})`);
      setAlertStatus({
        type: res.emailSent || res.telegramSent ? "success" : "error",
        text: parts.join(" • "),
      });
    } catch (err) {
      setAlertStatus({ type: "error", text: err.response?.data?.error || "Failed to send test alert." });
    } finally {
      setAlertTesting(false);
    }
  };

  const handleSaveDriveSettings = async (e) => {
    e.preventDefault();
    setDriveSaving(true);
    setDriveStatus(null);
    try {
      const updated = await saveDriveSettings({
        enabled: driveSettings.enabled,
        folderUrl: driveSettings.folderUrl,
        webAppUrl: driveSettings.webAppUrl,
        secret: driveSettings.secret,
      });
      setDriveSettings((prev) => ({
        ...prev,
        secret: "",
        enabled: Boolean(updated.enabled),
        folderUrl: updated.folderUrl || "",
        folderId: updated.folderId || "",
        webAppUrl: updated.webAppUrl || "",
        hasSecret: Boolean(updated.hasSecret),
        configured: Boolean(updated.configured),
      }));
      setDriveStatus({ type: "success", text: "Google Drive settings saved." });
    } catch (err) {
      setDriveStatus({ type: "error", text: err.response?.data?.error || "Failed to save Google Drive settings." });
    } finally {
      setDriveSaving(false);
    }
  };

  const handleTestDrive = async () => {
    setDriveTesting(true);
    setDriveStatus(null);
    try {
      const res = await testDriveConnection();
      setDriveStatus({
        type: res.ok ? "success" : "error",
        text: res.ok
          ? `Connected! Folder "${res.folderName}" is ready for automatic uploads.`
          : res.error || "Drive connection test failed.",
      });
    } catch (err) {
      setDriveStatus({ type: "error", text: err.response?.data?.error || "Drive connection test failed." });
    } finally {
      setDriveTesting(false);
    }
  };

  const handleMigrateToDrive = async () => {
    const confirmMsg = deleteAfterMigrate
      ? `Move all ${driveSettings.dbFilesCount} file(s) from the database into Google Drive subfolders and delete the copies from the database to free space?`
      : `Copy all ${driveSettings.dbFilesCount} file(s) from the database into Google Drive subfolders (keeping copies in the database)?`;
    if (!window.confirm(confirmMsg)) return;

    setMigratingDrive(true);
    setDriveStatus(null);
    try {
      const res = await migrateDbFilesToDrive(deleteAfterMigrate);
      setDriveSettings((prev) => ({
        ...prev,
        dbFilesCount: Number(res.stats?.count ?? 0),
        dbFilesBytes: Number(res.stats?.totalBytes ?? 0),
      }));
      const freedMb = ((res.freedBytes || 0) / (1024 * 1024)).toFixed(2);
      setDriveStatus({
        type: res.failed === 0 ? "success" : "error",
        text: `Migrated ${res.migrated}/${res.total} file(s) to Google Drive${res.deletedFromDb ? ` and freed ${freedMb} MB in database` : ""}.${res.failed > 0 ? ` (${res.failed} failed: ${res.errors?.[0] || ""})` : ""}`,
      });
    } catch (err) {
      setDriveStatus({ type: "error", text: err.response?.data?.error || "Migration to Google Drive failed." });
    } finally {
      setMigratingDrive(false);
    }
  };

  const handleCopyScript = () => {
    navigator.clipboard?.writeText(APPS_SCRIPT_CODE);
    setCopiedScript(true);
    setTimeout(() => setCopiedScript(false), 2000);
  };

  const tabs = [
    { key: "rooms", label: `Manage Spaces (${rooms.length})` },
    { key: "entities", label: `Entities & Types (${entities.length})` },
    { key: "users", label: `Users & Passwords (${users.length})` },
    { key: "alerts", label: "Email & Telegram Alerts" },
    { key: "drive", label: "Google Drive Storage" },
    { key: "reports", label: "Reports & CSV" },
  ];

  const filteredReservations = allReservations.filter((res) => {
    if (timeFilter === "all") return true;
    const dt = new Date(res.startTime);
    if (Number.isNaN(dt.getTime())) return false;
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    if (timeFilter === "today") {
      const endOfToday = new Date(startOfToday.getTime() + 24 * 60 * 60 * 1000);
      return dt >= startOfToday && dt < endOfToday;
    }
    if (timeFilter === "week") {
      const nextWeek = new Date(startOfToday.getTime() + 7 * 24 * 60 * 60 * 1000);
      return dt >= startOfToday && dt < nextWeek;
    }
    if (timeFilter === "month") {
      return dt.getFullYear() === now.getFullYear() && dt.getMonth() === now.getMonth();
    }
    return true;
  });

  if (loading) return <div className="p-12 text-center text-gray-500">Loading admin panel...</div>;

  return (
    <div className="flex flex-col gap-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-800">ITI Manager Admin Panel</h1>
          <p className="text-gray-500 text-sm mt-1">
            Configure building spaces, room types, resident entities (ITI / Creativa / NTI), accounts & reports
          </p>
        </div>

        {activeTab === "rooms" && (
          <button
            onClick={handleOpenCreateRoom}
            className="px-4 py-2.5 bg-[#961d2c] text-white rounded-xl text-sm font-semibold hover:bg-[#7a1623] transition"
          >
            + Add Space / Room
          </button>
        )}

        {activeTab === "users" && (
          <button
            onClick={() => {
              setUserForm({ ...emptyUserForm, entityId: entities[0]?.id ? String(entities[0].id) : "" });
              setUserError("");
              setShowUserModal(true);
            }}
            className="px-4 py-2.5 bg-[#961d2c] text-white rounded-xl text-sm font-semibold hover:bg-[#7a1623] transition"
          >
            + Create Account
          </button>
        )}

        {activeTab === "reports" && (
          <button
            onClick={() => downloadCsvReport().catch(() => alert("CSV export failed."))}
            className="px-4 py-2.5 bg-emerald-600 text-white rounded-xl text-sm font-semibold hover:bg-emerald-700 transition"
          >
            Export CSV Report
          </button>
        )}
      </div>

      {/* Tabs */}
      <div className="flex gap-2 flex-wrap">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            onClick={() => setActiveTab(tab.key)}
            className={`px-4 py-2 rounded-xl text-sm font-medium transition ${
              activeTab === tab.key
                ? "bg-[#961d2c] text-white"
                : "bg-white text-gray-600 hover:bg-red-50 hover:text-[#961d2c] shadow-sm"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* TAB 1: ROOMS */}
      {activeTab === "rooms" && (
        <div className="flex flex-col gap-3">
          {rooms.map((room) => (
            <div
              key={room.id}
              className="bg-white rounded-2xl shadow-sm border border-gray-100 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-bold text-gray-800">{room.name}</h3>
                  <span className="text-xs font-mono text-gray-400">#{room.id}</span>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-blue-100 text-blue-700">
                    {room.type}
                  </span>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                    {room.entityName}
                  </span>
                  <span
                    className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                      room.bookingMode === "ListOnly"
                        ? "bg-indigo-100 text-indigo-700"
                        : "bg-amber-100 text-amber-700"
                    }`}
                  >
                    {room.bookingMode === "ListOnly" ? "Auto-Accept (List Only)" : "Requires Approval"}
                  </span>
                  <span
                    className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                      room.isActive ? "bg-green-100 text-green-700" : "bg-gray-200 text-gray-600"
                    }`}
                  >
                    {room.isActive ? "Active" : "Inactive"}
                  </span>
                </div>
                <p className="text-xs text-gray-500 mt-1">
                  Floor {room.floor} • Capacity {room.capacity} • {room.amenities || "No amenities listed"}
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => handleToggleActive(room.id)}
                  className="px-3 py-1.5 border border-gray-300 text-gray-600 rounded-lg text-xs hover:bg-gray-50"
                >
                  {room.isActive ? "Deactivate" : "Activate"}
                </button>
                <button
                  onClick={() => handleOpenEditRoom(room)}
                  className="px-3 py-1.5 border border-[#961d2c] text-[#961d2c] rounded-lg text-xs hover:bg-red-50"
                >
                  Edit
                </button>
                <button
                  onClick={() => handleDeleteRoom(room.id)}
                  className="px-3 py-1.5 bg-red-500 text-white rounded-lg text-xs hover:bg-red-600"
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* TAB 2: ENTITIES & ROOM TYPES */}
      {activeTab === "entities" && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Entities */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 flex flex-col gap-4">
            <h2 className="text-lg font-bold text-gray-800">Building Entities (ITI, Creativa, NTI, ...)</h2>
            <form onSubmit={handleAddEntity} className="flex flex-col gap-2.5 bg-gray-50 p-4 rounded-xl">
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Entity name (e.g. Creativa, NTI)"
                  value={newEntity.name}
                  onChange={(e) => setNewEntity({ ...newEntity, name: e.target.value })}
                  className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
                />
                <select
                  value={newEntity.defaultBookingMode}
                  onChange={(e) => setNewEntity({ ...newEntity, defaultBookingMode: e.target.value })}
                  className="px-3 py-2 border border-gray-300 rounded-lg text-xs bg-white"
                >
                  <option value="ListOnly">Auto-Accept (List Only)</option>
                  <option value="RequiresApproval">Requires Approval</option>
                </select>
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Description (optional)"
                  value={newEntity.description}
                  onChange={(e) => setNewEntity({ ...newEntity, description: e.target.value })}
                  className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
                />
                <button type="submit" className="px-4 py-2 bg-[#961d2c] text-white rounded-lg text-xs font-semibold">
                  + Add
                </button>
              </div>
            </form>

            <div className="flex flex-col gap-2">
              {entities.map((en) => (
                <div key={en.id} className="flex items-center justify-between p-3 border border-gray-100 rounded-xl">
                  <div>
                    <p className="font-bold text-sm text-gray-800">{en.name}</p>
                    <p className="text-xs text-gray-500">
                      Default: {en.defaultBookingMode === "ListOnly" ? "Auto-Accept (List Only)" : "Requires Approval"}
                      {en.description ? ` • ${en.description}` : ""}
                    </p>
                  </div>
                  <button
                    onClick={async () => {
                      if (!window.confirm(`Delete entity "${en.name}"?`)) return;
                      await deleteEntity(en.id);
                      fetchData();
                    }}
                    className="text-xs text-red-500 hover:underline"
                  >
                    Delete
                  </button>
                </div>
              ))}
            </div>
          </div>

          {/* Room Types */}
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6 flex flex-col gap-4">
            <h2 className="text-lg font-bold text-gray-800">Space & Room Types</h2>
            <form onSubmit={handleAddRoomType} className="flex flex-col gap-2.5 bg-gray-50 p-4 rounded-xl">
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Type name (e.g. Theater, Cafeteria, Studio)"
                  value={newType.name}
                  onChange={(e) => setNewType({ ...newType, name: e.target.value })}
                  className="flex-1 px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
                />
                <button type="submit" className="px-4 py-2 bg-[#961d2c] text-white rounded-lg text-xs font-semibold">
                  + Add
                </button>
              </div>
              <label className="text-xs text-gray-600 flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={newType.isEventSpace}
                  onChange={(e) => setNewType({ ...newType, isEventSpace: e.target.checked })}
                />
                Mark as Event / Ground-Floor Common Space
              </label>
            </form>

            <div className="flex flex-col gap-2">
              {roomTypes.map((rt) => (
                <div key={rt.id} className="flex items-center justify-between p-3 border border-gray-100 rounded-xl">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-sm text-gray-800">{rt.name}</span>
                    {rt.isEventSpace && (
                      <span className="text-[11px] px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 font-medium">
                        Event Space
                      </span>
                    )}
                  </div>
                  <button
                    onClick={async () => {
                      if (!window.confirm(`Delete room type "${rt.name}"?`)) return;
                      await deleteRoomType(rt.id);
                      fetchData();
                    }}
                    className="text-xs text-red-500 hover:underline"
                  >
                    Delete
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: USERS */}
      {activeTab === "users" && (() => {
        const internalRoles = new Set(["Admin", "Security", "Instructor", "EntityRep"]);
        const internalUsers = users.filter((u) => internalRoles.has(u.role));
        const externalUsers = users.filter((u) => !internalRoles.has(u.role));

        const renderUserCard = (u) => {
          const theme = getUserTheme(u);
          const isSoleAdmin = u.role === "Admin";
          return (
            <div
              key={u.id}
              style={theme.cardStyle}
              className={`rounded-2xl shadow-sm p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${theme.card}`}
            >
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="font-bold text-gray-800">{u.name}</h3>
                  <span
                    style={theme.roleBadgeStyle}
                    className={`text-xs px-2.5 py-0.5 rounded-full font-semibold ${theme.roleBadge}`}
                  >
                    {u.role}
                  </span>
                  <span
                    style={theme.tagBadgeStyle}
                    className={`text-xs px-2.5 py-0.5 rounded-full font-medium ${theme.tagBadge}`}
                  >
                    {theme.tag}
                  </span>
                  {u.isEntityVerified && u.entityName && (
                    <span className="text-xs px-2 py-0.5 rounded-full bg-green-100 text-green-700 font-medium">
                      {u.entityName} (Verified)
                    </span>
                  )}
                  {u.role === "Instructor" && (
                    <span className="text-xs px-2 py-0.5 rounded-full bg-blue-100 text-blue-700 font-medium">
                      {u.assignedRoomIds.length} ITI room(s) assigned
                    </span>
                  )}
                </div>
                <p className="text-xs text-gray-600 mt-1">
                  {u.email} • {u.phoneNumber || "No phone"} • {u.positionTitle || "—"} • Org: {u.organizationName || "—"}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {isSoleAdmin ? (
                  <span className="text-xs px-3 py-1.5 rounded-lg bg-red-100 text-[#961d2c] font-semibold">
                    Sole Admin • Locked
                  </span>
                ) : (
                  <>
                    <select
                      value={u.role}
                      onChange={(e) => handleRoleOrEntityChange(u, { role: e.target.value })}
                      className="px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg text-xs"
                    >
                      <option value="Security">Security (Gate)</option>
                      <option value="Instructor">ITI Instructor</option>
                      <option value="EntityRep">Entity Rep</option>
                      <option value="Requester">Requester</option>
                    </select>

                    <select
                      value={u.entityId ? String(u.entityId) : ""}
                      onChange={(e) =>
                        handleRoleOrEntityChange(u, { entityId: e.target.value ? Number(e.target.value) : null })
                      }
                      className="px-2.5 py-1.5 bg-white border border-gray-300 rounded-lg text-xs"
                    >
                      <option value="">No Internal Entity</option>
                      {entities.map((en) => (
                        <option key={en.id} value={String(en.id)}>
                          {en.name}
                        </option>
                      ))}
                    </select>
                  </>
                )}

                {u.role === "Instructor" && (
                  <button
                    onClick={() => openAssignRoomsModal(u)}
                    className="px-3 py-1.5 bg-white border border-[#961d2c] text-[#961d2c] rounded-lg text-xs font-semibold hover:bg-red-50"
                  >
                    Assign Rooms
                  </button>
                )}

                <button
                  onClick={() => {
                    setPasswordUser(u);
                    setNewUserPassword("");
                    setPasswordError("");
                  }}
                  className="px-3 py-1.5 bg-white border border-blue-300 text-blue-700 rounded-lg text-xs font-semibold hover:bg-blue-50"
                >
                  Reset Password
                </button>

                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-white border border-gray-300 rounded-lg text-xs">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer text-gray-700 font-medium">
                    <input
                      type="color"
                      aria-label={`Choose color for ${u.name}`}
                      value={u.accentColor || theme.defaultHex}
                      onChange={(e) => handleUserColorChange(u.id, e.target.value)}
                      className="w-5 h-5 p-0 border-0 rounded cursor-pointer bg-transparent"
                    />
                    <span>Color</span>
                  </label>
                  {u.accentColor && (
                    <button
                      type="button"
                      onClick={() => handleUserColorReset(u.id)}
                      className="text-[11px] text-gray-500 hover:text-red-600 pl-1 border-l border-gray-200"
                      title="Reset to default color"
                    >
                      Reset
                    </button>
                  )}
                </div>

                {!isSoleAdmin && (
                  <button
                    onClick={() => handleDeleteUser(u.id)}
                    className="px-3 py-1.5 bg-red-500 text-white rounded-lg text-xs hover:bg-red-600"
                  >
                    Delete
                  </button>
                )}
              </div>
            </div>
          );
        };

        return (
          <div className="flex flex-col gap-6">
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h2 className="text-sm font-bold text-gray-800 uppercase tracking-wide">
                  Internal & Resident Entity Accounts ({internalUsers.length})
                </h2>
                <div className="flex flex-wrap gap-1.5 text-[11px] font-medium">
                  <span className="px-2 py-0.5 rounded-full bg-red-100 text-[#961d2c]">ITI Manager</span>
                  <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-800">Gate Security</span>
                  <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800">ITI Instructors</span>
                  <span className="px-2 py-0.5 rounded-full bg-purple-100 text-purple-800">Creativa</span>
                  <span className="px-2 py-0.5 rounded-full bg-teal-100 text-teal-800">NTI</span>
                </div>
              </div>
              <div className="flex flex-col gap-3">
                {internalUsers.map(renderUserCard)}
              </div>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h2 className="text-sm font-bold text-gray-700 uppercase tracking-wide">
                  External Organizers / Requesters ({externalUsers.length})
                </h2>
                <div className="flex flex-wrap gap-1.5 text-[11px] font-medium">
                  <span className="px-2 py-0.5 rounded-full bg-yellow-100 text-yellow-900 border border-yellow-300">
                    Student Activity
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-gray-100 text-gray-700">
                    External Event Organizer
                  </span>
                </div>
              </div>
              {externalUsers.length === 0 ? (
                <p className="text-xs text-gray-500 bg-white border border-gray-100 rounded-xl p-4">
                  No external requester accounts registered yet.
                </p>
              ) : (
                <div className="flex flex-col gap-3">
                  {externalUsers.map(renderUserCard)}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* TAB 4: MANAGER EMAIL & TELEGRAM ALERTS */}
      {activeTab === "alerts" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={handleSaveAlertSettings}
            autoComplete="off"
            className="lg:col-span-2 bg-white rounded-2xl shadow-sm border border-gray-100 p-6 flex flex-col gap-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-gray-800">Manager-Only Request Alerts (Email + Telegram)</h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  Triggered on every new booking/event request, resident schedule submission, or attendee list upload — sent strictly to the ITI Manager account.
                </p>
              </div>
              <div className="flex flex-wrap gap-2 text-xs font-semibold">
                <span className={`px-2.5 py-1 rounded-full ${alertSettings.smtpConfigured ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-800"}`}>
                  SMTP: {alertSettings.smtpConfigured ? "Configured" : "Not Configured"}
                </span>
                <span className={`px-2.5 py-1 rounded-full ${alertSettings.telegramConfigured ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-800"}`}>
                  Telegram: {alertSettings.telegramConfigured ? "Connected" : "Needs Token & Chat ID"}
                </span>
              </div>
            </div>

            {alertStatus && (
              <div
                className={`text-sm px-4 py-2.5 rounded-xl border ${
                  alertStatus.type === "success"
                    ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                    : "bg-red-50 border-red-200 text-red-700"
                }`}
              >
                {alertStatus.text}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <label className="flex items-center gap-2.5 p-3.5 rounded-xl border border-gray-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={alertSettings.emailEnabled}
                  onChange={(e) => setAlertSettings({ ...alertSettings, emailEnabled: e.target.checked })}
                />
                <div>
                  <span className="text-sm font-semibold text-gray-800 block">Email Alerts (Manager Only)</span>
                  <span className="text-xs text-gray-500">Delivered via Gmail / SMTP settings below</span>
                </div>
              </label>

              <label className="flex items-center gap-2.5 p-3.5 rounded-xl border border-gray-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={alertSettings.telegramEnabled}
                  onChange={(e) => setAlertSettings({ ...alertSettings, telegramEnabled: e.target.checked })}
                />
                <div>
                  <span className="text-sm font-semibold text-gray-800 block">Telegram Bot Alerts</span>
                  <span className="text-xs text-gray-500">Instant push message to Manager Telegram</span>
                </div>
              </label>
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-xs font-semibold text-gray-700">Manager Alert Email</label>
              <input
                type="email"
                value={alertSettings.managerEmail}
                onChange={(e) => setAlertSettings({ ...alertSettings, managerEmail: e.target.value })}
                placeholder="manager@iti.gov.eg"
                className="px-3.5 py-2 border border-gray-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-gray-700">Telegram Bot Token</label>
                <input
                  type="password"
                  name="telegram_bot_token"
                  autoComplete="new-password"
                  value={alertSettings.telegramBotToken}
                  onChange={(e) => setAlertSettings({ ...alertSettings, telegramBotToken: e.target.value })}
                  placeholder={alertSettings.hasBotToken ? "Saved (leave blank to keep current)" : "123456:ABC-DEF..."}
                  className="px-3.5 py-2 border border-gray-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
                />
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold text-gray-700">Manager Telegram Chat ID</label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={alertSettings.telegramChatId}
                    onChange={(e) => setAlertSettings({ ...alertSettings, telegramChatId: e.target.value })}
                    placeholder="Click Auto-Detect after tapping Start"
                    className="flex-1 px-3.5 py-2 border border-gray-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
                  />
                  <button
                    type="button"
                    onClick={handleDetectTelegram}
                    disabled={detectingTelegram}
                    className="px-3 py-2 bg-slate-800 text-white rounded-xl text-xs font-semibold hover:bg-slate-900 transition whitespace-nowrap disabled:opacity-50"
                  >
                    {detectingTelegram ? "Detecting..." : "Auto-Detect"}
                  </button>
                </div>
              </div>
            </div>

            {/* Email Sender (Collapsed by default so Manager only enters their receiving email) */}
            <div className="border-t border-gray-100 pt-4 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-gray-800">Email Sender Settings</h3>
                  <p className="text-xs text-gray-500">
                    {alertSettings.smtpConfigured
                      ? `Configured (${alertSettings.smtpUser || "Server Env"}) — Manager only needs to set the receiving email above.`
                      : "One-time setup by admin: configure the portal's sender Gmail & App Password."}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowSenderConfig((v) => !v)}
                  className="px-3 py-1.5 border border-gray-300 text-gray-700 rounded-lg text-xs font-semibold hover:bg-gray-50"
                >
                  {showSenderConfig ? "Hide Sender Settings" : "Configure Sender Email (Advanced)"}
                </button>
              </div>

              {showSenderConfig && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 flex flex-col gap-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-slate-600">
                      Defaults to Gmail (<span className="font-mono">smtp.gmail.com:587</span>). Credentials are encrypted in the database.
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowAdvancedSmtp((v) => !v)}
                      className="text-xs font-semibold text-[#961d2c] hover:underline"
                    >
                      {showAdvancedSmtp ? "Hide Host / Port" : "Custom SMTP Host / Port"}
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-semibold text-gray-700">Sender Email (Gmail / SMTP User)</label>
                      <input
                        type="email"
                        name="smtp_sender_email"
                        autoComplete="off"
                        value={alertSettings.smtpUser}
                        onChange={(e) => setAlertSettings({ ...alertSettings, smtpUser: e.target.value })}
                        placeholder="portal.alerts@gmail.com"
                        className="px-3.5 py-2 bg-white border border-gray-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <label className="text-xs font-semibold text-gray-700">Gmail App Password / SMTP Password</label>
                      <input
                        type="password"
                        name="smtp_app_password"
                        autoComplete="new-password"
                        value={alertSettings.smtpPass}
                        onChange={(e) => setAlertSettings({ ...alertSettings, smtpPass: e.target.value })}
                        placeholder={alertSettings.hasSmtpPass ? "Saved (leave blank to keep)" : "16-char Gmail App Password"}
                        className="px-3.5 py-2 bg-white border border-gray-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
                      />
                    </div>
                  </div>

                  {showAdvancedSmtp && (
                    <div className="bg-white border border-gray-200 rounded-xl p-3.5 flex flex-col gap-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-gray-700">
                          Custom SMTP Host &amp; Port (only change if not using Gmail)
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setAlertSettings((prev) => ({
                              ...prev,
                              smtpHost: "smtp.gmail.com",
                              smtpPort: "587",
                              smtpFrom: "",
                            }))
                          }
                          className="text-xs font-semibold text-[#961d2c] hover:underline"
                        >
                          Reset to Gmail (587)
                        </button>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div className="flex flex-col gap-1">
                          <label className="text-xs font-semibold text-gray-700">SMTP Host</label>
                          <input
                            type="text"
                            value={alertSettings.smtpHost}
                            onChange={(e) => setAlertSettings({ ...alertSettings, smtpHost: e.target.value })}
                            placeholder="smtp.gmail.com"
                            className="px-3 py-1.5 bg-white border border-gray-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <label className="text-xs font-semibold text-gray-700">SMTP Port</label>
                          <input
                            type="number"
                            value={alertSettings.smtpPort}
                            onChange={(e) => setAlertSettings({ ...alertSettings, smtpPort: e.target.value })}
                            placeholder="587"
                            className="px-3 py-1.5 bg-white border border-gray-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <label className="text-xs font-semibold text-gray-700">From Address (Optional)</label>
                          <input
                            type="email"
                            value={alertSettings.smtpFrom}
                            onChange={(e) => setAlertSettings({ ...alertSettings, smtpFrom: e.target.value })}
                            placeholder="Same as Sender Email"
                            className="px-3 py-1.5 bg-white border border-gray-300 rounded-lg text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="submit"
                disabled={alertSaving}
                className="px-5 py-2.5 bg-[#961d2c] text-white rounded-xl text-sm font-semibold hover:bg-[#7a1623] transition disabled:opacity-50"
              >
                {alertSaving ? "Saving..." : "Save Alert Settings"}
              </button>
              <button
                type="button"
                onClick={handleTestAlerts}
                disabled={alertTesting}
                className="px-5 py-2.5 border border-[#961d2c] text-[#961d2c] rounded-xl text-sm font-semibold hover:bg-red-50 transition disabled:opacity-50"
              >
                {alertTesting ? "Sending Test..." : "Send Test Alert (Email + Telegram)"}
              </button>
            </div>
          </form>

          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-6 text-xs text-slate-700 flex flex-col gap-3">
            <h3 className="font-bold text-slate-900 text-sm">Quick Setup Guide</h3>
            <div>
              <p className="font-semibold text-slate-900">1. Connect Manager&apos;s Telegram Phone</p>
              <ol className="list-decimal ml-4 mt-1 flex flex-col gap-1">
                <li>Open <strong>@BotFather</strong> in Telegram and send <code>/newbot</code> to create your bot and copy the Bot Token here.</li>
                <li>On the Manager&apos;s phone (or Telegram account tied to their phone number), open your new bot and tap <strong>Start</strong>.</li>
                <li>Click <strong>Auto-Detect</strong> next to Chat ID — it links the Manager&apos;s Telegram automatically and sends a confirmation message.</li>
              </ol>
            </div>
            <div>
              <p className="font-semibold text-slate-900">2. Connect Manager Email (Gmail / SMTP)</p>
              <ol className="list-decimal ml-4 mt-1 flex flex-col gap-1">
                <li>Enter the Manager&apos;s inbox address in <strong>Manager Alert Email</strong>.</li>
                <li>(One-time setup) Click <strong>Configure Sender Email (Advanced)</strong> and enter a Gmail sender + 16-character Google <strong>App Password</strong> (defaults to <code>smtp.gmail.com:587</code>).</li>
                <li>Click <strong>Save Alert Settings</strong>, then <strong>Send Test Alert</strong>.</li>
              </ol>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: GOOGLE DRIVE STORAGE */}
      {activeTab === "drive" && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <form
            onSubmit={handleSaveDriveSettings}
            className="lg:col-span-2 bg-white rounded-2xl shadow-sm border border-gray-100 p-6 flex flex-col gap-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-gray-800">Google Drive Attendee List Storage</h2>
                <p className="text-xs text-gray-500 mt-0.5">
                  Paste your Google Drive folder link below so every uploaded PDF/Excel/CSV attendee list is saved directly into that folder and auto-organized into subfolders per entity (<strong>Creativa/</strong>, <strong>NTI/</strong>, <strong>ITI/</strong>, <strong>Student Activities/&lt;Activity Name&gt;/</strong>, <strong>External Events/</strong>), while Security downloads it via the portal in one click.
                </p>
              </div>
              <span
                className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
                  driveSettings.enabled && driveSettings.configured
                    ? "bg-emerald-100 text-emerald-700"
                    : "bg-slate-100 text-slate-700"
                }`}
              >
                {driveSettings.enabled && driveSettings.configured
                  ? "Google Drive Active"
                  : "Database Storage (Default)"}
              </span>
            </div>

            {driveStatus && (
              <div
                className={`text-sm px-4 py-2.5 rounded-xl border ${
                  driveStatus.type === "success"
                    ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                    : "bg-red-50 border-red-200 text-red-700"
                }`}
              >
                {driveStatus.text}
              </div>
            )}

            <label className="flex items-center gap-2.5 p-3.5 rounded-xl border border-gray-200 cursor-pointer">
              <input
                type="checkbox"
                checked={driveSettings.enabled}
                onChange={(e) => setDriveSettings({ ...driveSettings, enabled: e.target.checked })}
              />
              <div>
                <span className="text-sm font-semibold text-gray-800 block">
                  Upload Attendee Lists Automatically to Google Drive
                </span>
                <span className="text-xs text-gray-500">
                  When disabled or incomplete, files fall back safely to database storage.
                </span>
              </div>
            </label>

            <div className="flex flex-col gap-1">
              <label className="text-xs font-semibold text-gray-700">Google Drive Folder Link *</label>
              <input
                type="text"
                value={driveSettings.folderUrl}
                onChange={(e) => setDriveSettings({ ...driveSettings, folderUrl: e.target.value })}
                placeholder="https://drive.google.com/drive/folders/1AbCdEf..."
                className="px-3.5 py-2 border border-gray-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
              />
              {driveSettings.folderId && (
                <p className="text-[11px] text-emerald-700 font-mono">
                  Extracted Folder ID: {driveSettings.folderId}
                </p>
              )}
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-xs font-semibold text-gray-700">Apps Script Web App URL *</label>
              <input
                type="url"
                value={driveSettings.webAppUrl}
                onChange={(e) => setDriveSettings({ ...driveSettings, webAppUrl: e.target.value })}
                placeholder="https://script.google.com/macros/s/.../exec"
                className="px-3.5 py-2 border border-gray-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
              />
            </div>

            <div className="flex flex-col gap-1">
              <label className="text-xs font-semibold text-gray-700">Shared Secret Key (matches Apps Script)</label>
              <input
                type="password"
                value={driveSettings.secret}
                onChange={(e) => setDriveSettings({ ...driveSettings, secret: e.target.value })}
                placeholder={driveSettings.hasSecret ? "Saved (leave blank to keep current)" : "Must match SHARED_SECRET in Apps Script"}
                className="px-3.5 py-2 border border-gray-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
              />
            </div>

            <div className="flex flex-wrap gap-3 pt-2">
              <button
                type="submit"
                disabled={driveSaving}
                className="px-5 py-2.5 bg-[#961d2c] text-white rounded-xl text-sm font-semibold hover:bg-[#7a1623] transition disabled:opacity-50"
              >
                {driveSaving ? "Saving..." : "Save Drive Settings"}
              </button>
              <button
                type="button"
                onClick={handleTestDrive}
                disabled={driveTesting}
                className="px-5 py-2.5 border border-[#961d2c] text-[#961d2c] rounded-xl text-sm font-semibold hover:bg-red-50 transition disabled:opacity-50"
              >
                {driveTesting ? "Testing..." : "Test Drive Connection"}
              </button>
            </div>

            {/* Migrate Existing DB Files to Google Drive */}
            <div className="border-t border-gray-100 pt-4 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-gray-800">Migrate Existing Database Files to Google Drive</h3>
                  <p className="text-xs text-gray-500">
                    Currently stored in database: <strong>{driveSettings.dbFilesCount}</strong> file(s) (
                    <strong>{(driveSettings.dbFilesBytes / (1024 * 1024)).toFixed(2)} MB</strong>). Move them into their entity folders on Drive and update booking links automatically.
                  </p>
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-gray-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={deleteAfterMigrate}
                  onChange={(e) => setDeleteAfterMigrate(e.target.checked)}
                />
                Delete migrated files from database after successful upload (frees Neon storage space)
              </label>

              <div>
                <button
                  type="button"
                  onClick={handleMigrateToDrive}
                  disabled={
                    migratingDrive ||
                    driveSettings.dbFilesCount === 0 ||
                    !driveSettings.enabled ||
                    !driveSettings.configured
                  }
                  className="px-4 py-2 bg-slate-800 text-white rounded-xl text-xs font-semibold hover:bg-slate-900 transition disabled:opacity-40"
                >
                  {migratingDrive
                    ? "Migrating Files to Google Drive..."
                    : `Migrate ${driveSettings.dbFilesCount} File(s) to Google Drive`}
                </button>
              </div>
            </div>
          </form>

          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-6 text-xs text-slate-700 flex flex-col gap-3">
            <h3 className="font-bold text-slate-900 text-sm">3-Minute Drive Setup</h3>
            <ol className="list-decimal ml-4 flex flex-col gap-1.5">
              <li>Create a folder in your Google Drive (e.g. <strong>ITI Attendee Lists</strong>), open it, and copy its link from the browser address bar.</li>
              <li>Open <strong>script.google.com</strong> under the same Google account, create a <strong>New Project</strong>, and paste the script below (set your own <code>SHARED_SECRET</code>).</li>
              <li>Click <strong>Deploy → New deployment → Web app</strong>, set <strong>Execute as: Me</strong> and <strong>Who has access: Anyone</strong>, then authorize Drive access.</li>
              <li>Copy the <strong>Web app URL</strong>, paste it + the folder link + secret here, click <strong>Save Drive Settings</strong>, then <strong>Test Drive Connection</strong>.</li>
            </ol>
            <button
              type="button"
              onClick={handleCopyScript}
              className="mt-2 px-3 py-2 bg-slate-800 text-white rounded-xl text-xs font-semibold hover:bg-slate-900 transition"
            >
              {copiedScript ? "Copied Apps Script ✓" : "Copy Apps Script Code"}
            </button>
          </div>
        </div>
      )}

      {/* TAB 6: REPORTS */}
      {activeTab === "reports" && (
        <div className="flex flex-col gap-6">
          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
            <h2 className="text-lg font-bold text-gray-800 mb-4">Space Usage Statistics</h2>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b text-gray-500 text-xs uppercase">
                    <th className="pb-3">Space</th>
                    <th className="pb-3">Type</th>
                    <th className="pb-3">Entity</th>
                    <th className="pb-3 text-center">Total</th>
                    <th className="pb-3 text-center text-green-600">Approved</th>
                    <th className="pb-3 text-center text-red-600">Rejected</th>
                    <th className="pb-3 text-center text-yellow-600">Pending</th>
                  </tr>
                </thead>
                <tbody>
                  {reports.map((rep) => (
                    <tr key={rep.roomId} className="border-b border-gray-50 last:border-0">
                      <td className="py-3 font-semibold text-gray-800">{rep.roomName}</td>
                      <td className="py-3 text-gray-600">{rep.roomType}</td>
                      <td className="py-3 text-gray-600">{rep.entityName}</td>
                      <td className="py-3 text-center font-bold">{rep.totalReservations}</td>
                      <td className="py-3 text-center text-green-600 font-semibold">{rep.approvedCount}</td>
                      <td className="py-3 text-center text-red-600 font-semibold">{rep.rejectedCount}</td>
                      <td className="py-3 text-center text-yellow-600 font-semibold">{rep.pendingCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="bg-white rounded-2xl shadow-sm border border-gray-100 p-6">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-lg font-bold text-gray-800">Detailed Reservations</h2>
              <select
                value={timeFilter}
                onChange={(e) => setTimeFilter(e.target.value)}
                className="px-3 py-1.5 border border-gray-200 rounded-lg text-sm"
              >
                <option value="all">All Time</option>
                <option value="today">Today</option>
                <option value="week">Next 7 Days</option>
                <option value="month">This Month</option>
              </select>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b text-gray-400 uppercase">
                    <th className="pb-2">Ref</th>
                    <th className="pb-2">Organizer / Entity</th>
                    <th className="pb-2">Space(s)</th>
                    <th className="pb-2">Date</th>
                    <th className="pb-2">Attendees</th>
                    <th className="pb-2 text-center">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredReservations.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-gray-400">
                        No reservations found for this period.
                      </td>
                    </tr>
                  ) : (
                    filteredReservations.map((res) => (
                      <tr key={res.id} className="border-b border-gray-50">
                        <td className="py-3 font-mono font-bold text-[#961d2c]">{res.referenceCode}</td>
                        <td className="py-3">
                          <p className="font-semibold text-gray-800">{res.studentName}</p>
                          <p className="text-gray-400">{res.entityName}</p>
                        </td>
                        <td className="py-3 font-medium text-gray-700">{res.roomName}</td>
                        <td className="py-3">{new Date(res.startTime).toLocaleString()}</td>
                        <td className="py-3">{res.expectedAttendees}</td>
                        <td className="py-3 text-center font-bold">{res.status}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CREATE / EDIT ROOM */}
      {showRoomModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center px-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 flex flex-col gap-3.5 max-h-[90vh] overflow-y-auto">
            <h2 className="text-lg font-bold text-gray-800">
              {editingRoom ? `Edit ${editingRoom.name}` : "Add New Space / Room"}
            </h2>
            {roomError && <p className="text-xs text-red-600 bg-red-50 px-3 py-2 rounded-lg">{roomError}</p>}

            <div className="grid grid-cols-2 gap-3">
              {!editingRoom && (
                <div>
                  <label className="text-xs font-semibold text-gray-600">Numeric ID *</label>
                  <input
                    type="number"
                    value={roomForm.id}
                    onChange={(e) => setRoomForm({ ...roomForm, id: e.target.value })}
                    placeholder="e.g. 104"
                    className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  />
                </div>
              )}
              <div className={editingRoom ? "col-span-2" : ""}>
                <label className="text-xs font-semibold text-gray-600">Space Name *</label>
                <input
                  type="text"
                  value={roomForm.name}
                  onChange={(e) => setRoomForm({ ...roomForm, name: e.target.value })}
                  placeholder="e.g. Main Theater / Lab 104"
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-gray-600">Floor</label>
                <select
                  value={roomForm.floor}
                  onChange={(e) => setRoomForm({ ...roomForm, floor: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                >
                  <option value="0">Ground Floor (0)</option>
                  <option value="1">First Floor (1)</option>
                  <option value="2">Second Floor (2)</option>
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600">Space Type</label>
                <select
                  value={roomForm.type}
                  onChange={(e) => setRoomForm({ ...roomForm, type: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                >
                  {roomTypes.map((t) => (
                    <option key={t.id} value={t.name}>{t.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-semibold text-gray-600">Assigned Entity</label>
                <select
                  value={roomForm.entityId}
                  onChange={(e) => setRoomForm({ ...roomForm, entityId: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                >
                  <option value="">Shared Building</option>
                  {entities.map((en) => (
                    <option key={en.id} value={String(en.id)}>{en.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="text-xs font-semibold text-gray-600">Booking Policy</label>
                <select
                  value={roomForm.bookingMode}
                  onChange={(e) => setRoomForm({ ...roomForm, bookingMode: e.target.value })}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
                >
                  <option value="RequiresApproval">Requires Manager Approval</option>
                  <option value="ListOnly">Auto-Accept (List Only)</option>
                </select>
              </div>
            </div>

            <div>
              <label className="text-xs font-semibold text-gray-600">Capacity *</label>
              <input
                type="number"
                value={roomForm.capacity}
                onChange={(e) => setRoomForm({ ...roomForm, capacity: e.target.value })}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            </div>

            <div>
              <label className="text-xs font-semibold text-gray-600">Amenities (comma-separated)</label>
              <input
                type="text"
                value={roomForm.amenities}
                onChange={(e) => setRoomForm({ ...roomForm, amenities: e.target.value })}
                placeholder="Projector, AC, Whiteboard, Stage"
                className="w-full px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            </div>

            <div className="flex gap-3 pt-2">
              <button onClick={() => setShowRoomModal(false)} className="flex-1 py-2 border border-gray-300 rounded-xl text-sm">
                Cancel
              </button>
              <button onClick={handleSaveRoom} className="flex-1 py-2 bg-[#961d2c] text-white rounded-xl text-sm font-semibold">
                {editingRoom ? "Save Changes" : "Add Space"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CREATE ACCOUNT */}
      {showUserModal && (
        <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center px-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 flex flex-col gap-3">
            <h2 className="text-lg font-bold text-gray-800">Create Account</h2>
            {userError && <p className="text-xs text-red-600 bg-red-50 px-3 py-2 rounded-lg">{userError}</p>}
            <input
              type="text"
              placeholder="Full Name *"
              value={userForm.fullName}
              onChange={(e) => setUserForm({ ...userForm, fullName: e.target.value })}
              className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
            />
            <input
              type="email"
              placeholder="Email *"
              value={userForm.email}
              onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
              className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
            />
            <input
              type="password"
              placeholder="Password (min 6 chars) *"
              value={userForm.password}
              onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
              className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
            />
            <div className="grid grid-cols-2 gap-2">
              <input
                type="tel"
                placeholder="Phone Number"
                value={userForm.phoneNumber}
                onChange={(e) => setUserForm({ ...userForm, phoneNumber: e.target.value })}
                className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
              <input
                type="text"
                placeholder="Position / Title"
                value={userForm.positionTitle}
                onChange={(e) => setUserForm({ ...userForm, positionTitle: e.target.value })}
                className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={userForm.role}
                onChange={(e) => setUserForm({ ...userForm, role: e.target.value })}
                className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
              >
                <option value="Instructor">ITI Instructor</option>
                <option value="EntityRep">Entity Rep</option>
                <option value="Security">Security (Gate)</option>
                <option value="Requester">Requester</option>
              </select>
              <select
                value={userForm.entityId}
                onChange={(e) => setUserForm({ ...userForm, entityId: e.target.value })}
                className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
              >
                <option value="">No Entity</option>
                {entities.map((en) => (
                  <option key={en.id} value={String(en.id)}>{en.name}</option>
                ))}
              </select>
            </div>
            <div className="flex gap-3 pt-2">
              <button onClick={() => setShowUserModal(false)} className="flex-1 py-2 border border-gray-300 rounded-xl text-sm">
                Cancel
              </button>
              <button onClick={handleCreateUser} className="flex-1 py-2 bg-[#961d2c] text-white rounded-xl text-sm font-semibold">
                Create Account
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: RESET USER PASSWORD (ADMIN OVERRIDE — NO OLD PASSWORD NEEDED) */}
      {passwordUser && (
        <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center px-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6 flex flex-col gap-3.5">
            <div>
              <h2 className="text-lg font-bold text-gray-800">Set New Password</h2>
              <p className="text-xs text-gray-500 mt-0.5">
                Updating password for <strong>{passwordUser.name}</strong> ({passwordUser.email}) — no old password required.
              </p>
            </div>
            {passwordError && <p className="text-xs text-red-600 bg-red-50 px-3 py-2 rounded-lg">{passwordError}</p>}
            <input
              type="password"
              placeholder="New Password (min 6 chars)"
              value={newUserPassword}
              onChange={(e) => setNewUserPassword(e.target.value)}
              className="px-3.5 py-2 border border-gray-300 rounded-xl text-sm outline-none focus:ring-2 focus:ring-[#961d2c]"
            />
            <div className="flex gap-3 pt-1">
              <button onClick={() => setPasswordUser(null)} className="flex-1 py-2 border border-gray-300 rounded-xl text-sm">
                Cancel
              </button>
              <button onClick={handleResetUserPassword} className="flex-1 py-2 bg-[#961d2c] text-white rounded-xl text-sm font-semibold">
                Save Password
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: ASSIGN ROOMS TO ITI INSTRUCTOR */}
      {assigningUser && (
        <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center px-4">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 flex flex-col gap-4">
            <div>
              <h2 className="text-lg font-bold text-gray-800">Assign ITI Rooms</h2>
              <p className="text-xs text-gray-500">
                Select which rooms <strong>{assigningUser.name}</strong> can view availability for and book with Auto-Accept.
              </p>
            </div>
            <div className="flex flex-col gap-2 max-h-64 overflow-y-auto">
              {rooms.map((rm) => {
                const checked = selectedAssignedRooms.includes(rm.id);
                return (
                  <label
                    key={rm.id}
                    className={`flex items-center justify-between p-3 rounded-xl border cursor-pointer ${
                      checked ? "border-[#961d2c] bg-red-50" : "border-gray-200"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 text-sm">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() =>
                          setSelectedAssignedRooms((prev) =>
                            prev.includes(rm.id) ? prev.filter((id) => id !== rm.id) : [...prev, rm.id]
                          )
                        }
                      />
                      <div>
                        <p className="font-semibold text-gray-800">{rm.name}</p>
                        <p className="text-xs text-gray-500">
                          #{rm.id} • {rm.type} • {rm.entityName}
                        </p>
                      </div>
                    </div>
                  </label>
                );
              })}
            </div>
            <div className="flex gap-3">
              <button onClick={() => setAssigningUser(null)} className="flex-1 py-2 border border-gray-300 rounded-xl text-sm">
                Cancel
              </button>
              <button onClick={handleSaveAssignedRooms} className="flex-1 py-2 bg-[#961d2c] text-white rounded-xl text-sm font-semibold">
                Save Room Assignment
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminPanel;
