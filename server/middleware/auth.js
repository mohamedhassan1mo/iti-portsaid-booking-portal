import jwt from "jsonwebtoken";
import { query, queryOne } from "../db.js";

const JWT_SECRET = process.env.JWT_SECRET || "dev-local-iti-room-reservation-secret-key";

export function signToken(user) {
  const payload = {
    userId: user.id,
    email: user.email,
    userName: user.user_name,
    role: user.role,
  };
  return jwt.sign(payload, JWT_SECRET, { expiresIn: "8h" });
}

/**
 * Hydrate full user context (role, entity, verification status, assigned rooms) from DB on every request
 * so Admin role/entity/room-assignment changes take effect immediately without forcing re-login.
 */
export async function hydrateUserProfile(userId) {
  const user = await queryOne(
    `SELECT u.id, u.full_name, u.user_name, u.email, u.role, u.phone_number,
            u.entity_id, u.requested_entity_id, u.organization_name, u.position_title,
            u.is_entity_verified, u.email_confirmed,
            u.saved_roster_url, u.saved_roster_name, u.account_type,
            e.name AS entity_name, re.name AS requested_entity_name
     FROM users u
     LEFT JOIN entities e ON u.entity_id = e.id
     LEFT JOIN entities re ON u.requested_entity_id = re.id
     WHERE u.id = $1`,
    [userId]
  );

  if (!user) return null;

  const assignedRoomsRes = await query(
    "SELECT room_id FROM instructor_rooms WHERE user_id = $1 ORDER BY room_id ASC",
    [userId]
  );

  return {
    userId: user.id,
    fullName: user.full_name,
    userName: user.user_name,
    name: user.full_name || user.user_name,
    email: user.email,
    role: user.role,
    phoneNumber: user.phone_number || "",
    entityId: user.entity_id ? Number(user.entity_id) : null,
    entityName: user.entity_name || user.organization_name || "",
    requestedEntityId: user.requested_entity_id ? Number(user.requested_entity_id) : null,
    requestedEntityName: user.requested_entity_name || null,
    organizationName: user.organization_name || "",
    positionTitle: user.position_title || "",
    isEntityVerified: Boolean(user.is_entity_verified),
    isEmailConfirmed: Boolean(user.email_confirmed),
    savedRosterUrl: user.saved_roster_url || null,
    savedRosterName: user.saved_roster_name || null,
    hasSavedRoster: Boolean(user.saved_roster_url),
    accountType: user.account_type || "ExternalEvent",
    isStudentActivity: user.account_type === "StudentActivity",
    assignedRoomIds: assignedRoomsRes.rows.map((r) => Number(r.room_id)),
  };
}

/**
 * Require a valid Bearer JWT and attach fresh req.user from DB.
 */
export async function authenticate(req, res, next) {
  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;

  if (!token) {
    return res.status(401).json({ error: "Authentication required." });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    const profile = await hydrateUserProfile(decoded.userId);
    if (!profile) {
      return res.status(401).json({ error: "Account no longer exists." });
    }
    req.user = profile;
    return next();
  } catch {
    return res.status(401).json({ error: "Invalid or expired token." });
  }
}

/**
 * Restrict access to users whose role matches one of the allowed roles.
 */
export function authorizeRoles(...allowedRoles) {
  const normalizedAllowed = allowedRoles.map((r) => r.toLowerCase());
  return (req, res, next) => {
    const role = req.user?.role?.toLowerCase();
    if (!role || !normalizedAllowed.includes(role)) {
      return res.status(403).json({ error: "You are not authorized to perform this action." });
    }
    return next();
  };
}
