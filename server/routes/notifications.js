import express from "express";
import { authenticate, authorizeRoles } from "../middleware/auth.js";
import {
  autoDetectAndSaveTelegramChat,
  getManagerAlertConfig,
  notifyManagerExternal,
  saveManagerAlertConfig,
} from "../services/managerAlertService.js";
import {
  getUserNotifications,
  markAllNotificationsAsRead,
  markNotificationAsRead,
} from "../services/notificationService.js";

const router = express.Router();
router.use(authenticate);

router.get("/", async (req, res) => {
  try {
    const notifications = await getUserNotifications(req.user.userId);
    return res.json(notifications);
  } catch (err) {
    console.error("Get notifications error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.get("/manager-alert-settings", authorizeRoles("Admin"), async (req, res) => {
  try {
    const cfg = await getManagerAlertConfig();
    return res.json(cfg);
  } catch (err) {
    console.error("Get manager alert settings error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.put("/manager-alert-settings", authorizeRoles("Admin"), async (req, res) => {
  try {
    const cfg = await saveManagerAlertConfig(req.body || {});
    return res.json(cfg);
  } catch (err) {
    console.error("Save manager alert settings error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.post("/manager-alert-settings/test", authorizeRoles("Admin"), async (req, res) => {
  try {
    const result = await notifyManagerExternal({
      title: "Test Manager Alert",
      message: "This is a test notification from ITI Portsaid Booking Portal.",
      details: {
        referenceCode: "TEST-001",
        bookingKind: "System Check",
        organization: "ITI Portsaid Branch",
      },
    });
    return res.json(result);
  } catch (err) {
    console.error("Test manager alert error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.post("/manager-alert-settings/detect-telegram", authorizeRoles("Admin"), async (req, res) => {
  try {
    const result = await autoDetectAndSaveTelegramChat(req.body?.telegramBotToken);
    if (!result.ok) {
      return res.status(400).json({ error: result.error });
    }
    return res.json(result);
  } catch (err) {
    console.error("Detect telegram error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.put("/:id/read", async (req, res) => {
  try {
    await markNotificationAsRead(Number(req.params.id), req.user.userId);
    return res.sendStatus(200);
  } catch (err) {
    console.error("Mark notification read error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.put("/mark-all-read", async (req, res) => {
  try {
    await markAllNotificationsAsRead(req.user.userId);
    return res.sendStatus(200);
  } catch (err) {
    console.error("Mark all notifications read error:", err);
    return res.status(400).json({ error: err.message });
  }
});

export default router;
