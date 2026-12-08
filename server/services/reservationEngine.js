import crypto from "node:crypto";
import { query, queryOne } from "../db.js";

const MIN_DURATION_MINS = 30;
const MAX_DURATION_MINS = 12 * 60; // Up to 12 hours per day for full-day events/courses
const TURNAROUND_BUFFER_MS = 30 * 60 * 1000; // 30-minute warning window before/after

export function safeJsonArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value !== "string" || !value.trim()) return [];
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function validateReservationWindow(startInput, endInput, { allowPast = false } = {}) {
  const start = new Date(startInput);
  const end = new Date(endInput);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new Error("Invalid reservation start or end time.");
  }
  if (!allowPast && start <= new Date()) {
    throw new Error("Reservation start time must be in the future.");
  }
  if (end <= start) {
    throw new Error("End time must be after start time.");
  }
  const diffMins = (end - start) / (1000 * 60);
  if (diffMins < MIN_DURATION_MINS) {
    throw new Error("The booking period cannot be less than 30 minutes.");
  }
  if (diffMins > MAX_DURATION_MINS) {
    throw new Error("The booking period cannot exceed 12 hours in a single session.");
  }
  return { startIso: start.toISOString(), endIso: end.toISOString() };
}

/**
 * Expand optional recurrence config ({ frequency: 'daily'|'weekly', weeks: 1..12, daysOfWeek?: [0..6], occurrences?: 1..30 })
 * into concrete { startIso, endIso } slots.
 */
export function expandRecurrenceSlots(startIso, endIso, recurrence) {
  const baseStart = new Date(startIso);
  const baseEnd = new Date(endIso);
  const durationMs = baseEnd - baseStart;

  if (!recurrence || !recurrence.frequency || recurrence.frequency === "none") {
    return [{ startIso: baseStart.toISOString(), endIso: baseEnd.toISOString() }];
  }

  const frequency = String(recurrence.frequency).toLowerCase();
  const slots = [];

  if (frequency === "daily") {
    const count = Math.min(Math.max(Number(recurrence.occurrences || recurrence.weeks || 1), 1), 30);
    for (let i = 0; i < count; i++) {
      const s = new Date(baseStart.getTime() + i * 24 * 60 * 60 * 1000);
      const e = new Date(s.getTime() + durationMs);
      slots.push({ startIso: s.toISOString(), endIso: e.toISOString() });
    }
    return slots;
  }

  if (frequency === "weekly") {
    const weeks = Math.min(Math.max(Number(recurrence.weeks || 1), 1), 12);
    const selectedDays = Array.isArray(recurrence.daysOfWeek) && recurrence.daysOfWeek.length > 0
      ? [...new Set(recurrence.daysOfWeek.map(Number).filter((d) => d >= 0 && d <= 6))].sort((a, b) => a - b)
      : [baseStart.getDay()];

    const seen = new Set();
    const startOfBaseWeek = new Date(baseStart);
    startOfBaseWeek.setDate(baseStart.getDate() - baseStart.getDay());

    for (let week = 0; week < weeks; week++) {
      for (const dow of selectedDays) {
        const candidate = new Date(startOfBaseWeek);
        candidate.setDate(startOfBaseWeek.getDate() + week * 7 + dow);
        candidate.setHours(
          baseStart.getHours(),
          baseStart.getMinutes(),
          baseStart.getSeconds(),
          baseStart.getMilliseconds()
        );
        if (candidate < baseStart) continue;
        const key = candidate.toISOString();
        if (seen.has(key)) continue;
        seen.add(key);
        slots.push({
          startIso: key,
          endIso: new Date(candidate.getTime() + durationMs).toISOString(),
        });
      }
    }

    if (slots.length === 0) {
      slots.push({ startIso: baseStart.toISOString(), endIso: baseEnd.toISOString() });
    }
    return slots;
  }

  return [{ startIso: baseStart.toISOString(), endIso: baseEnd.toISOString() }];
}

export async function generateReferenceCode() {
  const year = new Date().getFullYear();
  const countRow = await queryOne("SELECT COUNT(*) AS cnt FROM reservations");
  const nextNum = Number(countRow?.cnt || 0) + 1;
  const suffix = crypto.randomBytes(2).toString("hex").toUpperCase();
  const padded = String(nextNum).padStart(4, "0");
  return `ITI-${year}-${padded}-${suffix}`;
}

export function extractAssignedRoomIds(row) {
  const arr = safeJsonArray(row.assigned_room_ids).map(Number).filter((n) => Number.isInteger(n) && n > 0);
  if (arr.length > 0) return arr;
  if (row.room_id) return [Number(row.room_id)];
  return [];
}

/**
 * Find any active (non-Rejected, non-Cancelled) reservations overlapping [startIso, endIso] on any of roomIds.
 */
export async function findRoomConflicts(roomIds, startIso, endIso, { excludeReservationId = null, approvedOnly = false } = {}) {
  const targetRoomSet = new Set(roomIds.map(Number));
  if (targetRoomSet.size === 0) return [];

  const params = [startIso, endIso];
  let sql = `
    SELECT r.id, r.reference_code, r.room_id, r.assigned_room_ids, r.start_time, r.end_time,
           r.purpose, r.status, r.organization_name, u.full_name AS student_name
    FROM reservations r
    INNER JOIN users u ON r.user_id = u.id
    WHERE ${approvedOnly ? "r.status = 'Approved'" : "r.status NOT IN ('Rejected', 'Cancelled')"}
      AND $1 < r.end_time
      AND $2 > r.start_time
  `;
  if (excludeReservationId !== null) {
    sql += " AND r.id != $3";
    params.push(excludeReservationId);
  }

  const res = await query(sql, params);
  return res.rows.filter((row) => {
    const assigned = extractAssignedRoomIds(row);
    return assigned.some((rid) => targetRoomSet.has(rid));
  });
}

/**
 * Evaluate every active room against a pending request for Admin (مدير ITI) review:
 * - isAvailable (no conflicting approved/active bookings)
 * - conflicts[] (exact conflicting bookings)
 * - hasTightTurnaround (another booking within 30 minutes before or after)
 * - exceedsCapacity (expectedAttendees > room.capacity)
 * - matchesRequestedType (room.type matches one of requestedSpaceTypes)
 */
export async function evaluateRoomsForRequest(reservationRow) {
  const requestedTypes = safeJsonArray(reservationRow.requested_space_types).map((t) => String(t).toLowerCase());
  const expectedAttendees = Number(reservationRow.expected_attendees || 1);
  const startMs = new Date(reservationRow.start_time).getTime();
  const endMs = new Date(reservationRow.end_time).getTime();

  const windowStartIso = new Date(startMs - TURNAROUND_BUFFER_MS).toISOString();
  const windowEndIso = new Date(endMs + TURNAROUND_BUFFER_MS).toISOString();

  const [roomsRes, nearbyRes] = await Promise.all([
    query(
      `SELECT rm.*, e.name AS entity_name
       FROM rooms rm
       LEFT JOIN entities e ON rm.entity_id = e.id
       WHERE rm.is_active = $1
       ORDER BY rm.floor ASC, rm.id ASC`,
      [true]
    ),
    query(
      `SELECT r.id, r.reference_code, r.room_id, r.assigned_room_ids, r.start_time, r.end_time,
              r.purpose, r.status, r.organization_name, u.full_name AS requester_name
       FROM reservations r
       INNER JOIN users u ON r.user_id = u.id
       WHERE r.id != $1
         AND r.status = 'Approved'
         AND $2 < r.end_time
         AND $3 > r.start_time`,
      [reservationRow.id, windowStartIso, windowEndIso]
    ),
  ]);

  return roomsRes.rows.map((rm) => {
    const roomId = Number(rm.id);
    const related = nearbyRes.rows.filter((b) => extractAssignedRoomIds(b).includes(roomId));

    const conflicts = [];
    const turnaroundBookings = [];

    for (const b of related) {
      const bStart = new Date(b.start_time).getTime();
      const bEnd = new Date(b.end_time).getTime();
      const overlaps = startMs < bEnd && endMs > bStart;
      const summary = {
        id: Number(b.id),
        referenceCode: b.reference_code,
        purpose: b.purpose,
        requesterName: b.requester_name,
        organizationName: b.organization_name,
        startTime: b.start_time,
        endTime: b.end_time,
      };
      if (overlaps) {
        conflicts.push(summary);
      } else {
        turnaroundBookings.push(summary);
      }
    }

    return {
      id: roomId,
      name: rm.name,
      floor: Number(rm.floor),
      type: rm.type,
      capacity: Number(rm.capacity),
      amenities: rm.amenities || "",
      entityId: rm.entity_id ? Number(rm.entity_id) : null,
      entityName: rm.entity_name || "Shared Building",
      bookingMode: rm.booking_mode,
      isAvailable: conflicts.length === 0,
      conflicts,
      hasTightTurnaround: turnaroundBookings.length > 0,
      turnaroundBookings,
      exceedsCapacity: expectedAttendees > Number(rm.capacity),
      matchesRequestedType: requestedTypes.length === 0 || requestedTypes.includes(String(rm.type).toLowerCase()),
    };
  });
}
