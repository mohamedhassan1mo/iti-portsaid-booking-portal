import express from "express";
import { query } from "../db.js";
import { authenticate, authorizeRoles } from "../middleware/auth.js";
import { hydrateReservationRows, RESERVATION_SELECT } from "./reservations.js";

const router = express.Router();
router.use(authenticate, authorizeRoles("Security", "Admin"));

/**
 * Gate Dashboard feed: confirmed bookings and entity list schedules for Security.
 * Supports ?range=today|tomorrow|upcoming|all and ?q=<search>
 */
router.get("/schedule", async (req, res) => {
  try {
    const range = String(req.query.range || "today").toLowerCase();
    const search = String(req.query.q || "").trim().toLowerCase();

    const result = await query(
      `${RESERVATION_SELECT} WHERE r.status = 'Approved' ORDER BY r.start_time ASC`
    );
    let items = await hydrateReservationRows(result.rows);

    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfTomorrow = new Date(startOfToday.getTime() + 24 * 60 * 60 * 1000);
    const startOfDayAfter = new Date(startOfTomorrow.getTime() + 24 * 60 * 60 * 1000);

    if (range === "today") {
      items = items.filter((item) => {
        const dt = new Date(item.startTime);
        return dt >= startOfToday && dt < startOfTomorrow;
      });
    } else if (range === "tomorrow") {
      items = items.filter((item) => {
        const dt = new Date(item.startTime);
        return dt >= startOfTomorrow && dt < startOfDayAfter;
      });
    } else if (range === "upcoming") {
      items = items.filter((item) => new Date(item.endTime) >= startOfToday);
    }

    if (search) {
      items = items.filter((item) =>
        [
          item.referenceCode,
          item.studentName,
          item.requesterPhone,
          item.entityName,
          item.organizationName,
          item.roomName,
          item.purpose,
        ]
          .filter(Boolean)
          .some((field) => String(field).toLowerCase().includes(search))
      );
    }

    return res.json(items);
  } catch (err) {
    console.error("Security schedule error:", err);
    return res.status(400).json({ error: err.message });
  }
});

export default router;
