import express from "express";
import { query, queryOne } from "../db.js";
import { authenticate, authorizeRoles } from "../middleware/auth.js";

const router = express.Router();

function mapEntity(row) {
  return {
    id: Number(row.id),
    name: row.name,
    description: row.description || "",
    defaultBookingMode: row.default_booking_mode,
    isInternal: Boolean(row.is_internal),
    createdAt: row.created_at,
  };
}

function mapRoomType(row) {
  return {
    id: Number(row.id),
    name: row.name,
    isEventSpace: Boolean(row.is_event_space),
    createdAt: row.created_at,
  };
}

/**
 * Public metadata for registration and request forms (never exposes room inventory or availability).
 */
router.get("/public", async (_req, res) => {
  try {
    const [entitiesRes, typesRes] = await Promise.all([
      query("SELECT * FROM entities ORDER BY id ASC"),
      query("SELECT * FROM room_types ORDER BY is_event_space DESC, name ASC"),
    ]);
    return res.json({
      entities: entitiesRes.rows.map(mapEntity),
      roomTypes: typesRes.rows.map(mapRoomType),
    });
  } catch (err) {
    console.error("Meta public error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.post("/entities", authenticate, authorizeRoles("Admin"), async (req, res) => {
  try {
    const name = String(req.body.name || "").trim();
    const description = String(req.body.description || "").trim();
    const defaultBookingMode =
      req.body.defaultBookingMode === "ListOnly" ? "ListOnly" : "RequiresApproval";

    if (!name) {
      return res.status(400).json({ error: "Entity name is required." });
    }

    const exists = await queryOne("SELECT id FROM entities WHERE LOWER(name) = LOWER($1)", [name]);
    if (exists) {
      return res.status(400).json({ error: "Entity already exists." });
    }

    const inserted = await query(
      `INSERT INTO entities (name, description, default_booking_mode, is_internal, created_at)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [name, description, defaultBookingMode, true, new Date().toISOString()]
    );
    return res.status(201).json(mapEntity(inserted.rows[0]));
  } catch (err) {
    console.error("Create entity error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.put("/entities/:id", authenticate, authorizeRoles("Admin"), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const name = String(req.body.name || "").trim();
    const description = String(req.body.description || "").trim();
    const defaultBookingMode =
      req.body.defaultBookingMode === "ListOnly" ? "ListOnly" : "RequiresApproval";

    if (!name) {
      return res.status(400).json({ error: "Entity name is required." });
    }

    const updated = await query(
      `UPDATE entities SET name = $1, description = $2, default_booking_mode = $3
       WHERE id = $4 RETURNING *`,
      [name, description, defaultBookingMode, id]
    );
    if (updated.rows.length === 0) {
      return res.status(404).json({ error: "Entity not found." });
    }
    return res.json(mapEntity(updated.rows[0]));
  } catch (err) {
    console.error("Update entity error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.delete("/entities/:id", authenticate, authorizeRoles("Admin"), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await queryOne("SELECT id FROM entities WHERE id = $1", [id]);
    if (!existing) {
      return res.status(404).json({ error: "Entity not found." });
    }
    await query("DELETE FROM entities WHERE id = $1", [id]);
    return res.json({ message: "Entity deleted." });
  } catch (err) {
    console.error("Delete entity error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.post("/room-types", authenticate, authorizeRoles("Admin"), async (req, res) => {
  try {
    const name = String(req.body.name || "").trim();
    const isEventSpace = Boolean(req.body.isEventSpace);
    if (!name) {
      return res.status(400).json({ error: "Room type name is required." });
    }

    const exists = await queryOne("SELECT id FROM room_types WHERE LOWER(name) = LOWER($1)", [name]);
    if (exists) {
      return res.status(400).json({ error: "Room type already exists." });
    }

    const inserted = await query(
      `INSERT INTO room_types (name, is_event_space, created_at)
       VALUES ($1, $2, $3) RETURNING *`,
      [name, isEventSpace, new Date().toISOString()]
    );
    return res.status(201).json(mapRoomType(inserted.rows[0]));
  } catch (err) {
    console.error("Create room type error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.delete("/room-types/:id", authenticate, authorizeRoles("Admin"), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const existing = await queryOne("SELECT id FROM room_types WHERE id = $1", [id]);
    if (!existing) {
      return res.status(404).json({ error: "Room type not found." });
    }
    await query("DELETE FROM room_types WHERE id = $1", [id]);
    return res.json({ message: "Room type deleted." });
  } catch (err) {
    console.error("Delete room type error:", err);
    return res.status(400).json({ error: err.message });
  }
});

export default router;
