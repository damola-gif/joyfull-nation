"use strict";
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawn, spawnSync, execFileSync } = require("node:child_process");
const { once } = require("node:events");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { DatabaseSync } = require("node:sqlite");
const ROOT = path.resolve(__dirname, "..");
const DATA = path.join(ROOT, ".test-data");
const PORT = 3101;
const BASE = `http://127.0.0.1:${PORT}`;
const OWNER_PASSWORD = "Owner-only-testing-passphrase!";
const PASSWORD = "Member-only-testing-passphrase!";
let child, logs = "", database, owner, member, other, editor, admin;

function start() {
  child = spawn(process.execPath, ["server.js"], { cwd: ROOT, env: { ...process.env,
    NODE_ENV: "test", PORT: String(PORT), HOST: "127.0.0.1", APP_ORIGIN: BASE, SECURE_COOKIES: "0",
    DB_PATH: ".test-data/jni.db", STORAGE_PATH: ".test-data/files", OWNER_EMAIL: "owner@test.local", OWNER_PASSWORD,
    PAYSTACK_PUBLIC_KEY: "pk_test_testing_only", PAYSTACK_SECRET_KEY: "sk_test_testing_only", PAYSTACK_MOCK_MODE: "0",
    RESEND_API_KEY: "", MAIL_FROM: "", WEBHOOK_URL: "", BANK_ACCOUNT_NUMBER: "", BANK_NAME: "", BANK_ACCOUNT_NAME: ""
  }, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", d => { logs += d; });
  child.stderr.on("data", d => { logs += d; });
}
async function ready() {
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(BASE + "/api/health")).ok) return; } catch {}
    if (child.exitCode !== null) throw new Error(logs);
    await new Promise(r => setTimeout(r, 50));
  }
  throw new Error("Server did not start: " + logs);
}
async function stop() {
  if (child && child.exitCode === null) { child.kill("SIGTERM"); await once(child, "exit"); }
}
async function request(url, { method = "GET", body, cookie, origin = BASE, headers = {} } = {}) {
  const res = await fetch(BASE + url, { method, headers: { Origin: origin, ...(body !== undefined ? { "Content-Type": "application/json" } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
  let data = null;
  if (res.headers.get("content-type")?.includes("application/json")) data = await res.json();
  return { status: res.status, data, res, cookie: (res.headers.get("set-cookie") || "").split(";")[0] };
}
async function login(email, password) {
  const r = await request("/api/auth/login", { method: "POST", body: { email, password } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return { cookie: r.cookie, me: r.data.me };
}
async function register(email) {
  const r = await request("/api/auth/register", { method: "POST", body: { name: "Test Member", email, phone: "", password: PASSWORD, role: "owner", enrolled: true } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return { cookie: r.cookie, me: r.data.me };
}
async function role(account, role) {
  const r = await request("/api/admin/roles", { method: "POST", cookie: owner.cookie, body: { id: account.me.id, role, currentPassword: OWNER_PASSWORD } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return login(account.me.email, PASSWORD);
}

before(async () => {
  fs.rmSync(DATA, { recursive: true, force: true });
  fs.mkdirSync(DATA, { recursive: true });
  start(); await ready();
  database = new DatabaseSync(path.join(DATA, "jni.db"));
});
after(async () => { if (database) database.close(); await stop(); fs.rmSync(DATA, { recursive: true, force: true }); });

test("JNI end-to-end API and persistence", async t => {
  await t.test("all public pages load with security headers", async () => {
    for (const url of ["/", "/about.html", "/school.html", "/prayer.html", "/devotional.html", "/soulwinning.html", "/login.html", "/member.html", "/admin.html", "/assets/js/api.js"]) {
      const r = await request(url); assert.equal(r.status, 200, url);
      assert.equal(r.res.headers.get("x-content-type-options"), "nosniff");
      assert.match(r.res.headers.get("content-security-policy"), /frame-ancestors 'none'/);
    }
  });
  await t.test("source, secrets, database and traversal are never public", async () => {
    for (const url of ["/.env", "/server.js", "/package.json", "/.git/config", "/.test-data/jni.db", "/storage/jni.db", "/storage/files/secret", "/%2e%2e%2fserver.js"]) assert.notEqual((await request(url)).status, 200, url);
  });
  await t.test("anonymous users cannot access administrative or account APIs", async () => {
    for (const url of ["/api/admin/data", "/api/admin/audit", "/api/admin/export", "/api/account/activity", "/api/lessons/1/file"]) assert.equal((await request(url)).status, 401, url);
    assert.notEqual((await request("/api/admin/login", { method: "POST", body: { passcode: "JNI-ADMIN" } })).status, 200);
  });
  await t.test("CSRF origin check and JSON-only writes are enforced", async () => {
    assert.equal((await request("/api/auth/login", { method: "POST", origin: "https://attacker.invalid", body: {} })).status, 403);
    const r = await fetch(BASE + "/api/auth/login", { method: "POST", headers: { Origin: BASE, "Content-Type": "text/plain" }, body: "{}" }); assert.equal(r.status, 415);
  });
  await t.test("owner is provisioned without a shared passcode", async () => {
    owner = await login("owner@test.local", OWNER_PASSWORD); assert.equal(owner.me.role, "owner");
    assert.equal(database.prepare("SELECT COUNT(*) c FROM kv WHERE key='adminPass'").get().c, 0);
    assert.ok(owner.cookie.includes("jni_session="));
    const stored = database.prepare("SELECT token FROM sessions WHERE member_id=?").get(owner.me.id).token;
    assert.notEqual(stored, owner.cookie.split("=")[1]);
  });
  await t.test("registration rejects weak passwords and ignores role/enrollment injection", async () => {
    assert.equal((await request("/api/auth/register", { method: "POST", body: { name: "Test", email: "weak@test.local", password: "1234" } })).status, 400);
    member = await register("member@test.local"); other = await register("other@test.local");
    assert.equal(member.me.role, "member"); assert.equal(member.me.enrolled, false);
    const record = database.prepare("SELECT * FROM members WHERE id=?").get(member.me.id);
    assert.notEqual(record.password_hash, PASSWORD); assert.equal(record.password_hash.length, 128);
    assert.equal((await request("/api/auth/register", { method: "POST", body: { name: "Test", email: member.me.email, password: PASSWORD } })).status, 409);
  });
  await t.test("email verification tokens expire, are single-use and verify only their owner", async () => {
    assert.equal(member.me.emailVerified, false);
    const token = crypto.randomBytes(32).toString("hex");
    database.prepare("INSERT INTO verification_tokens VALUES (?,?,?)").run(crypto.createHash("sha256").update(token).digest("hex"), member.me.id, Date.now() + 60000);
    assert.equal((await request("/api/auth/verify-email", { method: "POST", body: { token } })).status, 200);
    assert.equal((await request("/api/me", { cookie: member.cookie })).data.me.emailVerified, true);
    assert.equal((await request("/api/me", { cookie: other.cookie })).data.me.emailVerified, false);
    assert.equal((await request("/api/auth/verify-email", { method: "POST", body: { token } })).status, 400);
    assert.equal((await request("/api/account/resend-verification", { method: "POST", cookie: other.cookie, body: {} })).status, 503);
    const expired = "expired-verification-token";
    database.prepare("INSERT INTO verification_tokens VALUES (?,?,?)").run(crypto.createHash("sha256").update(expired).digest("hex"), other.me.id, Date.now() - 1);
    assert.equal((await request("/api/auth/verify-email", { method: "POST", body: { token: expired } })).status, 400);
  });
  await t.test("production refuses unsafe origin, missing email, mock payments and missing owner", async () => {
    const env = { ...process.env, NODE_ENV: "production", DB_PATH: ".test-data/prod/jni.db", STORAGE_PATH: ".test-data/prod/files", OWNER_EMAIL: "", OWNER_PASSWORD: "", SECURE_COOKIES: "1", APP_ORIGIN: "", RESEND_API_KEY: "", MAIL_FROM: "", PAYSTACK_MOCK_MODE: "0" };
    let r = spawnSync(process.execPath, ["server.js"], { cwd: ROOT, env, encoding: "utf8" });
    assert.notEqual(r.status, 0); assert.match(r.stderr, /HTTPS APP_ORIGIN/);
    env.APP_ORIGIN = "https://jni.example";
    r = spawnSync(process.execPath, ["server.js"], { cwd: ROOT, env, encoding: "utf8" });
    assert.notEqual(r.status, 0); assert.match(r.stderr, /RESEND_API_KEY/);
    env.RESEND_API_KEY = "re_testing_only"; env.MAIL_FROM = "test@jni.example"; env.PAYSTACK_MOCK_MODE = "1";
    r = spawnSync(process.execPath, ["server.js"], { cwd: ROOT, env, encoding: "utf8" });
    assert.notEqual(r.status, 0); assert.match(r.stderr, /Mock payments are forbidden/);
    env.PAYSTACK_MOCK_MODE = "0";
    r = spawnSync(process.execPath, ["server.js"], { cwd: ROOT, env, encoding: "utf8", timeout: 5000 });
    assert.notEqual(r.status, 0); assert.match(r.stderr, /OWNER_EMAIL and OWNER_PASSWORD/);
  });
  await t.test("members cannot elevate access or read staff data", async () => {
    for (const url of ["/api/admin/data", "/api/admin/audit", "/api/admin/readiness", "/api/admin/export"]) assert.equal((await request(url, { cookie: member.cookie })).status, 403);
    assert.equal((await request("/api/admin/roles", { method: "POST", cookie: member.cookie, body: { id: member.me.id, role: "admin", currentPassword: PASSWORD } })).status, 403);
  });
  await t.test("only owner can assign roles and password confirmation is required", async () => {
    editor = await register("editor@test.local"); admin = await register("admin@test.local");
    assert.equal((await request("/api/admin/roles", { method: "POST", cookie: owner.cookie, body: { id: editor.me.id, role: "editor", currentPassword: "wrong-password" } })).status, 403);
    const old = editor.cookie;
    editor = await role(editor, "editor"); admin = await role(admin, "admin");
    assert.equal((await request("/api/me", { cookie: old })).data.me, null);
    assert.equal((await request("/api/admin/roles", { method: "POST", cookie: admin.cookie, body: { id: member.me.id, role: "admin", currentPassword: PASSWORD } })).status, 403);
    assert.equal((await request("/api/admin/roles", { method: "POST", cookie: owner.cookie, body: { id: owner.me.id, role: "member", currentPassword: OWNER_PASSWORD } })).status, 403);
  });
  await t.test("editor can manage content but receives no member, report or payment records", async () => {
    const r = await request("/api/admin/data", { cookie: editor.cookie }); assert.equal(r.status, 200);
    assert.deepEqual(r.data.members, []); assert.deepEqual(r.data.payments, []); assert.deepEqual(r.data.souls.reports, []);
    assert.equal((await request("/api/admin/member/toggle-enroll", { method: "POST", cookie: editor.cookie, body: { id: member.me.id } })).status, 403);
    assert.equal((await request("/api/admin/export", { cookie: editor.cookie })).status, 403);
  });
  await t.test("published content persists and future scheduled entries remain private", async () => {
    assert.equal((await request("/api/admin/announcement", { method: "POST", cookie: editor.cookie, body: { date: "2026-01-01", text: "Integration test announcement" } })).status, 200);
    assert.equal((await request("/api/admin/announcement", { method: "POST", cookie: editor.cookie, body: { date: "2099-01-01", text: "Future private announcement" } })).status, 200);
    const r = await request("/api/bootstrap");
    assert.ok(r.data.announcements.some(a => a.text === "Integration test announcement"));
    assert.ok(!r.data.announcements.some(a => a.date === "2099-01-01"));
  });
  await t.test("input and unsafe upload validation rejects malicious data", async () => {
    assert.equal((await request("/api/auth/register", { method: "POST", body: { name: {}, email: "a@b.c", password: PASSWORD } })).status, 400);
    assert.equal((await request("/api/admin/announcement", { method: "POST", cookie: editor.cookie, body: { text: "" } })).status, 400);
    assert.equal((await request("/api/admin/lesson", { method: "POST", cookie: editor.cookie, body: { day: 121, title: "Invalid" } })).status, 400);
    assert.equal((await request("/api/admin/lesson", { method: "POST", cookie: editor.cookie, body: { day: 1, title: "Unsafe", fileName: "script.html", fileData: "data:text/html;base64,PGgxPkJhZDwvaDE+" } })).status, 400);
  });
  await t.test("private lesson upload is unavailable to unenrolled members and future days", async () => {
    for (const day of [1, 2]) assert.equal((await request("/api/admin/lesson", { method: "POST", cookie: editor.cookie, body: { day, title: "Lesson " + day, desc: "Private teaching notes", fileName: "lesson.txt", fileData: "data:text/plain;base64," + Buffer.from("Private lesson file " + day).toString("base64") } })).status, 200);
    assert.equal((await request("/api/lessons/1/file", { cookie: member.cookie })).status, 403);
    assert.equal((await request("/api/bootstrap", { cookie: member.cookie })).data.lessons[0].desc, "");
    assert.equal((await request("/api/admin/member/toggle-enroll", { method: "POST", cookie: admin.cookie, body: { id: member.me.id } })).status, 200);
    const file = await request("/api/lessons/1/file", { cookie: member.cookie }); assert.equal(file.status, 200); assert.equal(await file.res.text(), "Private lesson file 1");
    assert.equal((await request("/api/lessons/2/file", { cookie: member.cookie })).status, 403);
    const lessons = (await request("/api/bootstrap", { cookie: member.cookie })).data.lessons;
    assert.equal(lessons.find(l => l.day === 1).desc, "Private teaching notes"); assert.equal(lessons.find(l => l.day === 2).desc, "");
  });
  await t.test("lesson completion is idempotent, gated and account-scoped", async () => {
    for (let i = 0; i < 2; i++) assert.equal((await request("/api/lessons/complete", { method: "POST", cookie: member.cookie, body: { day: 1 } })).status, 200);
    assert.equal((await request("/api/lessons/complete", { method: "POST", cookie: member.cookie, body: { day: 2 } })).status, 403);
    assert.equal((await request("/api/account/activity", { cookie: member.cookie })).data.completed.length, 1);
    assert.equal((await request("/api/account/activity", { cookie: other.cookie })).data.completed.length, 0);
  });
  await t.test("prayer progress is validated and isolated per member", async () => {
    assert.equal((await request("/api/prayer-log", { method: "POST", body: { minutes: 10 } })).status, 401);
    assert.equal((await request("/api/prayer-log", { method: "POST", cookie: member.cookie, body: { minutes: -5 } })).status, 400);
    assert.equal((await request("/api/prayer-log", { method: "POST", cookie: member.cookie, body: { minutes: 10 } })).status, 200);
    assert.equal((await request("/api/prayer-progress", { cookie: member.cookie })).data.total, 10);
    assert.equal((await request("/api/prayer-progress", { cookie: other.cookie })).data.total, 0);
    assert.equal((await request("/api/prayer-progress")).data.total, 0);
  });
  await t.test("outreach history cannot be forged by submitting someone else's email", async () => {
    const report = { name: "Reporter", email: other.me.email, involvement: "Evangelism", peopleReached: 5, salvations: 2, followUps: 1, testimony: "Test testimony" };
    assert.equal((await request("/api/soulwinning", { method: "POST", body: report })).status, 200);
    assert.equal((await request("/api/account/activity", { cookie: other.cookie })).data.reports.length, 0);
    assert.equal((await request("/api/soulwinning", { method: "POST", cookie: member.cookie, body: report })).status, 200);
    assert.equal((await request("/api/account/activity", { cookie: member.cookie })).data.reports.length, 1);
    assert.equal((await request("/api/account/activity", { cookie: other.cookie })).data.reports.length, 0);
  });
  await t.test("Paystack webhook requires signature, exact amount and currency", async () => {
    const init = await request("/api/payments/initialize", { method: "POST", cookie: other.cookie, body: {} }); assert.equal(init.status, 200);
    const event = { event: "charge.success", data: { reference: init.data.reference, amount: init.data.amountKobo, currency: "USD", channel: "card" } };
    assert.equal((await request("/api/payments/webhook", { method: "POST", body: event })).status, 401);
    const send = body => request("/api/payments/webhook", { method: "POST", body, headers: { "x-paystack-signature": crypto.createHmac("sha512", "sk_test_testing_only").update(JSON.stringify(body)).digest("hex") } });
    assert.equal((await send(event)).status, 200); assert.equal((await request("/api/me", { cookie: other.cookie })).data.me.enrolled, false);
    event.data.currency = "NGN"; assert.equal((await send(event)).status, 200); assert.equal((await send(event)).status, 200);
    assert.equal((await request("/api/me", { cookie: other.cookie })).data.me.enrolled, true);
    assert.equal((await request("/api/account/activity", { cookie: other.cookie })).data.payments.filter(p => p.status === "success").length, 1);
    assert.equal((await request("/api/payments/verify", { method: "POST", cookie: member.cookie, body: { reference: init.data.reference } })).status, 403);
    assert.equal((await request("/api/admin/member/" + other.me.id, { method: "DELETE", cookie: admin.cookie })).status, 409);
  });
  await t.test("profile changes cannot alter email or role", async () => {
    const r = await request("/api/account/profile", { method: "POST", cookie: member.cookie, body: { name: "Updated Name", phone: "12345", role: "owner", email: "changed@test.local" } });
    assert.equal(r.status, 200); assert.equal(r.data.me.name, "Updated Name"); assert.equal(r.data.me.role, "member"); assert.equal(r.data.me.email, member.me.email);
  });
  await t.test("password change rotates sessions and invalidates older sessions", async () => {
    const old = member.cookie;
    const r = await request("/api/account/password", { method: "POST", cookie: old, body: { currentPassword: PASSWORD, password: "A-new-member-passphrase!" } });
    assert.equal(r.status, 200); member.cookie = r.cookie;
    assert.equal((await request("/api/me", { cookie: old })).data.me, null);
    assert.equal((await request("/api/me", { cookie: member.cookie })).data.me.name, "Updated Name");
  });
  await t.test("reset links are expiring, hashed, single-use and revoke sessions", async () => {
    const token = crypto.randomBytes(32).toString("hex");
    database.prepare("INSERT INTO account_tokens VALUES (?,?,?)").run(crypto.createHash("sha256").update(token).digest("hex"), other.me.id, Date.now() + 60000);
    const r = await request("/api/auth/reset", { method: "POST", body: { token, password: "Recovered-member-passphrase!" } }); assert.equal(r.status, 200);
    assert.equal((await request("/api/me", { cookie: other.cookie })).data.me, null);
    assert.equal((await request("/api/auth/reset", { method: "POST", body: { token, password: PASSWORD } })).status, 400);
    other = await login(other.me.email, "Recovered-member-passphrase!");
    const expired = "expired-reset-token";
    database.prepare("INSERT INTO account_tokens VALUES (?,?,?)").run(crypto.createHash("sha256").update(expired).digest("hex"), other.me.id, Date.now() - 1);
    assert.equal((await request("/api/auth/reset", { method: "POST", body: { token: expired, password: PASSWORD } })).status, 400);
    assert.equal((await request("/api/auth/forgot", { method: "POST", body: { email: other.me.email } })).status, 503);
  });
  await t.test("owner can suspend accounts and suspension revokes access immediately", async () => {
    assert.equal((await request("/api/admin/status", { method: "POST", cookie: owner.cookie, body: { id: other.me.id, disabled: true } })).status, 200);
    assert.equal((await request("/api/me", { cookie: other.cookie })).data.me, null);
    assert.equal((await request("/api/auth/login", { method: "POST", body: { email: other.me.email, password: "Recovered-member-passphrase!" } })).status, 401);
    assert.equal((await request("/api/admin/status", { method: "POST", cookie: owner.cookie, body: { id: owner.me.id, disabled: true } })).status, 403);
    assert.equal((await request("/api/admin/member/" + owner.me.id, { method: "DELETE", cookie: admin.cookie })).status, 403);
  });
  await t.test("owner can download a restorable full database and files backup", async () => {
    assert.equal((await request("/api/admin/export", { cookie: admin.cookie })).status, 403);
    const r = await request("/api/admin/export", { cookie: owner.cookie }); assert.equal(r.status, 200);
    const archive = path.join(DATA, "backup.tar.gz"); fs.writeFileSync(archive, Buffer.from(await r.res.arrayBuffer()));
    const restored = path.join(DATA, "restore"); fs.mkdirSync(restored);
    execFileSync("tar", ["-xzf", archive, "-C", restored]);
    const snapshot = new DatabaseSync(path.join(restored, "jni.db"));
    assert.equal(snapshot.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    const lessons = JSON.parse(snapshot.prepare("SELECT value FROM kv WHERE key='lessons'").get().value);
    assert.equal(fs.readFileSync(path.join(restored, "files", lessons[0].fileKey), "utf8"), "Private lesson file 1");
    assert.ok(snapshot.prepare("SELECT COUNT(*) c FROM members").get().c >= 5);
    snapshot.close();
  });
  await t.test("audit records meaningful access changes without passwords", async () => {
    const r = await request("/api/admin/audit", { cookie: owner.cookie }); assert.equal(r.status, 200);
    assert.ok(r.data.entries.some(e => e.action === "access.role-changed"));
    assert.ok(r.data.entries.some(e => e.action === "access.suspended"));
    assert.ok(!JSON.stringify(r.data).includes(OWNER_PASSWORD));
  });
  await t.test("sessions expire on the server, not only in the browser", async () => {
    database.prepare("UPDATE sessions SET created='2000-01-01T00:00:00.000Z' WHERE member_id=?").run(editor.me.id);
    assert.equal((await request("/api/admin/data", { cookie: editor.cookie })).status, 401);
  });
  await t.test("content, enrollment, files and valid sessions survive a server restart", async () => {
    await stop(); start(); await ready();
    assert.equal((await request("/api/me", { cookie: member.cookie })).data.me.name, "Updated Name");
    assert.equal((await request("/api/account/activity", { cookie: member.cookie })).data.completed.length, 1);
    assert.equal(await (await request("/api/lessons/1/file", { cookie: member.cookie })).res.text(), "Private lesson file 1");
    assert.ok((await request("/api/bootstrap")).data.announcements.some(a => a.text === "Integration test announcement"));
  });
  await t.test("logout revokes the cookie session", async () => {
    assert.equal((await request("/api/auth/logout", { method: "POST", cookie: member.cookie, body: {} })).status, 200);
    assert.equal((await request("/api/me", { cookie: member.cookie })).data.me, null);
  });
  await t.test("login brute force is rate limited", async () => {
    let status;
    for (let i = 0; i < 20; i++) status = (await request("/api/auth/login", { method: "POST", body: { email: "nobody@test.local", password: "incorrect" } })).status;
    assert.equal(status, 429);
  });
});
