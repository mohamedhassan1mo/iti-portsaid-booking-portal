import crypto from "node:crypto";
import express from "express";
import bcrypt from "bcryptjs";
import { query, queryOne } from "../db.js";
import { authenticate, authorizeRoles, hydrateUserProfile, signToken } from "../middleware/auth.js";
import { isSmtpConfigured, sendEmail } from "../services/emailService.js";
import { createNotification } from "../services/notificationService.js";

const router = express.Router();
const VALID_ROLES = ["Admin", "Security", "Instructor", "EntityRep", "Requester"];
const SINGLETON_ROLES = new Set(["Security", "Instructor"]);

async function ensureSingletonRoleAvailable(role, excludeUserId = null) {
  if (!SINGLETON_ROLES.has(role)) return;
  const existing = excludeUserId
    ? await queryOne("SELECT id, email FROM users WHERE role = $1 AND id != $2 LIMIT 1", [role, excludeUserId])
    : await queryOne("SELECT id, email FROM users WHERE role = $1 LIMIT 1", [role]);
  if (existing) {
    const label = role === "Security" ? "Security Gate" : "ITI Instructors";
    throw new Error(
      `Only one shared ${label} account is allowed (already assigned to ${existing.email}). Edit that account instead.`
    );
  }
}

router.post("/register", async (req, res) => {
  try {
    const email = String(req.body.email || "").trim();
    const password = String(req.body.password || "");
    const fullName = String(req.body.fullName || "").trim();
    const phoneNumber = String(req.body.phoneNumber || "").trim();
    const positionTitle = String(req.body.positionTitle || "").trim();
    const organizationName = String(req.body.organizationName || "").trim();
    const accountType = req.body.accountType === "StudentActivity" ? "StudentActivity" : "ExternalEvent";
    const userName = String(req.body.userName || req.body.username || email.split("@")[0] || "").trim();

    if (!email || !password || !fullName) {
      return res.status(400).json({ error: "Full name, email, and password are required." });
    }
    if (!phoneNumber) {
      return res.status(400).json({ error: "Phone number is required for building coordination." });
    }
    if (!positionTitle) {
      return res.status(400).json({ error: "Role/Position in your organization is required." });
    }
    if (!organizationName) {
      return res.status(400).json({ error: "Organization / Team / Event name is required." });
    }
    if (password.length < 6) {
      return res.status(400).json({ error: "Password must be at least 6 characters." });
    }

    const existing = await queryOne("SELECT id FROM users WHERE LOWER(email) = LOWER($1)", [email]);
    if (existing) {
      return res.status(400).json({ error: "An account with this email already exists." });
    }

    const smtpActive = isSmtpConfigured();
    const confirmToken = smtpActive ? crypto.randomBytes(24).toString("hex") : null;
    const userId = crypto.randomUUID();
    const passwordHash = await bcrypt.hash(password, 10);

    // Public registration is strictly for external requesters; internal accounts (ITI / Creativa / NTI / Security)
    // are issued directly by ITI Administration.
    await query(
      `INSERT INTO users (
         id, full_name, user_name, email, password_hash, role, phone_number,
         entity_id, requested_entity_id, organization_name, position_title,
         is_entity_verified, email_confirmed, email_confirm_token, account_type, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, NULL, NULL, $8, $9, $10, $11, $12, $13, $14)`,
      [
        userId,
        fullName,
        userName,
        email,
        passwordHash,
        "Requester",
        phoneNumber,
        organizationName,
        positionTitle,
        false,
        !smtpActive,
        confirmToken,
        accountType,
        new Date().toISOString(),
      ]
    );

    if (smtpActive) {
      const appUrl = process.env.APP_URL || `${req.protocol}://${req.get("host")}`;
      const confirmLink = `${appUrl}/api/Auth/confirm-email?userId=${encodeURIComponent(userId)}&token=${encodeURIComponent(confirmToken)}`;
      await sendEmail({
        to: email,
        subject: "Confirm Your ITI Portsaid Booking Portal Account",
        html: `<h1>Welcome ${fullName}!</h1><p>Please confirm your account by <a href="${confirmLink}">clicking here</a>.</p>`,
      });
      return res.json({
        requiresConfirmation: true,
        message: "Registration successful! Please check your email to confirm your account.",
      });
    }

    return res.json({
      requiresConfirmation: false,
      message: "Account created successfully! You can now sign in and submit booking or event requests.",
    });
  } catch (err) {
    console.error("Register error:", err);
    return res.status(400).json({ error: err.message || "Registration failed." });
  }
});

router.post("/login", async (req, res) => {
  try {
    const email = String(req.body.email || "").trim();
    const password = String(req.body.password || "");

    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required." });
    }

    const user = await queryOne("SELECT * FROM users WHERE LOWER(email) = LOWER($1)", [email]);
    if (!user || !(await bcrypt.compare(password, user.password_hash))) {
      return res.status(400).json({ error: "Invalid Email or Password" });
    }

    if (!Boolean(user.email_confirmed)) {
      return res.status(400).json({ error: "Email not confirmed yet!" });
    }

    const token = signToken(user);
    const profile = await hydrateUserProfile(user.id);
    const expiration = new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString();

    return res.json({
      ...profile,
      token,
      expiration,
    });
  } catch (err) {
    console.error("Login error:", err);
    return res.status(400).json({ error: err.message || "Login failed." });
  }
});

router.get("/confirm-email", async (req, res) => {
  try {
    const { userId, token } = req.query;
    if (!userId || !token) return res.status(400).send("Invalid parameters");

    const user = await queryOne("SELECT id, email_confirm_token FROM users WHERE id = $1", [String(userId)]);
    if (!user || user.email_confirm_token !== String(token)) {
      return res.status(400).send("Error confirming email.");
    }

    await query("UPDATE users SET email_confirmed = $1, email_confirm_token = NULL WHERE id = $2", [true, user.id]);
    const appUrl = process.env.APP_URL || "";
    return res.redirect(`${appUrl}/login?confirmed=true`);
  } catch (err) {
    console.error("Confirm email error:", err);
    return res.status(400).send("Error confirming email.");
  }
});

router.get("/me", authenticate, (req, res) => {
  return res.json(req.user);
});

router.put("/roster", authenticate, async (req, res) => {
  try {
    if (req.user.role === "Security") {
      return res.status(403).json({ error: "Gate Security accounts cannot store a team roster." });
    }

    if (req.body?.clear === true) {
      await query("UPDATE users SET saved_roster_url = NULL, saved_roster_name = NULL WHERE id = $1", [req.user.userId]);
      return res.json({
        savedRosterUrl: null,
        savedRosterName: null,
        hasSavedRoster: false,
        message: "Saved team roster removed.",
      });
    }

    const savedRosterUrl = String(req.body?.savedRosterUrl || "").trim();
    const savedRosterName = String(req.body?.savedRosterName || "team-roster").trim() || "team-roster";
    if (!savedRosterUrl) {
      return res.status(400).json({ error: "savedRosterUrl is required." });
    }

    await query("UPDATE users SET saved_roster_url = $1, saved_roster_name = $2 WHERE id = $3", [
      savedRosterUrl,
      savedRosterName,
      req.user.userId,
    ]);

    return res.json({
      savedRosterUrl,
      savedRosterName,
      hasSavedRoster: true,
      message: "Standing team roster saved successfully.",
    });
  } catch (err) {
    console.error("Update roster error:", err);
    return res.status(400).json({ error: err.message || "Failed to update team roster." });
  }
});

router.put("/account-type", authenticate, async (req, res) => {
  try {
    if (req.user.role !== "Requester") {
      return res.status(403).json({ error: "Only external accounts can switch between Student Activity and Event Organizer." });
    }

    const accountType = req.body?.accountType === "StudentActivity" ? "StudentActivity" : "ExternalEvent";
    const organizationName = req.body?.organizationName !== undefined
      ? String(req.body.organizationName).trim()
      : req.user.organizationName;

    if (!organizationName) {
      return res.status(400).json({ error: "Organization / Student Activity name is required." });
    }

    await query("UPDATE users SET account_type = $1, organization_name = $2 WHERE id = $3", [
      accountType,
      organizationName,
      req.user.userId,
    ]);

    return res.json({
      accountType,
      isStudentActivity: accountType === "StudentActivity",
      organizationName,
      message:
        accountType === "StudentActivity"
          ? `Account set to Student Activity (${organizationName}). Drive files will organize under Student Activities/${organizationName}/.`
          : "Account set to External Event Organizer. Drive files will organize under External Events/.",
    });
  } catch (err) {
    console.error("Update account type error:", err);
    return res.status(400).json({ error: err.message || "Failed to update account category." });
  }
});

router.post("/change-password", authenticate, async (req, res) => {
  try {
    const newPassword = String(req.body.newPassword || "");
    if (newPassword.length < 6) {
      return res.status(400).json({ error: "New password must be at least 6 characters." });
    }

    // Internal non-Admin accounts (Security, ITI Instructors, Creativa/NTI) cannot self-change passwords
    if (["Security", "Instructor", "EntityRep"].includes(req.user.role)) {
      return res.status(403).json({
        error: "Password changes for internal accounts are managed exclusively by the ITI Manager.",
      });
    }

    // Admin can update their own password without entering the old password
    if (req.user.role === "Admin") {
      const newHash = await bcrypt.hash(newPassword, 10);
      await query("UPDATE users SET password_hash = $1 WHERE id = $2", [newHash, req.user.userId]);
      return res.json({ message: "Admin password updated successfully." });
    }

    // External Requester verifies current password first
    const currentPassword = String(req.body.currentPassword || "");
    if (!currentPassword) {
      return res.status(400).json({ error: "Current password is required." });
    }

    const user = await queryOne("SELECT id, password_hash FROM users WHERE id = $1", [req.user.userId]);
    if (!user || !(await bcrypt.compare(currentPassword, user.password_hash))) {
      return res.status(400).json({ error: "Current password is incorrect." });
    }

    const newHash = await bcrypt.hash(newPassword, 10);
    await query("UPDATE users SET password_hash = $1 WHERE id = $2", [newHash, user.id]);
    return res.json({ message: "Password updated successfully." });
  } catch (err) {
    console.error("Change password error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.post("/logout", (_req, res) => {
  return res.json({ message: "Logged out successfully" });
});

router.get("/users", authenticate, authorizeRoles("Admin"), async (_req, res) => {
  try {
    const [usersRes, assignRes] = await Promise.all([
      query(
        `SELECT u.id, u.full_name, u.user_name, u.email, u.role, u.phone_number,
                u.entity_id, u.requested_entity_id, u.organization_name, u.position_title,
                u.is_entity_verified, u.email_confirmed, u.account_type, u.accent_color, u.created_at,
                e.name AS entity_name, re.name AS requested_entity_name
         FROM users u
         LEFT JOIN entities e ON u.entity_id = e.id
         LEFT JOIN entities re ON u.requested_entity_id = re.id
         ORDER BY u.created_at DESC`
      ),
      query("SELECT user_id, room_id FROM instructor_rooms ORDER BY room_id ASC"),
    ]);

    const roomMap = new Map();
    for (const row of assignRes.rows) {
      if (!roomMap.has(row.user_id)) roomMap.set(row.user_id, []);
      roomMap.get(row.user_id).push(Number(row.room_id));
    }

    const users = usersRes.rows.map((u) => ({
      id: u.id,
      name: u.full_name || u.user_name || "",
      email: u.email,
      role: u.role,
      phoneNumber: u.phone_number || "",
      entityId: u.entity_id ? Number(u.entity_id) : null,
      entityName: u.entity_name || "",
      requestedEntityId: u.requested_entity_id ? Number(u.requested_entity_id) : null,
      requestedEntityName: u.requested_entity_name || null,
      organizationName: u.organization_name || "",
      positionTitle: u.position_title || "",
      isEntityVerified: Boolean(u.is_entity_verified),
      isEmailConfirmed: Boolean(u.email_confirmed),
      accountType: u.account_type || "ExternalEvent",
      isStudentActivity: u.account_type === "StudentActivity",
      accentColor: u.accent_color || null,
      assignedRoomIds: roomMap.get(u.id) || [],
      createdAt: u.created_at,
    }));

    return res.json(users);
  } catch (err) {
    console.error("Get users error:", err);
    return res.status(400).json({ error: err.message });
  }
});

/**
 * Admin can directly create a user account (e.g., ITI Instructor, Creativa/NTI Rep, Security, Admin).
 */
router.post("/users", authenticate, authorizeRoles("Admin"), async (req, res) => {
  try {
    const fullName = String(req.body.fullName || "").trim();
    const email = String(req.body.email || "").trim();
    const password = String(req.body.password || "");
    const phoneNumber = String(req.body.phoneNumber || "").trim();
    const positionTitle = String(req.body.positionTitle || "").trim();
    const entityId = req.body.entityId ? Number(req.body.entityId) : null;
    const assignedRoomIds = Array.isArray(req.body.assignedRoomIds)
      ? req.body.assignedRoomIds.map(Number).filter((n) => Number.isInteger(n) && n > 0)
      : [];

    const role = VALID_ROLES.find((r) => r.toLowerCase() === String(req.body.role || "Requester").toLowerCase());
    if (!role) return res.status(400).json({ error: "Invalid role." });
    if (role === "Admin") {
      return res.status(403).json({
        error: "Only one ITI Manager (Admin) account is allowed and cannot be created or granted to another user.",
      });
    }
    await ensureSingletonRoleAvailable(role);
    if (!fullName || !email || password.length < 6) {
      return res.status(400).json({ error: "Full name, email, and password (min 6 chars) are required." });
    }

    const exists = await queryOne("SELECT id FROM users WHERE LOWER(email) = LOWER($1)", [email]);
    if (exists) return res.status(400).json({ error: "Email already exists." });

    let orgName = String(req.body.organizationName || "").trim();
    if (entityId && !orgName) {
      const entity = await queryOne("SELECT name FROM entities WHERE id = $1", [entityId]);
      orgName = entity?.name || "";
    }

    const userId = crypto.randomUUID();
    const passwordHash = await bcrypt.hash(password, 10);
    await query(
      `INSERT INTO users (
         id, full_name, user_name, email, password_hash, role, phone_number,
         entity_id, requested_entity_id, organization_name, position_title,
         is_entity_verified, email_confirmed, created_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULL, $9, $10, $11, $12, $13)`,
      [
        userId,
        fullName,
        email.split("@")[0],
        email,
        passwordHash,
        role,
        phoneNumber,
        entityId,
        orgName,
        positionTitle,
        Boolean(entityId),
        true,
        new Date().toISOString(),
      ]
    );

    if (role === "Instructor") {
      let roomIdsToAssign = assignedRoomIds;
      if (roomIdsToAssign.length === 0) {
        const itiRooms = await query(
          `SELECT rm.id FROM rooms rm
           INNER JOIN entities e ON rm.entity_id = e.id
           WHERE LOWER(e.name) = 'iti'`
        );
        roomIdsToAssign = itiRooms.rows.map((r) => Number(r.id));
      }
      for (const rid of roomIdsToAssign) {
        await query("INSERT INTO instructor_rooms (user_id, room_id) VALUES ($1, $2)", [userId, rid]);
      }
    }

    return res.status(201).json({ id: userId, message: "User created successfully." });
  } catch (err) {
    console.error("Admin create user error:", err);
    return res.status(400).json({ error: err.message });
  }
});

/**
 * Admin updates user role, verified entity, and (for Instructors) assigned rooms.
 */
router.put("/users/:userId/role", authenticate, authorizeRoles("Admin"), async (req, res) => {
  try {
    const { userId } = req.params;
    const user = await queryOne("SELECT * FROM users WHERE id = $1", [userId]);
    if (!user) return res.status(404).json({ error: "User not found" });

    const requestedRole = req.body.role
      ? VALID_ROLES.find((r) => r.toLowerCase() === String(req.body.role).toLowerCase())
      : user.role;

    if (!requestedRole) {
      return res.status(400).json({ error: `Role ${req.body.role} does not exist` });
    }
    if (user.role === "Admin" && requestedRole !== "Admin") {
      return res.status(403).json({
        error: "The sole ITI Manager (Admin) account role cannot be changed.",
      });
    }
    if (user.role !== "Admin" && requestedRole === "Admin") {
      return res.status(403).json({
        error: "Admin role is restricted to the single ITI Manager account and cannot be granted to other users.",
      });
    }
    await ensureSingletonRoleAvailable(requestedRole, userId);

    const entityId =
      req.body.entityId !== undefined
        ? (req.body.entityId ? Number(req.body.entityId) : null)
        : (user.entity_id ? Number(user.entity_id) : null);

    const isEntityVerified =
      req.body.isEntityVerified !== undefined
        ? Boolean(req.body.isEntityVerified)
        : Boolean(entityId && ["Admin", "Security", "Instructor", "EntityRep"].includes(requestedRole));

    await query(
      `UPDATE users
       SET role = $1, entity_id = $2, is_entity_verified = $3,
           requested_entity_id = CASE WHEN $3 = $4 THEN NULL ELSE requested_entity_id END
       WHERE id = $5`,
      [requestedRole, entityId, isEntityVerified, true, userId]
    );

    if (Array.isArray(req.body.assignedRoomIds)) {
      await query("DELETE FROM instructor_rooms WHERE user_id = $1", [userId]);
      const uniqueIds = [...new Set(req.body.assignedRoomIds.map(Number).filter((n) => Number.isInteger(n) && n > 0))];
      for (const rid of uniqueIds) {
        await query("INSERT INTO instructor_rooms (user_id, room_id) VALUES ($1, $2)", [userId, rid]);
      }
    }

    await createNotification(
      userId,
      "Account Permissions Updated",
      `Your account role is now ${requestedRole}.`
    );

    return res.json({ message: `User updated to ${requestedRole} successfully.` });
  } catch (err) {
    console.error("Update user role error:", err);
    return res.status(400).json({ error: err.message });
  }
});

/**
 * Admin approves a user's pending entity affiliation claim from registration.
 */
router.post("/users/:userId/verify-entity", authenticate, authorizeRoles("Admin"), async (req, res) => {
  try {
    const { userId } = req.params;
    const approve = req.body.approve !== false;
    const user = await queryOne("SELECT * FROM users WHERE id = $1", [userId]);
    if (!user) return res.status(404).json({ error: "User not found." });

    if (!approve) {
      await query("UPDATE users SET requested_entity_id = NULL, is_entity_verified = $1 WHERE id = $2", [false, userId]);
      await createNotification(
        userId,
        "Entity Verification Declined",
        "Your entity affiliation request was not approved. You can still submit regular event/room requests for manager review."
      );
      return res.json({ message: "Entity verification request declined." });
    }

    const targetEntityId = req.body.entityId ? Number(req.body.entityId) : Number(user.requested_entity_id || user.entity_id);
    if (!targetEntityId) {
      return res.status(400).json({ error: "No entity selected to verify." });
    }

    const entity = await queryOne("SELECT id, name FROM entities WHERE id = $1", [targetEntityId]);
    if (!entity) return res.status(404).json({ error: "Entity not found." });

    const assignedRole =
      req.body.role && VALID_ROLES.includes(req.body.role)
        ? req.body.role
        : "EntityRep";
    if (assignedRole === "Admin") {
      return res.status(403).json({ error: "Admin role cannot be assigned." });
    }

    await ensureSingletonRoleAvailable(assignedRole, userId);

    await query(
      `UPDATE users
       SET role = $1, entity_id = $2, requested_entity_id = NULL, is_entity_verified = $3, organization_name = $4
       WHERE id = $5`,
      [assignedRole, entity.id, true, entity.name, userId]
    );

    if (assignedRole === "Instructor" && Array.isArray(req.body.assignedRoomIds)) {
      await query("DELETE FROM instructor_rooms WHERE user_id = $1", [userId]);
      for (const rid of req.body.assignedRoomIds.map(Number)) {
        await query("INSERT INTO instructor_rooms (user_id, room_id) VALUES ($1, $2)", [userId, rid]);
      }
    }

    await createNotification(
      userId,
      "Entity Verified",
      `Your affiliation with ${entity.name} has been verified as ${assignedRole}!`
    );

    return res.json({ message: `Verified as ${assignedRole} for ${entity.name}.` });
  } catch (err) {
    console.error("Verify entity error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.put("/users/:userId/password", authenticate, authorizeRoles("Admin"), async (req, res) => {
  try {
    const { userId } = req.params;
    const newPassword = String(req.body.newPassword || "");
    if (newPassword.length < 6) {
      return res.status(400).json({ error: "New password must be at least 6 characters." });
    }

    const user = await queryOne("SELECT id, full_name, email FROM users WHERE id = $1", [userId]);
    if (!user) return res.status(404).json({ error: "User not found." });

    const newHash = await bcrypt.hash(newPassword, 10);
    await query("UPDATE users SET password_hash = $1 WHERE id = $2", [newHash, userId]);
    return res.json({ message: `Password updated for ${user.full_name || user.email}.` });
  } catch (err) {
    console.error("Admin reset user password error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.put("/users/:userId/color", authenticate, authorizeRoles("Admin"), async (req, res) => {
  try {
    const { userId } = req.params;
    const user = await queryOne("SELECT id FROM users WHERE id = $1", [userId]);
    if (!user) return res.status(404).json({ error: "User not found." });

    const raw = req.body?.accentColor === null || req.body?.accentColor === undefined
      ? ""
      : String(req.body.accentColor).trim();

    if (!raw) {
      await query("UPDATE users SET accent_color = NULL WHERE id = $1", [userId]);
      return res.json({ id: userId, accentColor: null, message: "Account color reset to default." });
    }

    if (!/^#[0-9a-fA-F]{6}$/.test(raw)) {
      return res.status(400).json({ error: "accentColor must be a 6-digit hex color (e.g. #eab308)." });
    }

    const normalized = raw.toLowerCase();
    await query("UPDATE users SET accent_color = $1 WHERE id = $2", [normalized, userId]);
    return res.json({ id: userId, accentColor: normalized, message: "Account color updated." });
  } catch (err) {
    console.error("Update user color error:", err);
    return res.status(400).json({ error: err.message });
  }
});

router.delete("/users/:userId", authenticate, authorizeRoles("Admin"), async (req, res) => {
  try {
    const { userId } = req.params;
    if (userId === req.user.userId) {
      return res.status(400).json({ error: "You cannot delete your own Admin account." });
    }
    const existing = await queryOne("SELECT id, role FROM users WHERE id = $1", [userId]);
    if (!existing) return res.status(404).json({ error: "User not found." });
    if (existing.role === "Admin") {
      return res.status(403).json({ error: "The sole ITI Manager (Admin) account cannot be deleted." });
    }

    await query("DELETE FROM users WHERE id = $1", [userId]);
    return res.json({ message: "User deleted successfully." });
  } catch (err) {
    console.error("Delete user error:", err);
    return res.status(400).json({ error: err.message });
  }
});

export default router;
