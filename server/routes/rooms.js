import express from "express";
import { query, queryOne } from "../db.js";
import { authenticate, authorizeRoles } from "../middleware/auth.js";

const router = express.Router();

function mapRoom(row) {
  return {
    id: Number(row.id),
    name: row.name || `Room ${row.id}`,
    floor: Number(row.floor),
    type: row.type,
    capacity: Number(row.capacity),
    amenities: row.amenities || "",
    entityId: row.entity_id ? Number(row.entity_id) : null,
    entityName: row.entity_name || "Shared Building",
    bookingMode: row.booking_mode || "RequiresApproval",
    isActive: Boolean(row.is_active),
  };
}

/**
 * Any room belonging to the "ITI" entity is assigned to the ITI Instructors account by default.
 */
async function autoAssignIfItiRoom(roomId, entityId) {
  if (!entityId) return;
  const entity = await queryOne("SELECT name FROM entities WHERE id = $1", [entityId]);
  if (String(entity?.name || "").toLowerCase() !== "iti") return;

  const instructors = await query("SELECT id FROM users WHERE role = 'Instructor'");
  for (const inst of instructors.rows) {
    const exists = await queryOne(
      "SELECT 1 AS found FROM instructor_rooms WHERE user_id = $1 AND room_id = $2",
      [inst.id, roomId]
    );
    if (!exists) {
      await query("INSERT INTO instructor_rooms (user_id, room_id) VALUES ($1, $2)", [inst.id, roomId]);
    }
  }
}

/**
 * Strictly enforce room visibility by role:
 * - Admin: sees all rooms.
 * - Instructor: sees ONLY rooms assigned to them by Admin.
 * - EntityRep (verified): sees ONLY rooms belonging to their Entity (e.g., Creativa or NTI).
 * - Requester / Security: 403 Forbidden (public never sees room inventory or availability).
 */
router.get("/Get_All_Rooms", authenticate, async (req, res) => {
  try {
    const role = req.user.role;

    if (role === "Admin") {
      const result = await query(
        `SELECT rm.*, e.name AS entity_name
         FROM rooms rm
         LEFT JOIN entities e ON rm.entity_id = e.id
         ORDER BY rm.floor ASC, rm.id ASC`
      );
      return res.json(result.rows.map(mapRoom));
    }

    if (role === "Instructor") {
      if (req.user.assignedRoomIds.length === 0) {
        return res.json([]);
      }
      const result = await query(
        `SELECT rm.*, e.name AS entity_name
         FROM rooms rm
         INNER JOIN instructor_rooms ir ON ir.room_id = rm.id
         LEFT JOIN entities e ON rm.entity_id = e.id
         WHERE ir.user_id = $1 AND rm.is_active = $2
         ORDER BY rm.floor ASC, rm.id ASC`,
        [req.user.userId, true]
      );
      return res.json(result.rows.map(mapRoom));
    }

    if (role === "EntityRep" && req.user.isEntityVerified && req.user.entityId) {
      const result = await query(
        `SELECT rm.*, e.name AS entity_name
         FROM rooms rm
         LEFT JOIN entities e ON rm.entity_id = e.id
         WHERE rm.entity_id = $1 AND rm.is_active = $2
         ORDER BY rm.floor ASC, rm.id ASC`,
        [req.user.entityId, true]
      );
      return res.json(result.rows.map(mapRoom));
    }

    return res.status(403).json({ error: "Room inventory is restricted. Please submit a booking request instead." });
  } catch (err) {
    console.error("Get all rooms error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.get("/Get_Room_By_Id", authenticate, async (req, res) => {
  try {
    const id = Number(req.query.id);
    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "Id must be greater than 0" });
    }

    const room = await queryOne(
      `SELECT rm.*, e.name AS entity_name
       FROM rooms rm
       LEFT JOIN entities e ON rm.entity_id = e.id
       WHERE rm.id = $1`,
      [id]
    );
    if (!room) return res.status(404).json({ error: "Room does not exist" });

    const role = req.user.role;
    const allowed =
      role === "Admin" ||
      (role === "Instructor" && req.user.assignedRoomIds.includes(id)) ||
      (role === "EntityRep" && req.user.isEntityVerified && Number(room.entity_id) === req.user.entityId);

    if (!allowed) {
      return res.status(403).json({ error: "You are not authorized to view this room." });
    }

    return res.json(mapRoom(room));
  } catch (err) {
    console.error("Get room by id error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.post("/Create_Room", authenticate, authorizeRoles("Admin"), async (req, res) => {
  try {
    const id = Number(req.body.id);
    const name = String(req.body.name || "").trim() || `Room ${id}`;
    const floor = Number(req.body.floor);
    const type = String(req.body.type || "").trim();
    const capacity = Number(req.body.capacity);
    const amenities = String(req.body.amenities || "");
    const entityId = req.body.entityId ? Number(req.body.entityId) : null;
    const bookingMode = req.body.bookingMode === "ListOnly" ? "ListOnly" : "RequiresApproval";
    const isActive = req.body.isActive !== undefined ? Boolean(req.body.isActive) : true;

    if (!Number.isInteger(id) || id <= 0) {
      return res.status(400).json({ error: "Valid numeric Room ID is required." });
    }
    if (!type || !Number.isInteger(capacity) || capacity <= 0) {
      return res.status(400).json({ error: "Room type and valid capacity are required." });
    }

    const existing = await queryOne("SELECT id FROM rooms WHERE id = $1", [id]);
    if (existing) {
      return res.status(400).json({ error: "Room ID already exists." });
    }

    await query(
      `INSERT INTO rooms (id, name, floor, type, capacity, amenities, entity_id, booking_mode, is_active, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [id, name, floor, type, capacity, amenities, entityId, bookingMode, isActive, new Date().toISOString()]
    );

    await autoAssignIfItiRoom(id, entityId);

    const created = await queryOne(
      `SELECT rm.*, e.name AS entity_name FROM rooms rm LEFT JOIN entities e ON rm.entity_id = e.id WHERE rm.id = $1`,
      [id]
    );
    return res.status(201).json(mapRoom(created));
  } catch (err) {
    console.error("Create room error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.put("/Update_Room", authenticate, authorizeRoles("Admin"), async (req, res) => {
  try {
    const queryId = Number(req.query.Id ?? req.query.id);
    const bodyId = Number(req.body.id);
    if (queryId !== bodyId) {
      return res.status(400).json({ error: "ID mismatch" });
    }

    const existing = await queryOne("SELECT id, entity_id FROM rooms WHERE id = $1", [bodyId]);
    if (!existing) return res.status(404).json({ error: "Room does not exist" });

    const name = String(req.body.name || "").trim() || `Room ${bodyId}`;
    const entityId = req.body.entityId ? Number(req.body.entityId) : null;
    const bookingMode = req.body.bookingMode === "ListOnly" ? "ListOnly" : "RequiresApproval";

    await query(
      `UPDATE rooms
       SET name = $1, floor = $2, type = $3, capacity = $4, amenities = $5,
           entity_id = $6, booking_mode = $7, is_active = $8
       WHERE id = $9`,
      [
        name,
        Number(req.body.floor),
        String(req.body.type || "").trim(),
        Number(req.body.capacity),
        String(req.body.amenities || ""),
        entityId,
        bookingMode,
        req.body.isActive !== undefined ? Boolean(req.body.isActive) : true,
        bodyId,
      ]
    );

    if (Number(existing.entity_id || 0) !== Number(entityId || 0)) {
      await autoAssignIfItiRoom(bodyId, entityId);
    }

    const updated = await queryOne(
      `SELECT rm.*, e.name AS entity_name FROM rooms rm LEFT JOIN entities e ON rm.entity_id = e.id WHERE rm.id = $1`,
      [bodyId]
    );
    return res.json(mapRoom(updated));
  } catch (err) {
    console.error("Update room error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.delete("/Delete_Room", authenticate, authorizeRoles("Admin"), async (req, res) => {
  try {
    const id = Number(req.query.id);
    const existing = await queryOne("SELECT id FROM rooms WHERE id = $1", [id]);
    if (!existing) return res.status(404).json({ error: "Room does not exist" });

    await query("DELETE FROM rooms WHERE id = $1", [id]);
    return res.send("Room Deleted");
  } catch (err) {
    console.error("Delete room error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.patch("/ToggleStatus/:id", authenticate, authorizeRoles("Admin"), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await queryOne("SELECT id, is_active FROM rooms WHERE id = $1", [id]);
    if (!existing) return res.status(404).json({ error: "Room does not exist" });

    await query("UPDATE rooms SET is_active = $1 WHERE id = $2", [!Boolean(existing.is_active), id]);
    return res.json({ message: "Status updated" });
  } catch (err) {
    console.error("Toggle room status error:", err);
    return res.status(400).json({ error: err.message });
  }
});

export default router;
