import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import bcrypt from "bcryptjs";
import { Pool } from "pg";
import { attachDatabasePool } from "@vercel/functions";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const connectionString = process.env.DATABASE_URL || process.env.POSTGRES_URL || "";
export const isPostgres = Boolean(connectionString);

let pgPool = null;
let sqliteDb = null;
let initPromise = null;

/**
 * Convert Postgres $1, $2 placeholders to SQLite ? placeholders with ordered params.
 */
function toSqliteQuery(sql, params = []) {
  const orderedParams = [];
  const convertedSql = sql.replace(/\$(\d+)/g, (_, indexText) => {
    const value = params[Number(indexText) - 1];
    if (typeof value === "boolean") {
      orderedParams.push(value ? 1 : 0);
    } else if (value === undefined) {
      orderedParams.push(null);
    } else {
      orderedParams.push(value);
    }
    return "?";
  });
  return { convertedSql, orderedParams };
}

async function getSqliteDb() {
  if (sqliteDb) return sqliteDb;
  const { DatabaseSync } = await import("node:sqlite");
  const dbPath = process.env.SQLITE_DB_PATH || path.join(__dirname, "local.db");
  sqliteDb = new DatabaseSync(dbPath);
  sqliteDb.exec("PRAGMA foreign_keys = ON;");
  return sqliteDb;
}

function getPgPool() {
  if (pgPool) return pgPool;
  pgPool = new Pool({
    connectionString,
    ssl: connectionString.includes("localhost") ? false : { rejectUnauthorized: false },
  });
  attachDatabasePool(pgPool);
  return pgPool;
}

/**
 * Execute a parameterized SQL statement against Postgres (Vercel) or SQLite (local dev/tests).
 */
export async function query(sql, params = []) {
  if (isPostgres) {
    const pool = getPgPool();
    const result = await pool.query(sql, params);
    return { rows: result.rows, rowCount: result.rowCount ?? result.rows.length };
  }

  const db = await getSqliteDb();
  const { convertedSql, orderedParams } = toSqliteQuery(sql, params);
  const stmt = db.prepare(convertedSql);

  if (/\b(SELECT|RETURNING)\b/i.test(convertedSql)) {
    const rows = stmt.all(...orderedParams);
    return { rows, rowCount: rows.length };
  }

  const info = stmt.run(...orderedParams);
  return { rows: [], rowCount: Number(info.changes ?? 0), lastInsertRowid: info.lastInsertRowid };
}

export async function queryOne(sql, params = []) {
  const result = await query(sql, params);
  return result.rows[0] ?? null;
}

async function createSchema() {
  const serialPk = isPostgres ? "SERIAL PRIMARY KEY" : "INTEGER PRIMARY KEY AUTOINCREMENT";
  const boolCol = (def) => (isPostgres ? `BOOLEAN NOT NULL DEFAULT ${def ? "TRUE" : "FALSE"}` : `INTEGER NOT NULL DEFAULT ${def ? 1 : 0}`);

  const statements = [
    `CREATE TABLE IF NOT EXISTS entities (
      id ${serialPk},
      name TEXT NOT NULL UNIQUE,
      description TEXT NOT NULL DEFAULT '',
      default_booking_mode TEXT NOT NULL DEFAULT 'RequiresApproval',
      is_internal ${boolCol(true)},
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS room_types (
      id ${serialPk},
      name TEXT NOT NULL UNIQUE,
      is_event_space ${boolCol(false)},
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      user_name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'Requester',
      phone_number TEXT NOT NULL DEFAULT '',
      entity_id INTEGER REFERENCES entities(id) ON DELETE SET NULL,
      requested_entity_id INTEGER REFERENCES entities(id) ON DELETE SET NULL,
      organization_name TEXT NOT NULL DEFAULT '',
      position_title TEXT NOT NULL DEFAULT '',
      is_entity_verified ${boolCol(false)},
      email_confirmed ${boolCol(true)},
      email_confirm_token TEXT,
      saved_roster_url TEXT,
      saved_roster_name TEXT,
      account_type TEXT NOT NULL DEFAULT 'ExternalEvent',
      accent_color TEXT,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS rooms (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      floor INTEGER NOT NULL,
      type TEXT NOT NULL,
      capacity INTEGER NOT NULL,
      amenities TEXT NOT NULL DEFAULT '',
      entity_id INTEGER REFERENCES entities(id) ON DELETE SET NULL,
      booking_mode TEXT NOT NULL DEFAULT 'RequiresApproval',
      is_active ${boolCol(true)},
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS instructor_rooms (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      PRIMARY KEY (user_id, room_id)
    )`,
    `CREATE TABLE IF NOT EXISTS reservations (
      id ${serialPk},
      reference_code TEXT NOT NULL UNIQUE,
      booking_kind TEXT NOT NULL DEFAULT 'Regular',
      room_id INTEGER REFERENCES rooms(id) ON DELETE SET NULL,
      assigned_room_ids TEXT NOT NULL DEFAULT '[]',
      requested_space_types TEXT NOT NULL DEFAULT '[]',
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      entity_id INTEGER REFERENCES entities(id) ON DELETE SET NULL,
      organization_name TEXT NOT NULL DEFAULT '',
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      expected_attendees INTEGER NOT NULL DEFAULT 1,
      purpose TEXT NOT NULL,
      justification TEXT,
      status TEXT NOT NULL DEFAULT 'Pending',
      rejection_reason TEXT,
      admin_notes TEXT,
      action_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      actioned_at TEXT,
      attendee_list_url TEXT,
      attendee_list_name TEXT,
      checked_in_at TEXT,
      checked_in_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      recurrence_group_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT
    )`,
    `CREATE TABLE IF NOT EXISTS notifications (
      id ${serialPk},
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      is_read ${boolCol(false)},
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS uploaded_files (
      id TEXT PRIMARY KEY,
      file_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      data_base64 TEXT NOT NULL,
      uploaded_by_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL
    )`,
    `CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT,
      updated_at TEXT NOT NULL
    )`,
    `CREATE INDEX IF NOT EXISTS idx_reservations_status_time ON reservations(status, start_time, end_time)`,
    `CREATE INDEX IF NOT EXISTS idx_reservations_user ON reservations(user_id)`,
    `CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, is_read)`,
    `CREATE INDEX IF NOT EXISTS idx_users_role ON users(role)`,
  ];

  for (const ddl of statements) {
    await query(ddl);
  }

  // Idempotent column migrations for existing databases
  if (isPostgres) {
    await query("ALTER TABLE users ADD COLUMN IF NOT EXISTS saved_roster_url TEXT");
    await query("ALTER TABLE users ADD COLUMN IF NOT EXISTS saved_roster_name TEXT");
    await query("ALTER TABLE users ADD COLUMN IF NOT EXISTS account_type TEXT NOT NULL DEFAULT 'ExternalEvent'");
    await query("ALTER TABLE users ADD COLUMN IF NOT EXISTS accent_color TEXT");
  } else {
    for (const colSql of [
      "ALTER TABLE users ADD COLUMN saved_roster_url TEXT",
      "ALTER TABLE users ADD COLUMN saved_roster_name TEXT",
      "ALTER TABLE users ADD COLUMN account_type TEXT NOT NULL DEFAULT 'ExternalEvent'",
      "ALTER TABLE users ADD COLUMN accent_color TEXT",
    ]) {
      try {
        await query(colSql);
      } catch {
        // Column already exists
      }
    }
  }
}

async function seedEntitiesAndTypes() {
  const now = new Date().toISOString();

  const defaultEntities = [
    { name: "Shared Building", description: "Shared event and common spaces (Theater, Cafeteria, Ground Workspace)", mode: "RequiresApproval" },
    { name: "ITI", description: "Information Technology Institute — Portsaid Branch", mode: "RequiresApproval" },
    { name: "Creativa", description: "Creativa Innovation Hub — Portsaid", mode: "ListOnly" },
    { name: "NTI", description: "National Telecommunication Institute", mode: "ListOnly" },
  ];

  for (const entity of defaultEntities) {
    const exists = await queryOne("SELECT id FROM entities WHERE LOWER(name) = LOWER($1)", [entity.name]);
    if (!exists) {
      await query(
        `INSERT INTO entities (name, description, default_booking_mode, is_internal, created_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [entity.name, entity.description, entity.mode, true, now]
      );
    }
  }

  const defaultTypes = [
    { name: "Lab", isEventSpace: false },
    { name: "Room", isEventSpace: false },
    { name: "Theater", isEventSpace: true },
    { name: "Cafeteria", isEventSpace: true },
    { name: "Workspace", isEventSpace: true },
  ];

  for (const rt of defaultTypes) {
    const exists = await queryOne("SELECT id FROM room_types WHERE LOWER(name) = LOWER($1)", [rt.name]);
    if (!exists) {
      await query(
        `INSERT INTO room_types (name, is_event_space, created_at) VALUES ($1, $2, $3)`,
        [rt.name, rt.isEventSpace, now]
      );
    }
  }
}

async function seedRooms() {
  const countRow = await queryOne("SELECT COUNT(*) AS cnt FROM rooms");
  if (Number(countRow?.cnt || 0) > 0) return;

  const entitiesRes = await query("SELECT id, name FROM entities");
  const entityMap = new Map(entitiesRes.rows.map((e) => [e.name.toLowerCase(), Number(e.id)]));
  const now = new Date().toISOString();

  const defaultRooms = [
    { id: 1, name: "Main Theater", floor: 0, type: "Theater", capacity: 150, amenities: "Stage, Sound System, Projector, AC", entity: "shared building", mode: "RequiresApproval" },
    { id: 2, name: "Ground Cafeteria", floor: 0, type: "Cafeteria", capacity: 80, amenities: "Seating Area, Catering Counter, AC", entity: "shared building", mode: "RequiresApproval" },
    { id: 3, name: "Ground Workspace", floor: 0, type: "Workspace", capacity: 40, amenities: "High-Speed WiFi, Power Outlets, Whiteboard, AC", entity: "shared building", mode: "RequiresApproval" },
    { id: 101, name: "ITI Lab 101", floor: 1, type: "Lab", capacity: 30, amenities: "30 PCs, Projector, Whiteboard, AC", entity: "iti", mode: "RequiresApproval" },
    { id: 102, name: "ITI Room 102", floor: 1, type: "Room", capacity: 35, amenities: "Projector, Whiteboard, AC", entity: "iti", mode: "RequiresApproval" },
    { id: 103, name: "Creativa Room 103", floor: 1, type: "Room", capacity: 25, amenities: "Smart Screen, Whiteboard, WiFi, AC", entity: "creativa", mode: "ListOnly" },
    { id: 201, name: "NTI Training Lab 201", floor: 2, type: "Lab", capacity: 30, amenities: "30 PCs, Network Rack, Projector, AC", entity: "nti", mode: "ListOnly" },
    { id: 202, name: "NTI Room 202", floor: 2, type: "Room", capacity: 35, amenities: "Projector, Whiteboard, AC", entity: "nti", mode: "ListOnly" },
    { id: 203, name: "Creativa Co-Lab 203", floor: 2, type: "Lab", capacity: 25, amenities: "25 PCs, Smart Screen, AC", entity: "creativa", mode: "ListOnly" },
  ];

  for (const room of defaultRooms) {
    await query(
      `INSERT INTO rooms (id, name, floor, type, capacity, amenities, entity_id, booking_mode, is_active, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [
        room.id,
        room.name,
        room.floor,
        room.type,
        room.capacity,
        room.amenities,
        entityMap.get(room.entity) ?? null,
        room.mode,
        true,
        now,
      ]
    );
  }
}

async function seedDefaultUser({
  email,
  password,
  userName,
  fullName,
  role,
  phoneNumber,
  entityName,
  positionTitle,
  isEntityVerified,
}) {
  const existing = await queryOne("SELECT id FROM users WHERE LOWER(email) = LOWER($1)", [email]);
  if (existing) return existing.id;

  let entityId = null;
  if (entityName) {
    const entity = await queryOne("SELECT id FROM entities WHERE LOWER(name) = LOWER($1)", [entityName]);
    entityId = entity ? Number(entity.id) : null;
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
      userName,
      email,
      passwordHash,
      role,
      phoneNumber || "",
      entityId,
      entityName || "",
      positionTitle || "",
      Boolean(isEntityVerified),
      true,
      new Date().toISOString(),
    ]
  );
  return userId;
}

async function seedUsersAndAssignments() {
  await seedDefaultUser({
    email: process.env.ADMIN_EMAIL || "admin@system.com",
    password: process.env.ADMIN_PASSWORD || "Password@123",
    userName: "Admin",
    fullName: "ITI Portsaid Manager",
    role: "Admin",
    phoneNumber: "01000000001",
    entityName: "ITI",
    positionTitle: "Branch Manager",
    isEntityVerified: true,
  });

  await seedDefaultUser({
    email: process.env.SECURITY_EMAIL || "security@system.com",
    password: process.env.SECURITY_PASSWORD || "Security@123",
    userName: "Security",
    fullName: "أمن البوابة — ITI Portsaid",
    role: "Security",
    phoneNumber: "01000000002",
    entityName: "Shared Building",
    positionTitle: "مسؤول أمن البوابة",
    isEntityVerified: true,
  });

  const instructorId = await seedDefaultUser({
    email: "instructor@system.com",
    password: "Instructor@123",
    userName: "ITIInstructors",
    fullName: "ITI Instructors (Shared Account)",
    role: "Instructor",
    phoneNumber: "01000000003",
    entityName: "ITI",
    positionTitle: "ITI Teaching Staff",
    isEntityVerified: true,
  });

  // Assign all rooms belonging to the ITI entity to ITI Instructors by default
  const existingAssignments = await query("SELECT room_id FROM instructor_rooms WHERE user_id = $1", [instructorId]);
  if (existingAssignments.rows.length === 0) {
    const itiRooms = await query(
      `SELECT rm.id FROM rooms rm
       INNER JOIN entities e ON rm.entity_id = e.id
       WHERE LOWER(e.name) = 'iti'`
    );
    for (const row of itiRooms.rows) {
      await query("INSERT INTO instructor_rooms (user_id, room_id) VALUES ($1, $2)", [instructorId, Number(row.id)]);
    }
  }

  await seedDefaultUser({
    email: "creativa@system.com",
    password: "Creativa@123",
    userName: "CreativaRep",
    fullName: "Creativa Coordinator",
    role: "EntityRep",
    phoneNumber: "01000000004",
    entityName: "Creativa",
    positionTitle: "Operations Coordinator",
    isEntityVerified: true,
  });

  await seedDefaultUser({
    email: "nti@system.com",
    password: "Nti@123",
    userName: "NTIRep",
    fullName: "NTI Coordinator",
    role: "EntityRep",
    phoneNumber: "01000000005",
    entityName: "NTI",
    positionTitle: "Training Coordinator",
    isEntityVerified: true,
  });
}

async function seedDemoData() {
  if (process.env.SEED_DEMO_DATA === "false") return;
  const existingRes = await queryOne("SELECT COUNT(*) AS cnt FROM reservations");
  if (Number(existingRes?.cnt || 0) > 0) return;

  const nowIso = new Date().toISOString();
  const admin = await queryOne("SELECT id FROM users WHERE role = 'Admin' LIMIT 1");
  const instructor = await queryOne("SELECT id, entity_id FROM users WHERE role = 'Instructor' LIMIT 1");
  const creativa = await queryOne("SELECT id, entity_id FROM users WHERE LOWER(email) = 'creativa@system.com'");
  const nti = await queryOne("SELECT id, entity_id FROM users WHERE LOWER(email) = 'nti@system.com'");

  const saraId = await seedDefaultUser({
    email: "sara.events@portsaid.org",
    password: "Password@123",
    userName: "SaraEvents",
    fullName: "Sara Mahmoud",
    role: "Requester",
    phoneNumber: "01098765432",
    entityName: null,
    positionTitle: "Event Coordinator",
    isEntityVerified: false,
  });
  await query("UPDATE users SET organization_name = $1 WHERE id = $2", ["Portsaid Tech Community", saraId]);

  const omarId = await seedDefaultUser({
    email: "omar.robotics@psu.edu.eg",
    password: "Password@123",
    userName: "OmarRobotics",
    fullName: "Omar Khaled",
    role: "Requester",
    phoneNumber: "01234567890",
    entityName: null,
    positionTitle: "Robotics Club Lead",
    isEntityVerified: false,
  });
  await query("UPDATE users SET organization_name = $1 WHERE id = $2", ["PSU Robotics Club", omarId]);

  const createDemoCsv = async (fileName, csvBody, uploaderId) => {
    const fileId = crypto.randomUUID();
    const buf = Buffer.from(csvBody, "utf8");
    await query(
      `INSERT INTO uploaded_files (id, file_name, mime_type, size_bytes, data_base64, uploaded_by_id, created_at)
       VALUES ($1, $2, 'text/csv', $3, $4, $5, $6)`,
      [fileId, fileName, buf.length, buf.toString("base64"), uploaderId, nowIso]
    );
    return { url: `/api/Files/${fileId}`, name: fileName };
  };

  const makeSlot = (daysOffset, startH, endH) => {
    const s = new Date();
    s.setDate(s.getDate() + daysOffset);
    s.setHours(startH, 0, 0, 0);
    const e = new Date(s);
    e.setHours(endH, 0, 0, 0);
    return { start: s.toISOString(), end: e.toISOString() };
  };

  const year = new Date().getFullYear();

  const summitCsv = await createDemoCsv(
    "ai-summit-attendees.csv",
    "Full Name,Phone,Organization\nSara Mahmoud,01098765432,Portsaid Tech Community\nAhmed Ali,01011223344,Portsaid University\nMona Samir,01222334455,IEEE Portsaid\n",
    saraId
  );
  const orientationCsv = await createDemoCsv(
    "iti-orientation-list.csv",
    "Full Name,Track,Phone\nYoussef Tarek,Full-Stack MERN,01055667788\nNourhan Essam,UI/UX Design,01144556677\n",
    instructor?.id || admin?.id
  );
  const creativaCsv = await createDemoCsv(
    "creativa-batch4-list.csv",
    "Full Name,Program,Phone\nHana Wael,UI/UX Bootcamp,01066778899\nZiad Hany,UI/UX Bootcamp,01277889900\n",
    creativa?.id || admin?.id
  );
  const ntiCsv = await createDemoCsv(
    "nti-security-track.csv",
    "Full Name,Track,Phone\nMostafa Nabil,Network Security,01188990011\nSalma Amr,Network Security,01099001122\n",
    nti?.id || admin?.id
  );

  // 1. PENDING Multi-Space Event Request (Tomorrow 10:00-15:00, 120 attendees)
  const tomorrowEvent = makeSlot(1, 10, 15);
  await query(
    `INSERT INTO reservations (
       reference_code, booking_kind, room_id, assigned_room_ids, requested_space_types,
       user_id, entity_id, organization_name, start_time, end_time, expected_attendees,
       purpose, justification, status, attendee_list_url, attendee_list_name, created_at
     ) VALUES ($1, 'Event', NULL, '[]', $2, $3, NULL, 'Portsaid Tech Community', $4, $5, 120, $6, $7, 'Pending', $8, $9, $10)`,
    [
      `ITI-${year}-0001-EV`,
      JSON.stringify(["Theater", "Cafeteria"]),
      saraId,
      tomorrowEvent.start,
      tomorrowEvent.end,
      "Portsaid AI & Startups Summit 2026",
      "Hosting 120 students and guest speakers from Portsaid tech communities. Need Main Theater for talks and Cafeteria for networking break.",
      summitCsv.url,
      summitCsv.name,
      nowIso,
    ]
  );

  // 2. PENDING Ground Workspace Request (Today 14:00-17:00, 35 attendees)
  const todayWorkshop = makeSlot(0, 14, 17);
  await query(
    `INSERT INTO reservations (
       reference_code, booking_kind, room_id, assigned_room_ids, requested_space_types,
       user_id, entity_id, organization_name, start_time, end_time, expected_attendees,
       purpose, justification, status, created_at
     ) VALUES ($1, 'Event', NULL, '[]', $2, $3, NULL, 'PSU Robotics Club', $4, $5, 35, $6, $7, 'Pending', $8)`,
    [
      `ITI-${year}-0002-WS`,
      JSON.stringify(["Workspace"]),
      omarId,
      todayWorkshop.start,
      todayWorkshop.end,
      "Robotics Hardware Prototyping Session",
      "Hands-on student robotics team preparation before the national competition.",
      nowIso,
    ]
  );

  // 3. APPROVED Today: Main Theater (#1)
  const todayTheater = makeSlot(0, 10, 13);
  await query(
    `INSERT INTO reservations (
       reference_code, booking_kind, room_id, assigned_room_ids, requested_space_types,
       user_id, entity_id, organization_name, start_time, end_time, expected_attendees,
       purpose, status, action_by_id, actioned_at, attendee_list_url, attendee_list_name, created_at
     ) VALUES ($1, 'Event', 1, '[1]', '["Theater"]', $2, $3, 'ITI', $4, $5, 95, $6, 'Approved', $7, $8, $9, $10, $8)`,
    [
      `ITI-${year}-0003-IT`,
      instructor?.id || admin?.id,
      instructor?.entity_id || null,
      todayTheater.start,
      todayTheater.end,
      "ITI Portsaid Intake Orientation Day",
      admin?.id || null,
      nowIso,
      orientationCsv.url,
      orientationCsv.name,
    ]
  );

  // 4. APPROVED Today: Creativa ListOnly Workshop (#103)
  const todayCreativa = makeSlot(0, 11, 15);
  await query(
    `INSERT INTO reservations (
       reference_code, booking_kind, room_id, assigned_room_ids, requested_space_types,
       user_id, entity_id, organization_name, start_time, end_time, expected_attendees,
       purpose, status, action_by_id, actioned_at, attendee_list_url, attendee_list_name, created_at
     ) VALUES ($1, 'EntityList', 103, '[103]', '[]', $2, $3, 'Creativa', $4, $5, 22, $6, 'Approved', $2, $7, $8, $9, $7)`,
    [
      `ITI-${year}-0004-CR`,
      creativa?.id || admin?.id,
      creativa?.entity_id || null,
      todayCreativa.start,
      todayCreativa.end,
      "Creativa UI/UX Bootcamp — Batch 4",
      nowIso,
      creativaCsv.url,
      creativaCsv.name,
    ]
  );

  // 5. APPROVED Tomorrow: NTI Training Lab (#201)
  const tomorrowNti = makeSlot(1, 9, 14);
  await query(
    `INSERT INTO reservations (
       reference_code, booking_kind, room_id, assigned_room_ids, requested_space_types,
       user_id, entity_id, organization_name, start_time, end_time, expected_attendees,
       purpose, status, action_by_id, actioned_at, attendee_list_url, attendee_list_name, created_at
     ) VALUES ($1, 'EntityList', 201, '[201]', '[]', $2, $3, 'NTI', $4, $5, 28, $6, 'Approved', $2, $7, $8, $9, $7)`,
    [
      `ITI-${year}-0005-NT`,
      nti?.id || admin?.id,
      nti?.entity_id || null,
      tomorrowNti.start,
      tomorrowNti.end,
      "NTI Network Security Track",
      nowIso,
      ntiCsv.url,
      ntiCsv.name,
    ]
  );
}

/**
 * Lazily initialize database schema once per runtime instance, and run initial seeding
 * strictly one time only (marked by app_settings.initial_seed_completed = 'true') so
 * production deletions, edits, and data are never overwritten on cold starts or deploys.
 */
export function ensureDbReady() {
  if (!initPromise) {
    initPromise = (async () => {
      await createSchema();

      const seedFlag = await queryOne("SELECT value FROM app_settings WHERE key = 'initial_seed_completed'");
      if (seedFlag?.value !== "true") {
        // Protect existing production DBs that already have an Admin account even before this flag existed
        const existingAdmin = await queryOne("SELECT id FROM users WHERE role = 'Admin' LIMIT 1");
        if (!existingAdmin) {
          await seedEntitiesAndTypes();
          await seedRooms();
          await seedUsersAndAssignments();
          await seedDemoData();
        }

        const nowIso = new Date().toISOString();
        if (seedFlag) {
          await query("UPDATE app_settings SET value = $1, updated_at = $2 WHERE key = $3", [
            "true",
            nowIso,
            "initial_seed_completed",
          ]);
        } else {
          await query("INSERT INTO app_settings (key, value, updated_at) VALUES ($1, $2, $3)", [
            "initial_seed_completed",
            "true",
            nowIso,
          ]);
        }
      }
    })().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

export function simulateColdStartForTests() {
  initPromise = null;
}

export function resetDbForTests() {
  initPromise = null;
  if (sqliteDb) {
    sqliteDb.close();
    sqliteDb = null;
  }
}
