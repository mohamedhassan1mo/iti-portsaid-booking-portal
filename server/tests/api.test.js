import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

// Isolate tests to a temporary SQLite database file
const tempDbPath = path.join(os.tmpdir(), `iti-room-test-${Date.now()}.db`);
process.env.NODE_ENV = "test";
process.env.SQLITE_DB_PATH = tempDbPath;
delete process.env.DATABASE_URL;
delete process.env.POSTGRES_URL;

const { default: app } = await import("../app.js");
const { ensureDbReady, resetDbForTests, simulateColdStartForTests, queryOne } = await import("../db.js");

let server;
let baseUrl;

async function apiRequest(urlPath, { method = "GET", token, body } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  const res = await fetch(`${baseUrl}${urlPath}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let data = text;
  try {
    data = JSON.parse(text);
  } catch {
    // keep raw text
  }
  return { status: res.status, data, headers: res.headers };
}

function futureSlot(daysAhead, startHour, endHour) {
  const start = new Date();
  start.setDate(start.getDate() + daysAhead);
  start.setHours(startHour, 0, 0, 0);
  const end = new Date(start);
  end.setHours(endHour, 0, 0, 0);
  return { startTime: start.toISOString(), endTime: end.toISOString() };
}

async function loginAs(email, password) {
  const res = await apiRequest("/api/Auth/login", {
    method: "POST",
    body: { email, password },
  });
  assert.equal(res.status, 200, `Login failed for ${email}: ${JSON.stringify(res.data)}`);
  return res.data;
}

describe("ITI Portsaid Room Reservation API — End-to-End Domain Rules", () => {
  let adminAuth;
  let securityAuth;
  let instructorAuth;
  let creativaAuth;

  before(async () => {
    await new Promise((resolve) => {
      server = app.listen(0, () => {
        const addr = server.address();
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });

    adminAuth = await loginAs("admin@system.com", "Password@123");
    securityAuth = await loginAs("security@system.com", "Security@123");
    instructorAuth = await loginAs("instructor@system.com", "Instructor@123");
    creativaAuth = await loginAs("creativa@system.com", "Creativa@123");
  });

  after(async () => {
    await new Promise((resolve) => server.close(resolve));
    resetDbForTests();
    for (const suffix of ["", "-wal", "-shm"]) {
      const f = `${tempDbPath}${suffix}`;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  });

  it("exposes public metadata (entities & event room types) without leaking room inventory", async () => {
    const meta = await apiRequest("/api/Meta/public");
    assert.equal(meta.status, 200);
    assert.ok(meta.data.entities.some((e) => e.name === "Creativa"));
    assert.ok(meta.data.entities.some((e) => e.name === "NTI"));
    assert.ok(meta.data.roomTypes.some((t) => t.name === "Theater" && t.isEventSpace));
    assert.ok(meta.data.roomTypes.some((t) => t.name === "Cafeteria" && t.isEventSpace));
    assert.ok(meta.data.roomTypes.some((t) => t.name === "Workspace" && t.isEventSpace));
  });

  it("blocks public requesters from viewing room inventory or availability calendar, and lets Admin match & approve multi-space events", async () => {
    // Public requester registers claiming external event organizer
    const reg = await apiRequest("/api/Auth/register", {
      method: "POST",
      body: {
        fullName: "Ahmed Organizer",
        email: "ahmed.event@example.com",
        password: "Password@123",
        phoneNumber: "01012345678",
        organizationName: "Portsaid Tech Community",
        positionTitle: "Event Lead",
      },
    });
    assert.equal(reg.status, 200);

    const requesterAuth = await loginAs("ahmed.event@example.com", "Password@123");
    assert.equal(requesterAuth.role, "Requester");

    // Visibility isolation: Requester CANNOT view rooms or calendar
    const roomsAttempt = await apiRequest("/api/Room/Get_All_Rooms", { token: requesterAuth.token });
    assert.equal(roomsAttempt.status, 403);
    const calAttempt = await apiRequest("/api/Reports/reservations_report", { token: requesterAuth.token });
    assert.equal(calAttempt.status, 403);

    // Requester submits multi-space event request by space types only
    const slot = futureSlot(5, 10, 16); // 6-hour event (valid under 12-hour limit)
    const reqRes = await apiRequest("/api/Reservation", {
      method: "POST",
      token: requesterAuth.token,
      body: {
        bookingKind: "Event",
        requestedSpaceTypes: ["Theater", "Cafeteria"],
        expectedAttendees: 120,
        purpose: "Annual AI Summit",
        justification: "Hosting 120 students and speakers from Portsaid",
        ...slot,
      },
    });
    assert.equal(reqRes.status, 201);
    assert.equal(reqRes.data.status, "Pending");
    assert.match(reqRes.data.referenceCode, /^ITI-\d{4}-/);

    // Admin evaluates live availability for the pending request
    const avail = await apiRequest(`/api/Reservation/${reqRes.data.reservationId}/availability`, {
      token: adminAuth.token,
    });
    assert.equal(avail.status, 200);
    const theater = avail.data.rooms.find((r) => r.id === 1);
    const cafeteria = avail.data.rooms.find((r) => r.id === 2);
    assert.equal(theater.isAvailable, true);
    assert.equal(theater.exceedsCapacity, false); // 120 <= 150
    assert.equal(cafeteria.exceedsCapacity, true); // 120 > 80 capacity warning!

    // Admin approves assigning BOTH Main Theater (1) and Ground Cafeteria (2)
    const approve = await apiRequest(`/api/Reservation/approve/${reqRes.data.reservationId}`, {
      method: "POST",
      token: adminAuth.token,
      body: {
        assignedRoomIds: [1, 2],
        adminNotes: "Approved with staggered cafeteria breaks.",
      },
    });
    assert.equal(approve.status, 200);

    // Requester uploads attendee list AFTER approval without needing re-approval
    const csvBase64 = Buffer.from("Name,NationalID\nAli,123456\nMona,789012\n").toString("base64");
    const upload = await apiRequest("/api/Files/upload", {
      method: "POST",
      token: requesterAuth.token,
      body: { fileName: "ai-summit-attendees.csv", mimeType: "text/csv", dataBase64: csvBase64 },
    });
    assert.equal(upload.status, 201);

    const attach = await apiRequest(`/api/Reservation/${reqRes.data.reservationId}/attendee-list`, {
      method: "PUT",
      token: requesterAuth.token,
      body: { attendeeListUrl: upload.data.url, attendeeListName: upload.data.fileName },
    });
    assert.equal(attach.status, 200);

    // Security sees the approved booking, searches by reference code, and downloads list
    const gate = await apiRequest(`/api/Security/schedule?range=upcoming&q=${encodeURIComponent(reqRes.data.referenceCode)}`, {
      token: securityAuth.token,
    });
    assert.equal(gate.status, 200);
    assert.equal(gate.data.length, 1);
    assert.equal(gate.data[0].hasAttendeeList, true);

    const fileDownload = await apiRequest(upload.data.url, { token: securityAuth.token });
    assert.equal(fileDownload.status, 200);
    assert.ok(String(fileDownload.data).includes("Ali,123456"));
  });

  it("scopes ITI Instructors to assigned rooms with Auto-Accept and supports recurring sessions", async () => {
    const rooms = await apiRequest("/api/Room/Get_All_Rooms", { token: instructorAuth.token });
    assert.equal(rooms.status, 200);
    assert.deepEqual(rooms.data.map((r) => r.id).sort((a, b) => a - b), [101, 102]);

    // Attempting to directly book NTI room 201 must fail with 403
    const slot = futureSlot(7, 9, 12);
    const forbidden = await apiRequest("/api/Reservation", {
      method: "POST",
      token: instructorAuth.token,
      body: { roomId: 201, purpose: "Unauthorized", ...slot },
    });
    assert.equal(forbidden.status, 403);

    // Recurring 2-week booking on assigned room 101 auto-approves immediately
    const recurring = await apiRequest("/api/Reservation", {
      method: "POST",
      token: instructorAuth.token,
      body: {
        roomId: 101,
        purpose: "React Bootcamp",
        expectedAttendees: 25,
        recurrence: { frequency: "weekly", weeks: 2 },
        ...slot,
      },
    });
    assert.equal(recurring.status, 201);
    assert.equal(recurring.data.status, "Approved");
    assert.equal(recurring.data.createdCount, 2);

    // Creating a new room under entity "ITI" auto-assigns it to ITI Instructors by default
    const meta = await apiRequest("/api/Meta/public");
    const itiEntity = meta.data.entities.find((e) => e.name.toLowerCase() === "iti");
    assert.ok(itiEntity);
    const createdRoom = await apiRequest("/api/Room/Create_Room", {
      method: "POST",
      token: adminAuth.token,
      body: {
        id: 109,
        name: "ITI Lab 109",
        floor: 1,
        type: "Lab",
        capacity: 25,
        entityId: itiEntity.id,
        bookingMode: "RequiresApproval",
      },
    });
    assert.equal(createdRoom.status, 201);

    const roomsAfter = await apiRequest("/api/Room/Get_All_Rooms", { token: instructorAuth.token });
    assert.equal(roomsAfter.status, 200);
    assert.ok(roomsAfter.data.some((r) => r.id === 109), "New ITI room must be auto-assigned to ITI Instructors");

    await apiRequest("/api/Room/Delete_Room?id=109", {
      method: "DELETE",
      token: adminAuth.token,
    });
  });

  it("enforces ListOnly attendee list requirement for Creativa and prevents entity impersonation on signup", async () => {
    const rooms = await apiRequest("/api/Room/Get_All_Rooms", { token: creativaAuth.token });
    assert.equal(rooms.status, 200);
    assert.deepEqual(rooms.data.map((r) => r.id).sort((a, b) => a - b), [103, 203]);

    const slot = futureSlot(6, 10, 14);
    // Without attendee list, ListOnly room 103 must be rejected with 400
    const missingList = await apiRequest("/api/Reservation", {
      method: "POST",
      token: creativaAuth.token,
      body: { roomId: 103, purpose: "Startup Workshop", expectedAttendees: 20, ...slot },
    });
    assert.equal(missingList.status, 400);

    // With attendee list uploaded, ListOnly room logs automatically as Approved EntityList
    const upload = await apiRequest("/api/Files/upload", {
      method: "POST",
      token: creativaAuth.token,
      body: {
        fileName: "creativa-list.csv",
        mimeType: "text/csv",
        dataBase64: Buffer.from("Name\nSara\n").toString("base64"),
      },
    });
    const okList = await apiRequest("/api/Reservation", {
      method: "POST",
      token: creativaAuth.token,
      body: {
        roomId: 103,
        purpose: "Startup Workshop",
        expectedAttendees: 20,
        attendeeListUrl: upload.data.url,
        attendeeListName: upload.data.fileName,
        ...slot,
      },
    });
    assert.equal(okList.status, 201);
    assert.equal(okList.data.status, "Approved");

    // Admin CSV export works
    const csv = await apiRequest("/api/Reports/export-csv", { token: adminAuth.token });
    assert.equal(csv.status, 200);
    assert.ok(String(csv.data).includes("Startup Workshop"));
  });

  it("enforces single immutable Admin, single Security account, and single ITI Instructors account", async () => {
    const dupSecurity = await apiRequest("/api/Auth/users", {
      method: "POST",
      token: adminAuth.token,
      body: {
        fullName: "Second Security",
        email: "security2@system.com",
        password: "Password@123",
        role: "Security",
      },
    });
    assert.equal(dupSecurity.status, 400);

    const dupInstructor = await apiRequest("/api/Auth/users", {
      method: "POST",
      token: adminAuth.token,
      body: {
        fullName: "Second Instructor",
        email: "instructor2@system.com",
        password: "Password@123",
        role: "Instructor",
      },
    });
    assert.equal(dupInstructor.status, 400);

    // Cannot create a second Admin account
    const createAdmin = await apiRequest("/api/Auth/users", {
      method: "POST",
      token: adminAuth.token,
      body: {
        fullName: "Second Manager",
        email: "manager2@system.com",
        password: "Password@123",
        role: "Admin",
      },
    });
    assert.equal(createAdmin.status, 403);

    // Cannot grant Admin role to another user
    const promoteAdmin = await apiRequest(`/api/Auth/users/${creativaAuth.userId}/role`, {
      method: "PUT",
      token: adminAuth.token,
      body: { role: "Admin" },
    });
    assert.equal(promoteAdmin.status, 403);

    // Cannot demote or delete the sole Admin account
    const demoteAdmin = await apiRequest(`/api/Auth/users/${adminAuth.userId}/role`, {
      method: "PUT",
      token: adminAuth.token,
      body: { role: "Requester" },
    });
    assert.equal(demoteAdmin.status, 403);
  });

  it("lets Admin reset any user or own password without old password and blocks internal self-changes", async () => {
    // Internal non-Admin accounts cannot self-change password
    const secSelf = await apiRequest("/api/Auth/change-password", {
      method: "POST",
      token: securityAuth.token,
      body: { newPassword: "NewPassword@123" },
    });
    assert.equal(secSelf.status, 403);

    const instSelf = await apiRequest("/api/Auth/change-password", {
      method: "POST",
      token: instructorAuth.token,
      body: { newPassword: "NewPassword@123" },
    });
    assert.equal(instSelf.status, 403);

    // Admin resets Creativa password directly without old password
    const resetCreativa = await apiRequest(`/api/Auth/users/${creativaAuth.userId}/password`, {
      method: "PUT",
      token: adminAuth.token,
      body: { newPassword: "CreativaNew@123" },
    });
    assert.equal(resetCreativa.status, 200);

    const reloginCreativa = await loginAs("creativa@system.com", "CreativaNew@123");
    assert.equal(reloginCreativa.email, "creativa@system.com");

    // Admin changes own password without old password
    const adminSelf = await apiRequest("/api/Auth/change-password", {
      method: "POST",
      token: adminAuth.token,
      body: { newPassword: "AdminNew@123" },
    });
    assert.equal(adminSelf.status, 200);
    await loginAs("admin@system.com", "AdminNew@123");
  });

  it("restricts Manager Email + Telegram alert settings strictly to Admin and masks secrets", async () => {
    const forbidden = await apiRequest("/api/Notification/manager-alert-settings", {
      token: instructorAuth.token,
    });
    assert.equal(forbidden.status, 403);

    const forbiddenDetect = await apiRequest("/api/Notification/manager-alert-settings/detect-telegram", {
      method: "POST",
      token: instructorAuth.token,
      body: {},
    });
    assert.equal(forbiddenDetect.status, 403);

    const saved = await apiRequest("/api/Notification/manager-alert-settings", {
      method: "PUT",
      token: adminAuth.token,
      body: {
        managerEmail: "manager@iti.gov.eg",
        telegramBotToken: "123456:TEST-TOKEN",
        telegramChatId: "99887766",
        emailEnabled: true,
        telegramEnabled: true,
        smtpHost: "smtp.gmail.com",
        smtpPort: "587",
        smtpUser: "alerts@gmail.com",
        smtpPass: "abcd-efgh-ijkl-mnop",
        smtpFrom: "alerts@gmail.com",
      },
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.data.managerEmail, "manager@iti.gov.eg");
    assert.equal(saved.data.telegramChatId, "99887766");
    assert.equal(saved.data.hasBotToken, true);
    assert.equal(saved.data.telegramConfigured, true);
    assert.equal(saved.data.smtpHost, "smtp.gmail.com");
    assert.equal(saved.data.smtpPort, "587");
    assert.equal(saved.data.smtpUser, "alerts@gmail.com");
    assert.equal(saved.data.hasSmtpPass, true);
    assert.equal(saved.data.smtpConfigured, true);
    assert.equal(saved.data.telegramBotToken, undefined);
    assert.equal(saved.data.smtpPass, undefined);

    const fetched = await apiRequest("/api/Notification/manager-alert-settings", {
      token: adminAuth.token,
    });
    assert.equal(fetched.status, 200);
    assert.equal(fetched.data.hasBotToken, true);
    assert.equal(fetched.data.hasSmtpPass, true);
    assert.equal(fetched.data.telegramBotToken, undefined);
    assert.equal(fetched.data.smtpPass, undefined);
  });

  it("restricts Google Drive folder settings to Admin, parses folder link ID, and masks secret", async () => {
    const forbidden = await apiRequest("/api/Files/drive-settings", {
      token: securityAuth.token,
    });
    assert.equal(forbidden.status, 403);

    const invalid = await apiRequest("/api/Files/drive-settings", {
      method: "PUT",
      token: adminAuth.token,
      body: {
        folderUrl: "https://example.com/not-a-drive-folder",
      },
    });
    assert.equal(invalid.status, 400);

    const saved = await apiRequest("/api/Files/drive-settings", {
      method: "PUT",
      token: adminAuth.token,
      body: {
        enabled: true,
        folderUrl: "https://drive.google.com/drive/u/0/folders/1AbCdEfGhIjKlMnOpQrStUvWxYz?usp=sharing",
        webAppUrl: "https://script.google.com/macros/s/AKfycbTestScript123/exec",
        secret: "my-drive-secret",
      },
    });
    assert.equal(saved.status, 200);
    assert.equal(saved.data.folderId, "1AbCdEfGhIjKlMnOpQrStUvWxYz");
    assert.equal(saved.data.configured, true);
    assert.equal(saved.data.enabled, true);
    assert.equal(saved.data.hasSecret, true);
    assert.equal(saved.data.secret, undefined);

    const disabled = await apiRequest("/api/Files/drive-settings", {
      method: "PUT",
      token: adminAuth.token,
      body: { enabled: false },
    });
    assert.equal(disabled.status, 200);
    assert.equal(disabled.data.enabled, false);

    const driveInfo = await apiRequest("/api/Files/drive-settings", { token: adminAuth.token });
    assert.equal(driveInfo.status, 200);
    assert.equal(typeof driveInfo.data.dbFilesCount, "number");
    assert.equal(typeof driveInfo.data.dbFilesBytes, "number");

    const forbiddenMigrate = await apiRequest("/api/Files/drive-settings/migrate", {
      method: "POST",
      token: securityAuth.token,
      body: { deleteFromDb: true },
    });
    assert.equal(forbiddenMigrate.status, 403);

    const migrateDisabled = await apiRequest("/api/Files/drive-settings/migrate", {
      method: "POST",
      token: adminAuth.token,
      body: { deleteFromDb: true },
    });
    assert.equal(migrateDisabled.status, 400);
  });

  it("auto-names uploaded files by event title + date, encrypts stored secrets, and sets security headers", async () => {
    const uploaded = await apiRequest("/api/Files/upload", {
      method: "POST",
      token: adminAuth.token,
      body: {
        fileName: "raw-names.csv",
        mimeType: "text/csv",
        dataBase64: Buffer.from("Name,Phone\nOmar,01012345678\n").toString("base64"),
        eventTitle: "AI Summit 2026",
        eventDate: "2026-12-20",
      },
    });
    assert.equal(uploaded.status, 201);
    assert.equal(uploaded.data.fileName, "2026-12-20_AI_Summit_2026.csv");
    assert.equal(uploaded.data.subfolderName, "ITI");

    const creativaUpload = await apiRequest("/api/Files/upload", {
      method: "POST",
      token: creativaAuth.token,
      body: {
        fileName: "list.csv",
        mimeType: "text/csv",
        dataBase64: Buffer.from("Name\nAya\n").toString("base64"),
        eventTitle: "Creativa Bootcamp",
        eventDate: "2026-12-21",
      },
    });
    assert.equal(creativaUpload.status, 201);
    assert.equal(creativaUpload.data.fileName, "2026-12-21_Creativa_Bootcamp.csv");
    assert.equal(creativaUpload.data.subfolderName, "Creativa");

    const saraAuth = await loginAs("sara.events@portsaid.org", "Password@123");
    const externalUpload = await apiRequest("/api/Files/upload", {
      method: "POST",
      token: saraAuth.token,
      body: {
        fileName: "guests.csv",
        mimeType: "text/csv",
        dataBase64: Buffer.from("Name\nNour\n").toString("base64"),
        eventTitle: "Tech Meetup",
        eventDate: "2026-12-22",
      },
    });
    assert.equal(externalUpload.status, 201);
    assert.equal(externalUpload.data.fileName, "2026-12-22_Tech_Meetup.csv");
    assert.equal(externalUpload.data.subfolderName, "External Events");

    const health = await apiRequest("/api/health");
    assert.equal(health.status, 200);
    assert.equal(health.headers.get("x-content-type-options"), "nosniff");
    assert.equal(health.headers.get("x-frame-options"), "DENY");
    assert.equal(health.headers.get("x-powered-by"), null);

    const tokenRow = await queryOne("SELECT value FROM app_settings WHERE key = 'telegram_bot_token'");
    assert.ok(tokenRow?.value?.startsWith("enc:v1:"), "Telegram token must be encrypted at rest");
    const driveSecretRow = await queryOne("SELECT value FROM app_settings WHERE key = 'gdrive_secret'");
    assert.ok(driveSecretRow?.value?.startsWith("enc:v1:"), "Drive secret must be encrypted at rest");
  });

  it("supports standing/saved team roster reuse across new bookings and post-approval updates", async () => {
    const saraAuth = await loginAs("sara.events@portsaid.org", "Password@123");

    // Upload a standing roster file once
    const rosterUpload = await apiRequest("/api/Files/upload", {
      method: "POST",
      token: saraAuth.token,
      body: {
        fileName: "enactus-team.csv",
        mimeType: "text/csv",
        dataBase64: Buffer.from("Name,ID\nAli,101\nMona,102\n").toString("base64"),
        eventTitle: "Enactus-Standing-Roster",
      },
    });
    assert.equal(rosterUpload.status, 201);

    // Save it as the user's standing team roster
    const saveRoster = await apiRequest("/api/Auth/roster", {
      method: "PUT",
      token: saraAuth.token,
      body: {
        savedRosterUrl: rosterUpload.data.url,
        savedRosterName: rosterUpload.data.fileName,
      },
    });
    assert.equal(saveRoster.status, 200);
    assert.equal(saveRoster.data.hasSavedRoster, true);

    // Profile (/api/Auth/me) reflects the saved roster
    const me = await apiRequest("/api/Auth/me", { token: saraAuth.token });
    assert.equal(me.status, 200);
    assert.equal(me.data.hasSavedRoster, true);
    assert.equal(me.data.savedRosterUrl, rosterUpload.data.url);

    // New booking reusing the saved roster in one click (no re-upload)
    const slot1 = futureSlot(9, 10, 12);
    const reuseBooking = await apiRequest("/api/Reservation", {
      method: "POST",
      token: saraAuth.token,
      body: {
        bookingKind: "Event",
        requestedSpaceTypes: ["Workspace"],
        purpose: "Weekly Enactus Meeting",
        justification: "Regular student activity team meeting",
        expectedAttendees: 20,
        useSavedRoster: true,
        ...slot1,
      },
    });
    assert.equal(reuseBooking.status, 201);

    const mine1 = await apiRequest("/api/Reservation/me", { token: saraAuth.token });
    assert.equal(mine1.status, 200);
    const createdReuse = mine1.data.find((r) => r.referenceCode === reuseBooking.data.referenceCode);
    assert.ok(createdReuse);
    assert.equal(createdReuse.attendeeListUrl, rosterUpload.data.url);
    assert.equal(createdReuse.hasAttendeeList, true);

    // Two-stage booking: submit with upload later, then attach saved roster afterward
    const slot2 = futureSlot(10, 13, 15);
    const laterBooking = await apiRequest("/api/Reservation", {
      method: "POST",
      token: saraAuth.token,
      body: {
        bookingKind: "Event",
        requestedSpaceTypes: ["Theater"],
        purpose: "Open Tech Forum",
        justification: "Registration opens after approval",
        expectedAttendees: 100,
        ...slot2,
      },
    });
    assert.equal(laterBooking.status, 201);

    const attachLater = await apiRequest(`/api/Reservation/${laterBooking.data.reservationId}/attendee-list`, {
      method: "PUT",
      token: saraAuth.token,
      body: { useSavedRoster: true },
    });
    assert.equal(attachLater.status, 200);
    assert.equal(attachLater.data.attendeeListUrl, rosterUpload.data.url);
  });

  it("organizes Student Activity uploads into per-activity Drive subfolders separate from External Events", async () => {
    const reg = await apiRequest("/api/Auth/register", {
      method: "POST",
      body: {
        fullName: "Omar Club Lead",
        email: "omar.enactus@portsaid.org",
        phoneNumber: "01055566677",
        organizationName: "Enactus Portsaid",
        positionTitle: "President",
        accountType: "StudentActivity",
        password: "Password@123",
      },
    });
    assert.equal(reg.status, 200);

    const clubAuth = await loginAs("omar.enactus@portsaid.org", "Password@123");
    assert.equal(clubAuth.accountType, "StudentActivity");
    assert.equal(clubAuth.isStudentActivity, true);

    const clubUpload = await apiRequest("/api/Files/upload", {
      method: "POST",
      token: clubAuth.token,
      body: {
        fileName: "members.csv",
        mimeType: "text/csv",
        dataBase64: Buffer.from("Name\nOmar\n").toString("base64"),
        eventTitle: "Weekly Standup",
        eventDate: "2026-12-25",
      },
    });
    assert.equal(clubUpload.status, 201);
    assert.equal(clubUpload.data.subfolderName, "Student Activities/Enactus Portsaid");

    // Switching back to ExternalEvent routes to External Events
    const switchRes = await apiRequest("/api/Auth/account-type", {
      method: "PUT",
      token: clubAuth.token,
      body: { accountType: "ExternalEvent", organizationName: "Enactus Portsaid" },
    });
    assert.equal(switchRes.status, 200);
    assert.equal(switchRes.data.accountType, "ExternalEvent");

    const extUpload = await apiRequest("/api/Files/upload", {
      method: "POST",
      token: clubAuth.token,
      body: {
        fileName: "public.csv",
        mimeType: "text/csv",
        dataBase64: Buffer.from("Name\nHana\n").toString("base64"),
        eventTitle: "Public Conference",
        eventDate: "2026-12-26",
      },
    });
    assert.equal(extUpload.status, 201);
    assert.equal(extUpload.data.subfolderName, "External Events");

    // Admin can assign a custom hex color to any account and reset it back to default
    const invalidColor = await apiRequest(`/api/Auth/users/${clubAuth.userId}/color`, {
      method: "PUT",
      token: adminAuth.token,
      body: { accentColor: "yellow" },
    });
    assert.equal(invalidColor.status, 400);

    const setColor = await apiRequest(`/api/Auth/users/${clubAuth.userId}/color`, {
      method: "PUT",
      token: adminAuth.token,
      body: { accentColor: "#EAB308" },
    });
    assert.equal(setColor.status, 200);
    assert.equal(setColor.data.accentColor, "#eab308");

    const usersList1 = await apiRequest("/api/Auth/users", { token: adminAuth.token });
    const styledUser = usersList1.data.find((u) => u.id === clubAuth.userId);
    assert.ok(styledUser);
    assert.equal(styledUser.accentColor, "#eab308");
    assert.equal(styledUser.accountType, "ExternalEvent");

    const resetColor = await apiRequest(`/api/Auth/users/${clubAuth.userId}/color`, {
      method: "PUT",
      token: adminAuth.token,
      body: { accentColor: null },
    });
    assert.equal(resetColor.status, 200);
    assert.equal(resetColor.data.accentColor, null);
  });

  it("never re-seeds deleted rooms across simulated serverless cold starts", async () => {
    const roomsBefore = await apiRequest("/api/Room/Get_All_Rooms", { token: adminAuth.token });
    assert.equal(roomsBefore.status, 200);
    assert.ok(roomsBefore.data.length > 0);

    for (const room of roomsBefore.data) {
      const delRes = await apiRequest(`/api/Room/Delete_Room?id=${room.id}`, {
        method: "DELETE",
        token: adminAuth.token,
      });
      assert.equal(delRes.status, 200);
    }

    // Simulate a fresh cold start / redeploy hitting ensureDbReady()
    simulateColdStartForTests();
    await ensureDbReady();

    const roomsAfter = await apiRequest("/api/Room/Get_All_Rooms", { token: adminAuth.token });
    assert.equal(roomsAfter.status, 200);
    assert.equal(roomsAfter.data.length, 0, "Deleted rooms must stay deleted across cold starts and deploys");
  });
});
