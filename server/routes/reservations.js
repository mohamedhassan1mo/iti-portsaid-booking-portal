import crypto from "node:crypto";
import express from "express";
import { query, queryOne } from "../db.js";
import { authenticate, authorizeRoles } from "../middleware/auth.js";
import { notifyManagerExternal } from "../services/managerAlertService.js";
import { createNotification } from "../services/notificationService.js";
import {
  evaluateRoomsForRequest,
  expandRecurrenceSlots,
  extractAssignedRoomIds,
  findRoomConflicts,
  generateReferenceCode,
  safeJsonArray,
  validateReservationWindow,
} from "../services/reservationEngine.js";

const router = express.Router();
router.use(authenticate);

export const RESERVATION_SELECT = `
  SELECT r.*,
         rm.name AS primary_room_name, rm.type AS primary_room_type, rm.floor AS primary_room_floor,
         u.full_name AS requester_name, u.email AS requester_email, u.phone_number AS requester_phone,
         u.position_title AS requester_position,
         e.name AS entity_name,
         ab.full_name AS action_by_name, ab.email AS action_by_email,
         ci.full_name AS checked_in_by_name
  FROM reservations r
  LEFT JOIN rooms rm ON r.room_id = rm.id
  INNER JOIN users u ON r.user_id = u.id
  LEFT JOIN entities e ON r.entity_id = e.id
  LEFT JOIN users ab ON r.action_by_id = ab.id
  LEFT JOIN users ci ON r.checked_in_by_id = ci.id
`;

export async function hydrateReservationRows(rows) {
  if (rows.length === 0) return [];
  const roomsRes = await query("SELECT id, name, floor, type, capacity FROM rooms");
  const roomMap = new Map(
    roomsRes.rows.map((r) => [
      Number(r.id),
      { id: Number(r.id), name: r.name, floor: Number(r.floor), type: r.type, capacity: Number(r.capacity) },
    ])
  );

  return rows.map((row) => {
    const assignedRoomIds = extractAssignedRoomIds(row);
    const assignedRooms = assignedRoomIds.map((id) => roomMap.get(id)).filter(Boolean);
    const requestedSpaceTypes = safeJsonArray(row.requested_space_types);
    const roomLabel =
      assignedRooms.length > 0
        ? assignedRooms.map((r) => r.name).join(" + ")
        : requestedSpaceTypes.length > 0
          ? `Requested: ${requestedSpaceTypes.join(", ")}`
          : "Pending Room Assignment";

    return {
      id: Number(row.id),
      referenceCode: row.reference_code,
      bookingKind: row.booking_kind || "Regular",
      roomId: row.room_id ? Number(row.room_id) : null,
      assignedRoomIds,
      assignedRooms,
      requestedSpaceTypes,
      roomName: roomLabel,
      roomType: assignedRooms[0]?.type || requestedSpaceTypes[0] || "",
      floor: assignedRooms.length > 0 ? assignedRooms[0].floor : null,
      studentName: row.requester_name,
      studentEmail: row.requester_email,
      requesterPhone: row.requester_phone || "",
      requesterPosition: row.requester_position || "",
      entityId: row.entity_id ? Number(row.entity_id) : null,
      entityName: row.entity_name || row.organization_name || "External",
      organizationName: row.organization_name || row.entity_name || "External",
      startTime: row.start_time,
      endTime: row.end_time,
      expectedAttendees: Number(row.expected_attendees || 1),
      purpose: row.purpose,
      justification: row.justification || "",
      status: row.status,
      rejectionReason: row.rejection_reason || null,
      adminNotes: row.admin_notes || null,
      actionByName: row.action_by_name || null,
      actionByEmail: row.action_by_email || null,
      actionedAt: row.actioned_at || null,
      attendeeListUrl: row.attendee_list_url || null,
      attendeeListName: row.attendee_list_name || null,
      hasAttendeeList: Boolean(row.attendee_list_url),
      checkedInAt: row.checked_in_at || null,
      checkedInByName: row.checked_in_by_name || null,
      recurrenceGroupId: row.recurrence_group_id || null,
      createdAt: row.created_at,
    };
  });
}

async function notifyRole(roleName, title, message, details = null) {
  const usersRes = await query("SELECT id FROM users WHERE role = $1", [roleName]);
  for (const u of usersRes.rows) {
    await createNotification(u.id, title, message);
  }
  // External Email + Telegram alerts are strictly restricted to the sole ITI Manager account
  if (roleName === "Admin") {
    await notifyManagerExternal({ title, message, details });
  }
}

/**
 * Create a booking or event request:
 * - Public Requester / Event request: submits by requestedSpaceTypes (no roomIds) -> Pending Admin review.
 * - Instructor booking assigned ITI room(s): supports recurrence -> Auto-Accept (Approved).
 * - Verified EntityRep booking entity's room(s): supports recurrence ->
 *     ListOnly room requires attendeeListUrl & auto-confirms for Admin/Security;
 *     RequiresApproval room goes Pending Admin approval.
 * - Admin direct booking: supports any room(s) + recurrence -> Auto-Approved.
 */
router.post("/", async (req, res) => {
  try {
    const user = req.user;
    const role = user.role;

    const rawRoomIds = Array.isArray(req.body.roomIds)
      ? req.body.roomIds.map(Number).filter((n) => Number.isInteger(n) && n > 0)
      : req.body.roomId
        ? [Number(req.body.roomId)].filter((n) => Number.isInteger(n) && n > 0)
        : [];

    const requestedSpaceTypes = Array.isArray(req.body.requestedSpaceTypes)
      ? req.body.requestedSpaceTypes.map((s) => String(s).trim()).filter(Boolean)
      : [];

    const purpose = String(req.body.purpose || "").trim();
    const justification = req.body.justification ? String(req.body.justification).trim() : "";
    const expectedAttendees = Math.max(Number(req.body.expectedAttendees || 1), 1);
    const useSavedRoster = Boolean(req.body.useSavedRoster);
    const saveAsDefaultRoster = Boolean(req.body.saveAsDefaultRoster);
    let attendeeListUrl = req.body.attendeeListUrl ? String(req.body.attendeeListUrl).trim() : null;
    let attendeeListName = req.body.attendeeListName ? String(req.body.attendeeListName).trim() : null;
    const bookingKindInput = String(req.body.bookingKind || "Regular");

    if (useSavedRoster && !attendeeListUrl) {
      if (!user.savedRosterUrl) {
        return res.status(400).json({
          error: "No saved team roster found on your account. Please upload a file first.",
        });
      }
      attendeeListUrl = user.savedRosterUrl;
      attendeeListName = user.savedRosterName || "team-roster";
    }

    if (!purpose) {
      return res.status(400).json({ error: "Purpose / Event title is required." });
    }

    const { startIso, endIso } = validateReservationWindow(req.body.startTime, req.body.endTime);

    // Determine whether this is a direct room booking or an unassigned space-type request
    const isDirectRoomBooking = rawRoomIds.length > 0;

    if (!isDirectRoomBooking && requestedSpaceTypes.length === 0) {
      return res.status(400).json({ error: "Please select at least one space type (e.g., Theater, Cafeteria, Lab)." });
    }

    let bookingKind = bookingKindInput;
    let status = "Pending";
    let actionById = null;
    let actionedAt = null;
    let targetRooms = [];

    if (isDirectRoomBooking) {
      // Load requested rooms
      for (const rid of rawRoomIds) {
        const rm = await queryOne("SELECT * FROM rooms WHERE id = $1", [rid]);
        if (!rm) return res.status(404).json({ error: `Room #${rid} not found.` });
        if (!Boolean(rm.is_active)) return res.status(400).json({ error: `${rm.name} is currently inactive.` });
        targetRooms.push(rm);
      }

      if (role === "Admin") {
        status = "Approved";
        actionById = user.userId;
        actionedAt = new Date().toISOString();
      } else if (role === "Instructor") {
        const allAssigned = targetRooms.every((rm) => user.assignedRoomIds.includes(Number(rm.id)));
        if (!allAssigned) {
          return res.status(403).json({
            error: "You can only directly book your assigned ITI rooms. Use 'Submit Request' for shared/event spaces.",
          });
        }
        status = "Approved"; // Auto-Accept for ITI Instructors on their assigned rooms!
        actionById = user.userId;
        actionedAt = new Date().toISOString();
      } else if (role === "EntityRep" && user.isEntityVerified && user.entityId) {
        const allOwnedByEntity = targetRooms.every((rm) => Number(rm.entity_id) === user.entityId);
        if (!allOwnedByEntity) {
          return res.status(403).json({
            error: "You can only directly schedule rooms belonging to your entity. Use 'Submit Request' for shared/event spaces.",
          });
        }
        const allListOnly = targetRooms.every((rm) => rm.booking_mode === "ListOnly");
        if (allListOnly) {
          if (!attendeeListUrl) {
            return res.status(400).json({
              error: "An attendee list file (PDF / Excel / CSV) is required for List-Only entity rooms.",
            });
          }
          bookingKind = "EntityList";
          status = "Approved"; // Logged automatically for Manager & Security review
          actionById = user.userId;
          actionedAt = new Date().toISOString();
        } else {
          status = "Pending";
        }
      } else {
        return res.status(403).json({
          error: "Direct room selection is restricted. Please submit a space-type booking request for manager approval.",
        });
      }
    } else {
      // Unassigned space-type request (general public / event organizers / shared-space requests)
      if (!justification && role === "Requester") {
        return res.status(400).json({ error: "Please provide justification/details for your booking request." });
      }
      bookingKind = bookingKindInput === "Event" ? "Event" : "Regular";
      status = "Pending";
    }

    // Expand recurrence ONLY for Admin, Instructor, and verified EntityRep direct bookings
    const allowRecurrence = isDirectRoomBooking && ["Admin", "Instructor", "EntityRep"].includes(role);
    const slots = allowRecurrence
      ? expandRecurrenceSlots(startIso, endIso, req.body.recurrence)
      : [{ startIso, endIso }];

    // Pre-check conflicts across ALL slots before inserting anything (atomic validation!)
    if (isDirectRoomBooking) {
      for (const slot of slots) {
        const conflicts = await findRoomConflicts(rawRoomIds, slot.startIso, slot.endIso);
        if (conflicts.length > 0) {
          const dayStr = new Date(slot.startIso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
          return res.status(400).json({
            error: `Room conflict detected on ${dayStr} (${conflicts[0].purpose}). No bookings were created.`,
          });
        }
      }
    }

    const recurrenceGroupId = slots.length > 1 ? crypto.randomUUID() : null;
    const nowIso = new Date().toISOString();
    const createdRecords = [];

    for (const slot of slots) {
      const referenceCode = await generateReferenceCode();
      const inserted = await query(
        `INSERT INTO reservations (
           reference_code, booking_kind, room_id, assigned_room_ids, requested_space_types,
           user_id, entity_id, organization_name, start_time, end_time, expected_attendees,
           purpose, justification, status, action_by_id, actioned_at,
           attendee_list_url, attendee_list_name, recurrence_group_id, created_at
         ) VALUES (
           $1, $2, $3, $4, $5,
           $6, $7, $8, $9, $10, $11,
           $12, $13, $14, $15, $16,
           $17, $18, $19, $20
         ) RETURNING id, reference_code`,
        [
          referenceCode,
          bookingKind,
          rawRoomIds[0] ?? null,
          JSON.stringify(rawRoomIds),
          JSON.stringify(requestedSpaceTypes),
          user.userId,
          user.entityId ?? null,
          user.entityName || user.organizationName || "External",
          slot.startIso,
          slot.endIso,
          expectedAttendees,
          purpose,
          justification || null,
          status,
          actionById,
          actionedAt,
          attendeeListUrl,
          attendeeListName,
          recurrenceGroupId,
          nowIso,
        ]
      );
      createdRecords.push({
        id: Number(inserted.rows[0].id),
        referenceCode: inserted.rows[0].reference_code,
      });
    }

    if (saveAsDefaultRoster && attendeeListUrl) {
      await query("UPDATE users SET saved_roster_url = $1, saved_roster_name = $2 WHERE id = $3", [
        attendeeListUrl,
        attendeeListName || "team-roster",
        user.userId,
      ]);
    }

    const dateLabel = new Date(startIso).toLocaleDateString("en-US", { month: "short", day: "2-digit" });
    const timeRangeLabel = `${new Date(startIso).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })} - ${new Date(endIso).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}`;
    const spacesSummary = targetRooms.length > 0 ? targetRooms.map((r) => r.name).join(" + ") : requestedSpaceTypes.join(", ");
    const orgSummary = user.entityName || user.organizationName || "External";
    const alertDetails = {
      referenceCode: createdRecords[0]?.referenceCode,
      bookingKind,
      requesterName: user.fullName,
      organization: orgSummary,
      phone: user.phoneNumber || "",
      spaces: spacesSummary,
      dateTime: `${dateLabel} (${timeRangeLabel})`,
      attendees: expectedAttendees,
    };

    if (status === "Pending") {
      await notifyRole(
        "Admin",
        "New Booking Request",
        `${user.fullName} (${orgSummary}) requested ${spacesSummary} on ${dateLabel} (${expectedAttendees} attendees).`,
        alertDetails
      );
    } else if (bookingKind === "EntityList") {
      await notifyRole(
        "Admin",
        "New Entity Schedule & List Submitted",
        `${user.entityName} submitted ${createdRecords.length} session(s) on ${spacesSummary} starting ${dateLabel} with attendee list.`,
        alertDetails
      );
      await notifyRole(
        "Security",
        "New Entity Attendee List",
        `${user.entityName} scheduled ${spacesSummary} on ${dateLabel}. Attendee list ready.`
      );
    } else if (status === "Approved") {
      await notifyRole(
        "Security",
        "New Confirmed Booking",
        `${user.fullName} booked ${spacesSummary} on ${dateLabel} (${createdRecords[0].referenceCode}).`
      );
    }

    return res.status(201).json({
      reservationId: createdRecords[0].id,
      referenceCode: createdRecords[0].referenceCode,
      createdCount: createdRecords.length,
      isApproved: status === "Approved",
      status,
      message:
        status === "Approved"
          ? bookingKind === "EntityList"
            ? `Schedule & attendee list logged (${createdRecords.length} session${createdRecords.length > 1 ? "s" : ""}). Visible to Manager and Gate Security.`
            : `Confirmed automatically! Reference: ${createdRecords[0].referenceCode}${createdRecords.length > 1 ? ` (${createdRecords.length} sessions)` : ""}.`
          : `Request submitted (${createdRecords[0].referenceCode}) and sent to ITI Manager for review.`,
    });
  } catch (err) {
    console.error("Create reservation error:", err);
    return res.status(400).json({ error: err.message });
  }
});

/**
 * Admin-only live availability matcher for reviewing a pending request.
 * Returns every active room annotated with Available/Booked, conflicts, capacity warning, and 30-min turnaround warning.
 */
router.get("/:id/availability", authorizeRoles("Admin"), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const reservation = await queryOne("SELECT * FROM reservations WHERE id = $1", [id]);
    if (!reservation) return res.status(404).json({ error: "Reservation not found." });

    const rooms = await evaluateRoomsForRequest(reservation);
    return res.json({
      reservationId: id,
      expectedAttendees: Number(reservation.expected_attendees || 1),
      requestedSpaceTypes: safeJsonArray(reservation.requested_space_types),
      startTime: reservation.start_time,
      endTime: reservation.end_time,
      rooms,
    });
  } catch (err) {
    console.error("Evaluate availability error:", err);
    return res.status(400).json({ error: err.message });
  }
});

/**
 * Admin approves a pending request, assigning one or more rooms (for multi-space events or standard requests).
 */
router.post("/approve/:reservationId", authorizeRoles("Admin"), async (req, res) => {
  try {
    const reservationId = Number(req.params.reservationId);
    const reservation = await queryOne(
      `SELECT r.*, u.full_name, u.email FROM reservations r INNER JOIN users u ON r.user_id = u.id WHERE r.id = $1`,
      [reservationId]
    );
    if (!reservation) return res.status(404).json({ error: "Reservation not found." });
    if (reservation.status !== "Pending") {
      return res.status(400).json({ error: "Only pending reservations can be approved." });
    }

    const providedRoomIds = Array.isArray(req.body?.assignedRoomIds)
      ? req.body.assignedRoomIds.map(Number).filter((n) => Number.isInteger(n) && n > 0)
      : req.body?.roomId
        ? [Number(req.body.roomId)].filter((n) => Number.isInteger(n) && n > 0)
        : extractAssignedRoomIds(reservation);

    if (providedRoomIds.length === 0) {
      return res.status(400).json({ error: "Please select at least one room/space to assign before approving." });
    }

    const assignedRooms = [];
    for (const rid of providedRoomIds) {
      const rm = await queryOne("SELECT * FROM rooms WHERE id = $1", [rid]);
      if (!rm) return res.status(404).json({ error: `Room #${rid} not found.` });
      assignedRooms.push(rm);
    }

    const conflicts = await findRoomConflicts(providedRoomIds, reservation.start_time, reservation.end_time, {
      excludeReservationId: reservationId,
      approvedOnly: true,
    });
    if (conflicts.length > 0) {
      return res.status(400).json({
        error: `Cannot approve: conflicts with "${conflicts[0].purpose}" (${conflicts[0].reference_code}).`,
      });
    }

    const adminNotes = req.body?.adminNotes ? String(req.body.adminNotes).trim() : null;
    const nowIso = new Date().toISOString();

    await query(
      `UPDATE reservations
       SET room_id = $1, assigned_room_ids = $2, status = 'Approved',
           admin_notes = $3, action_by_id = $4, actioned_at = $5, updated_at = $5
       WHERE id = $6`,
      [providedRoomIds[0], JSON.stringify(providedRoomIds), adminNotes, req.user.userId, nowIso, reservationId]
    );

    const roomNames = assignedRooms.map((r) => r.name).join(" + ");
    await createNotification(
      reservation.user_id,
      "Reservation Approved",
      `Your request (${reservation.reference_code}) was approved! Assigned space: ${roomNames}.${adminNotes ? ` Note: ${adminNotes}` : ""}`
    );

    await notifyRole(
      "Security",
      "New Approved Booking",
      `${reservation.full_name} (${reservation.organization_name || "External"}) approved for ${roomNames} — Ref: ${reservation.reference_code}.`
    );

    return res.json({ message: `Reservation approved and assigned to ${roomNames}.` });
  } catch (err) {
    console.error("Approve reservation error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.post("/reject/:reservationId", authorizeRoles("Admin"), async (req, res) => {
  try {
    const reservationId = Number(req.params.reservationId);
    const rejectionReason = String(req.body?.rejectionReason || "").trim() || null;

    const reservation = await queryOne(
      `SELECT r.*, u.full_name, u.email FROM reservations r INNER JOIN users u ON r.user_id = u.id WHERE r.id = $1`,
      [reservationId]
    );
    if (!reservation) return res.status(404).json({ error: "Reservation not found." });
    if (reservation.status !== "Pending") {
      return res.status(400).json({ error: "Only pending reservations can be rejected." });
    }

    const nowIso = new Date().toISOString();
    await query(
      `UPDATE reservations
       SET status = 'Rejected', rejection_reason = $1, action_by_id = $2, actioned_at = $3, updated_at = $3
       WHERE id = $4`,
      [rejectionReason, req.user.userId, nowIso, reservationId]
    );

    await createNotification(
      reservation.user_id,
      "Reservation Declined",
      rejectionReason
        ? `Your request (${reservation.reference_code}) was declined. Reason: ${rejectionReason}`
        : `Your request (${reservation.reference_code}) was declined.`
    );

    return res.json({ message: "Reservation has been rejected." });
  } catch (err) {
    console.error("Reject reservation error:", err);
    return res.status(400).json({ error: err.message });
  }
});

/**
 * Admin emergency override: cancel ANY approved or pending booking and notify the owner + Security.
 */
router.post("/cancel-admin/:reservationId", authorizeRoles("Admin"), async (req, res) => {
  try {
    const reservationId = Number(req.params.reservationId);
    const reason = String(req.body?.reason || "Cancelled by ITI Administration").trim();
    const reservation = await queryOne("SELECT * FROM reservations WHERE id = $1", [reservationId]);
    if (!reservation) return res.status(404).json({ error: "Reservation not found." });

    const nowIso = new Date().toISOString();
    await query(
      `UPDATE reservations
       SET status = 'Cancelled', rejection_reason = $1, action_by_id = $2, actioned_at = $3, updated_at = $3
       WHERE id = $4`,
      [reason, req.user.userId, nowIso, reservationId]
    );

    await createNotification(
      reservation.user_id,
      "Reservation Cancelled by Admin",
      `Your booking (${reservation.reference_code}) was cancelled by ITI Administration. Reason: ${reason}`
    );
    await notifyRole(
      "Security",
      "Booking Cancelled",
      `Booking ${reservation.reference_code} (${reservation.purpose}) was cancelled by ITI Administration.`
    );

    return res.json({ message: "Reservation cancelled by Admin." });
  } catch (err) {
    console.error("Admin cancel reservation error:", err);
    return res.status(400).json({ error: err.message });
  }
});

/**
 * Owner or Admin can attach/update an attendee list file on a Pending or Approved reservation without re-submitting.
 */
router.put("/:id/attendee-list", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const useSavedRoster = Boolean(req.body?.useSavedRoster);
    const saveAsDefaultRoster = Boolean(req.body?.saveAsDefaultRoster);
    let attendeeListUrl = String(req.body?.attendeeListUrl || "").trim();
    let attendeeListName = String(req.body?.attendeeListName || "attendee-list").trim();

    if (useSavedRoster && !attendeeListUrl) {
      if (!req.user.savedRosterUrl) {
        return res.status(400).json({
          error: "No saved team roster found on your account. Please upload a file first.",
        });
      }
      attendeeListUrl = req.user.savedRosterUrl;
      attendeeListName = req.user.savedRosterName || "team-roster";
    }

    if (!attendeeListUrl) {
      return res.status(400).json({ error: "attendeeListUrl is required." });
    }

    const existing = await queryOne("SELECT * FROM reservations WHERE id = $1", [id]);
    if (!existing) return res.status(404).json({ error: "Reservation not found." });
    if (existing.user_id !== req.user.userId && req.user.role !== "Admin") {
      return res.status(403).json({ error: "You are not authorized to update this reservation." });
    }
    if (!["Pending", "Approved"].includes(existing.status)) {
      return res.status(400).json({ error: "Attendee lists can only be updated on Pending or Approved bookings." });
    }

    await query(
      `UPDATE reservations SET attendee_list_url = $1, attendee_list_name = $2, updated_at = $3 WHERE id = $4`,
      [attendeeListUrl, attendeeListName, new Date().toISOString(), id]
    );

    if (saveAsDefaultRoster && attendeeListUrl) {
      await query("UPDATE users SET saved_roster_url = $1, saved_roster_name = $2 WHERE id = $3", [
        attendeeListUrl,
        attendeeListName || "team-roster",
        req.user.userId,
      ]);
    }

    await notifyRole(
      "Admin",
      "Attendee List Uploaded",
      `${req.user.fullName} uploaded "${attendeeListName}" for booking ${existing.reference_code}.`,
      {
        referenceCode: existing.reference_code,
        bookingKind: existing.booking_kind,
        requesterName: req.user.fullName,
        organization: existing.organization_name || req.user.entityName || "",
        dateTime: new Date(existing.start_time).toLocaleString(),
        attendees: existing.expected_attendees,
      }
    );
    if (existing.status === "Approved") {
      await notifyRole(
        "Security",
        "Attendee List Updated",
        `Attendee list "${attendeeListName}" is now ready for ${existing.reference_code}.`
      );
    }

    return res.json({ message: "Attendee list attached successfully.", attendeeListUrl, attendeeListName });
  } catch (err) {
    console.error("Update attendee list error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.put("/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await queryOne("SELECT * FROM reservations WHERE id = $1", [id]);
    if (!existing) return res.status(404).json({ error: "Reservation not available." });
    if (existing.user_id !== req.user.userId && req.user.role !== "Admin") {
      return res.status(403).json({ error: "You are not authorized to update this reservation." });
    }

    if (req.user.role !== "Admin" && new Date(existing.start_time) < new Date(Date.now() + 24 * 60 * 60 * 1000)) {
      return res.status(400).json({ error: "Reservations cannot be changed less than 24 hours before start time." });
    }

    const { startIso, endIso } = validateReservationWindow(req.body.startTime, req.body.endTime);
    const assignedIds = extractAssignedRoomIds(existing);
    if (assignedIds.length > 0) {
      const conflicts = await findRoomConflicts(assignedIds, startIso, endIso, { excludeReservationId: id });
      if (conflicts.length > 0) {
        return res.status(400).json({ error: "The new time conflicts with another booking." });
      }
    }

    await query(
      `UPDATE reservations
       SET start_time = $1, end_time = $2, purpose = $3, justification = $4,
           expected_attendees = $5, updated_at = $6
       WHERE id = $7`,
      [
        startIso,
        endIso,
        String(req.body.purpose || existing.purpose).trim(),
        req.body.justification !== undefined ? String(req.body.justification).trim() : existing.justification,
        req.body.expectedAttendees ? Number(req.body.expectedAttendees) : existing.expected_attendees,
        new Date().toISOString(),
        id,
      ]
    );

    return res.json({ message: "Your reservation has been modified successfully." });
  } catch (err) {
    console.error("Update reservation error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await queryOne("SELECT * FROM reservations WHERE id = $1", [id]);
    if (!existing) return res.status(404).json({ error: "Reservation not available." });
    if (existing.user_id !== req.user.userId && req.user.role !== "Admin") {
      return res.status(403).json({ error: "You are not authorized to cancel this reservation." });
    }

    if (req.user.role !== "Admin" && new Date(existing.start_time) < new Date(Date.now() + 24 * 60 * 60 * 1000)) {
      return res.status(400).json({ error: "Reservations cannot be cancelled less than 24 hours before start time." });
    }

    await query("UPDATE reservations SET status = 'Cancelled', updated_at = $1 WHERE id = $2", [
      new Date().toISOString(),
      id,
    ]);
    return res.json({ message: "Your reservation has been successfully cancelled." });
  } catch (err) {
    console.error("Cancel reservation error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.get("/pending", authorizeRoles("Admin"), async (_req, res) => {
  try {
    const result = await query(`${RESERVATION_SELECT} WHERE r.status = 'Pending' ORDER BY r.created_at ASC`);
    return res.json(await hydrateReservationRows(result.rows));
  } catch (err) {
    console.error("Get pending reservations error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.get("/rejected", authorizeRoles("Admin"), async (_req, res) => {
  try {
    const result = await query(`${RESERVATION_SELECT} WHERE r.status = 'Rejected' ORDER BY r.created_at DESC`);
    return res.json(await hydrateReservationRows(result.rows));
  } catch (err) {
    console.error("Get rejected reservations error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.get("/all", authorizeRoles("Admin"), async (_req, res) => {
  try {
    const result = await query(`${RESERVATION_SELECT} ORDER BY r.created_at DESC`);
    return res.json(await hydrateReservationRows(result.rows));
  } catch (err) {
    console.error("Get all reservations error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.get("/me", async (req, res) => {
  try {
    const result = await query(
      `${RESERVATION_SELECT} WHERE r.user_id = $1 ORDER BY r.created_at DESC`,
      [req.user.userId]
    );
    return res.json(await hydrateReservationRows(result.rows));
  } catch (err) {
    console.error("Get my reservations error:", err);
    return res.status(400).json({ error: err.message });
  }
});

export default router;
