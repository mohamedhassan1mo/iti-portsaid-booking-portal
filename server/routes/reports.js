import express from "express";
import { query } from "../db.js";
import { authenticate, authorizeRoles } from "../middleware/auth.js";
import { hydrateReservationRows, RESERVATION_SELECT } from "./reservations.js";
import { extractAssignedRoomIds } from "../services/reservationEngine.js";

const router = express.Router();
router.use(authenticate);

/**
 * Role-scoped calendar feed:
 * - Admin: sees all Approved & Pending reservations.
 * - Instructor: sees ONLY bookings touching their assigned rooms.
 * - Verified EntityRep: sees ONLY bookings touching their entity's rooms.
 * - Requester / Security: 403 Forbidden (public never sees building availability).
 */
router.get("/reservations_report", async (req, res) => {
  try {
    const role = req.user.role;
    if (!["Admin", "Instructor", "EntityRep"].includes(role)) {
      return res.status(403).json({ error: "Calendar availability is restricted." });
    }

    let allowedRoomSet = null;
    if (role === "Instructor") {
      allowedRoomSet = new Set(req.user.assignedRoomIds);
    } else if (role === "EntityRep") {
      if (!req.user.isEntityVerified || !req.user.entityId) {
        return res.status(403).json({ error: "Entity affiliation pending verification." });
      }
      const entityRooms = await query("SELECT id FROM rooms WHERE entity_id = $1", [req.user.entityId]);
      allowedRoomSet = new Set(entityRooms.rows.map((r) => Number(r.id)));
    }

    const result = await query(
      `${RESERVATION_SELECT} WHERE r.status IN ('Approved', 'Pending') ORDER BY r.start_time ASC`
    );

    let rows = result.rows;
    if (allowedRoomSet) {
      rows = rows.filter((row) => extractAssignedRoomIds(row).some((rid) => allowedRoomSet.has(rid)));
    }

    return res.json(await hydrateReservationRows(rows));
  } catch (err) {
    console.error("Reservations report error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.get("/room_usage_report", authorizeRoles("Admin"), async (_req, res) => {
  try {
    const [roomsRes, resRows] = await Promise.all([
      query(
        `SELECT rm.id, rm.name, rm.type, rm.floor, rm.capacity, rm.booking_mode, e.name AS entity_name
         FROM rooms rm
         LEFT JOIN entities e ON rm.entity_id = e.id
         ORDER BY rm.floor ASC, rm.id ASC`
      ),
      query("SELECT id, room_id, assigned_room_ids, status FROM reservations"),
    ]);

    const statsMap = new Map(
      roomsRes.rows.map((rm) => [
        Number(rm.id),
        {
          roomId: Number(rm.id),
          roomName: rm.name,
          roomType: rm.type,
          floor: Number(rm.floor),
          entityName: rm.entity_name || "Shared Building",
          bookingMode: rm.booking_mode,
          totalReservations: 0,
          approvedCount: 0,
          rejectedCount: 0,
          pendingCount: 0,
        },
      ])
    );

    for (const row of resRows.rows) {
      const ids = extractAssignedRoomIds(row);
      for (const rid of ids) {
        const entry = statsMap.get(rid);
        if (!entry) continue;
        entry.totalReservations += 1;
        if (row.status === "Approved") entry.approvedCount += 1;
        else if (row.status === "Rejected") entry.rejectedCount += 1;
        else if (row.status === "Pending") entry.pendingCount += 1;
      }
    }

    return res.json([...statsMap.values()]);
  } catch (err) {
    console.error("Room usage report error:", err);
    return res.status(400).json({ error: err.message });
  }
});

function csvEscape(value) {
  const str = String(value ?? "");
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

router.get("/export-csv", authorizeRoles("Admin"), async (req, res) => {
  try {
    const result = await query(`${RESERVATION_SELECT} ORDER BY r.start_time DESC`);
    const items = await hydrateReservationRows(result.rows);

    const headers = [
      "Reference Code",
      "Status",
      "Kind",
      "Entity / Org",
      "Requester",
      "Email",
      "Phone",
      "Space(s)",
      "Start Time",
      "End Time",
      "Attendees",
      "Purpose",
      "Attendee List",
      "Actioned By",
      "Rejection / Cancel Reason",
    ];

    const lines = [
      headers.map(csvEscape).join(","),
      ...items.map((r) =>
        [
          r.referenceCode,
          r.status,
          r.bookingKind,
          r.entityName,
          r.studentName,
          r.studentEmail,
          r.requesterPhone,
          r.roomName,
          r.startTime,
          r.endTime,
          r.expectedAttendees,
          r.purpose,
          r.attendeeListName || "Missing",
          r.actionByName || "",
          r.rejectionReason || "",
        ]
          .map(csvEscape)
          .join(",")
      ),
    ];

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="iti-reservations-report.csv"`);
    return res.send(lines.join("\n"));
  } catch (err) {
    console.error("Export CSV error:", err);
    return res.status(400).json({ error: err.message });
  }
});

export default router;
