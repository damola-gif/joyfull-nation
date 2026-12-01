/* ============================================================
   KHAH-RAH — Joyful Nation International : API + static server
   Zero-dependency Node.js (v22+) backend using node:sqlite.
   Run:  node server.js     Config: see .env.example
   ============================================================ */
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { DatabaseSync, backup } = require("node:sqlite");
const { promisify } = require("node:util");
const scrypt = promisify(crypto.scrypt);
const execFile = promisify(require("node:child_process").execFile);

/* ---------------- Env config (never hardcode secrets) ---------------- */
const ENV = loadEnv();
function loadEnv() {
  const env = {};
  try {
    const txt = fs.readFileSync(path.join(__dirname, ".env"), "utf8");
    for (const line of txt.split("\n")) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (m && !process.env[m[1]]) env[m[1]] = m[2].replace(/^["']|["']$/g, "");
    }
  } catch (e) {}
  return { ...env, ...Object.fromEntries(Object.entries(process.env).filter(([k]) => /^[A-Z0-9_]+$/.test(k))) };
}

const PORT = parseInt(ENV.PORT || "3000", 10);
const HOST = ENV.HOST || "0.0.0.0";
const DB_PATH = path.resolve(__dirname, ENV.DB_PATH || "storage/jni.db");
const STORAGE_PATH = path.resolve(__dirname, ENV.STORAGE_PATH || "storage/files");
for (const target of [DB_PATH, STORAGE_PATH]) {
  if (!target.startsWith(__dirname + path.sep)) throw new Error("Storage must be inside the application directory.");
}
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true, mode: 0o700 });
fs.mkdirSync(STORAGE_PATH, { recursive: true, mode: 0o700 });
const PRODUCTION = ENV.NODE_ENV === "production";
const APP_ORIGIN = (ENV.APP_ORIGIN || "").replace(/\/$/, "");
const SECURE_COOKIES = PRODUCTION || ENV.SECURE_COOKIES === "1";
if (PRODUCTION && !/^https:\/\/[^/]+$/.test(APP_ORIGIN)) throw new Error("Production requires an HTTPS APP_ORIGIN.");
const SESSION_DAYS = 30;
const TRUST_PROXY_HOPS = Number(ENV.TRUST_PROXY_HOPS || 0);
if (!Number.isInteger(TRUST_PROXY_HOPS) || TRUST_PROXY_HOPS < 0 || TRUST_PROXY_HOPS > 5) throw new Error("TRUST_PROXY_HOPS must be an integer from 0 to 5.");
const EMAIL_CONFIGURED = !!(ENV.RESEND_API_KEY && ENV.MAIL_FROM && APP_ORIGIN);
if (PRODUCTION && !EMAIL_CONFIGURED) throw new Error("Production requires RESEND_API_KEY and MAIL_FROM for email verification and recovery.");
const CORS_ORIGIN = APP_ORIGIN;
const MAX_BODY = 8 * 1024 * 1024; // 8 MB (covers ~5 MB base64 uploads)
const SCHOOL_DAYS = 120;
const SOUL_GOAL = 1000000;

/* ---------------- Payments (Paystack) ----------------
   Keys come ONLY from .env / environment — never hardcoded.
   Get keys at https://dashboard.paystack.com/#/settings/developers */
const PAYSTACK_PUBLIC_KEY = ENV.PAYSTACK_PUBLIC_KEY || "";
const PAYSTACK_SECRET_KEY = ENV.PAYSTACK_SECRET_KEY || "";
const SCHOOL_FEE_NAIRA = Number(ENV.SCHOOL_FEE_NAIRA || "8000");
if (!Number.isSafeInteger(SCHOOL_FEE_NAIRA) || SCHOOL_FEE_NAIRA < 1 || SCHOOL_FEE_NAIRA > 10000000) throw new Error("Invalid SCHOOL_FEE_NAIRA.");
const PAYSTACK_MOCK = ENV.PAYSTACK_MOCK_MODE === "1"; // local testing only — never enable in production
if (PRODUCTION && PAYSTACK_MOCK) throw new Error("Mock payments are forbidden in production.");
const publicKeyMode = (PAYSTACK_PUBLIC_KEY.match(/^pk_(live|test)_.+/) || [])[1];
const secretKeyMode = (PAYSTACK_SECRET_KEY.match(/^sk_(live|test)_.+/) || [])[1];
const PAYMENTS_CONFIGURED = !!publicKeyMode && publicKeyMode === secretKeyMode;
if (PRODUCTION && (PAYSTACK_PUBLIC_KEY || PAYSTACK_SECRET_KEY) && (!PAYMENTS_CONFIGURED || secretKeyMode !== "live")) throw new Error("Production requires matching live Paystack keys, or leave both keys empty for manual enrollment.");

/* ---------------- Database ---------------- */
const db = new DatabaseSync(DB_PATH);
fs.chmodSync(DB_PATH, 0o600);
db.exec(`
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS members (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
  phone TEXT DEFAULT '', password_hash TEXT NOT NULL, salt TEXT NOT NULL,
  enrolled INTEGER DEFAULT 0, enroll_date TEXT, payment_note TEXT DEFAULT '',
  joined TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, member_id TEXT NOT NULL, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS prayer_logs (
  id TEXT PRIMARY KEY, member_email TEXT NOT NULL, date TEXT NOT NULL, minutes INTEGER NOT NULL, created TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS soul_reports (
  id TEXT PRIMARY KEY, date TEXT NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL,
  phone TEXT DEFAULT '', city TEXT DEFAULT '', involvement TEXT NOT NULL,
  people_reached INTEGER DEFAULT 0, salvations INTEGER DEFAULT 0, follow_ups INTEGER DEFAULT 0,
  testimony TEXT DEFAULT ''
);
CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS admin_sessions (token TEXT PRIMARY KEY, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY, type TEXT NOT NULL, subject TEXT NOT NULL, body TEXT NOT NULL, created TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY, reference TEXT UNIQUE NOT NULL, member_id TEXT NOT NULL,
  email TEXT NOT NULL, amount INTEGER NOT NULL, currency TEXT DEFAULT 'NGN',
  status TEXT DEFAULT 'pending', channel TEXT DEFAULT '', paid_at TEXT,
  created TEXT NOT NULL
);
`);

// Migrate old databases without trusting legacy shared administrator sessions.
const columns = db.prepare("PRAGMA table_info(members)").all().map(c => c.name);
if (!columns.includes("role")) db.exec("ALTER TABLE members ADD COLUMN role TEXT NOT NULL DEFAULT 'member'");
if (!columns.includes("email_verified")) db.exec("ALTER TABLE members ADD COLUMN email_verified INTEGER NOT NULL DEFAULT 0; UPDATE members SET email_verified=1 WHERE role='owner'");
if (!columns.includes("disabled")) db.exec("ALTER TABLE members ADD COLUMN disabled INTEGER NOT NULL DEFAULT 0");
if (!db.prepare("PRAGMA table_info(soul_reports)").all().some(c => c.name === "member_id")) db.exec("ALTER TABLE soul_reports ADD COLUMN member_id TEXT");
db.exec(`
CREATE TABLE IF NOT EXISTS verification_tokens (token TEXT PRIMARY KEY, member_id TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS account_tokens (token TEXT PRIMARY KEY, member_id TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS lesson_progress (member_id TEXT NOT NULL, day INTEGER NOT NULL, completed TEXT NOT NULL, PRIMARY KEY(member_id, day));
CREATE TABLE IF NOT EXISTS audit_logs (id TEXT PRIMARY KEY, actor_id TEXT, actor_email TEXT, action TEXT NOT NULL, detail TEXT NOT NULL, created TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS session_member_idx ON sessions(member_id);
CREATE INDEX IF NOT EXISTS prayer_member_idx ON prayer_logs(member_email, date);
`);
db.prepare("DELETE FROM kv WHERE key='adminPass'").run();
db.exec("DELETE FROM admin_sessions");

function kvGet(key, fallback) {
  const row = db.prepare("SELECT value FROM kv WHERE key=?").get(key);
  return row ? JSON.parse(row.value) : fallback;
}
function kvSet(key, value) {
  db.prepare("INSERT INTO kv (key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(key, JSON.stringify(value));
}

/* Seed content once */
if (!kvGet("announcements")) {
  kvSet("announcements", [{ id: "a1", date: "2026-01-01", text: "Welcome to the digital home of Joyful Nation International — KHAH-RAH. Explore the Online School of Mentorship, the GOD-LIFE Devotional and the Prayer Altar." }]);
  kvSet("devotionals", [{
    id: "d1", date: "2026-01-01", topic: "The God-Life Has Begun",
    scripture: "\u201CAnd this is the record, that God hath given to us eternal life, and this life is in his Son. He that hath the Son hath life.\u201D — 1 John 5:11-12",
    teaching: "Eternal life is not a promise for later; it is a present possession. The moment you received Christ, the very life of God — the God-life — was imparted into your spirit. This is the foundation of everything we celebrate in the Joyful Nation: we do not merely survive, we live the very life of God.",
    affirmation: "I have the God-life. I am not ordinary — the very life of God is at work in me, and I manifest it everywhere I go.",
    understanding: "When you affirm the God-life, you are not wishing — you are acknowledging a spiritual reality. Affirmations in JNI are declarations of what is already true in Christ, spoken until your mind is fully renewed to them.",
    prayer: "Father, I thank You for the gift of eternal life. I walk today conscious of Your life in me, manifesting Your glory in every place, in Jesus\u2019 Name. Amen."
  }]);
  kvSet("prayers", [{
    id: "p1", date: "2026-01-01", title: "Consecration for the Journey",
    instructions: "Find a quiet place. Begin with worship and thanksgiving, then pray through each point aloud with understanding. Close with a declaration of joy.",
    points: [
      "Thank the Lord for the gift of life and for bringing you into the Joyful Nation.",
      "Pray that you are filled with the knowledge of His will in all wisdom and spiritual understanding (Colossians 1:9).",
      "Declare that everywhere the sole of your foot treads is given to you (Joshua 1:3).",
      "Commit the vision of one million souls before 2030 into the hands of the Lord."
    ],
    sessions: ["6:00 AM — Morning Altar", "9:00 PM — Night Altar"],
    links: []
  }]);
  kvSet("lessons", [{ day: 1, title: "Orientation — The Joyful Nation", desc: "Welcome to the JNI Online School of Mentorship. Introduction to the 120-day journey, how the school works, and what to expect.", fileData: "", fileName: "" }]);

  console.log("✓ Database seeded with starter content");
}

/* ---------------- Helpers ---------------- */
function uid(p) { return p + Date.now().toString(36) + crypto.randomBytes(5).toString("hex"); }
function todayISO() { return new Date().toISOString().slice(0, 10); }
async function hashPassword(pw, salt) { return (await scrypt(pw, salt, 64)).toString("hex"); }
function equal(a, b) { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); }
function tokenHash(token) { return crypto.createHash("sha256").update(token).digest("hex"); }
function validPassword(pw) { return typeof pw === "string" && pw.length >= 12 && pw.length <= 128; }
async function passwordMatches(m, pw) {
  if (typeof pw !== "string" || pw.length > 128) return false;
  const hash = await hashPassword(pw, m ? m.salt : "unregistered-account-salt");
  return equal(hash, m ? m.password_hash : "0".repeat(128)) && !!m;
}
function audit(me, action, detail = "") {
  db.prepare("INSERT INTO audit_logs VALUES (?,?,?,?,?,?)").run(uid("au"), me ? me.id : null, me ? me.email : null, action, String(detail).slice(0, 1000), new Date().toISOString());
}
function createSession(res, id) {
  const token = crypto.randomBytes(32).toString("hex");
  db.prepare("INSERT INTO sessions VALUES (?,?,?)").run(tokenHash(token), id, new Date().toISOString());
  setCookie(res, "jni_session", token, SESSION_DAYS);
}
async function bootstrapOwner() {
  if (db.prepare("SELECT id FROM members WHERE role='owner'").get()) return;
  if (!ENV.OWNER_EMAIL || !validPassword(ENV.OWNER_PASSWORD)) throw new Error("Set OWNER_EMAIL and OWNER_PASSWORD (12–128 characters) to provision the first owner.");
  const email = ENV.OWNER_EMAIL.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("OWNER_EMAIL must be valid.");
  if (db.prepare("SELECT id FROM members WHERE email=?").get(email)) throw new Error("Owner email already exists. Use a new bootstrap email; never promote accounts implicitly.");
  const salt = crypto.randomBytes(16).toString("hex");
  db.prepare("INSERT INTO members (id,name,email,password_hash,salt,joined,role) VALUES (?,?,?,?,?,?,'owner')")
    .run(uid("m"), ENV.OWNER_NAME || "JNI Owner", email, await hashPassword(ENV.OWNER_PASSWORD, salt), salt, todayISO());
  db.prepare("UPDATE members SET email_verified=1 WHERE email=?").run(email);
  audit(null, "owner.provisioned", email);
}
function parseCookies(req) {
  const out = {};
  (req.headers.cookie || "").split(";").forEach(p => {
    const i = p.indexOf("=");
    if (i > 0) out[p.slice(0, i).trim()] = p.slice(i + 1).trim();
  });
  return out;
}
function currentDayForMember(m) {
  if (!m || !m.enrolled || !m.enroll_date) return 0;
  const diff = Math.floor((new Date(todayISO() + "T00:00:00") - new Date(m.enroll_date + "T00:00:00")) / 86400000);
  return Math.max(1, Math.min(SCHOOL_DAYS, diff + 1));
}
function publicMember(m) {
  return { role: m.role, disabled: !!m.disabled, id: m.id, name: m.name, email: m.email, emailVerified: !!m.email_verified, phone: m.phone, enrolled: !!m.enrolled, enrollDate: m.enroll_date, paymentNote: m.payment_note, joined: m.joined, currentDay: currentDayForMember(m) };
}
function notify(type, subject, body) {
  db.prepare("INSERT INTO notifications (id,type,subject,body,created) VALUES (?,?,?,?,?)").run(uid("n"), type, subject, body, new Date().toISOString());
  // Optional outgoing webhook (e.g. Zapier / Slack) via env var
  if (ENV.WEBHOOK_URL) {
    fetch(ENV.WEBHOOK_URL, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ type, subject, body }), signal: AbortSignal.timeout(5000) }).catch(() => {});
  }
}

function readRawBody(req) {
  return new Promise((resolve, reject) => {
    let data = ""; let size = 0;
    req.on("data", c => { size += c.length; if (size > MAX_BODY) { data = ""; reject(new Error("Payload too large")); return; } data += c; });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });
}

/* Mark a payment successful and activate the member's enrollment (idempotent) */
function markPaid(pay, channel, paidAt) {
  if (!pay || db.prepare("SELECT status FROM payments WHERE id=?").get(pay.id)?.status === "success") return;
  const mem = db.prepare("SELECT * FROM members WHERE id=?").get(pay.member_id);
  db.exec("BEGIN IMMEDIATE");
  try {
    db.prepare("UPDATE payments SET status='success', channel=?, paid_at=? WHERE id=?").run(channel || "", paidAt || new Date().toISOString(), pay.id);
    if (mem && !mem.enrolled) db.prepare("UPDATE members SET enrolled=1, enroll_date=?, payment_note='' WHERE id=?").run(todayISO(), mem.id);
    db.exec("COMMIT");
  } catch (err) { db.exec("ROLLBACK"); throw err; }
  if (mem && !mem.enrolled) notify("payment_success", "School enrollment payment received",
    `${mem.name} (${mem.email}) paid \u20A6${(pay.amount / 100).toLocaleString()} via Paystack (${channel || "card"}). Enrollment activated automatically — Day 1 is unlocked. Reference: ${pay.reference}`);
}

/* Simple per-IP rate limiter */
const hits = {};
setInterval(() => {
  for (const key of Object.keys(hits)) {
    hits[key] = hits[key].filter(t => Date.now() - t < 3600000);
    if (!hits[key].length) delete hits[key];
  }
  db.prepare("DELETE FROM sessions WHERE created < ?").run(new Date(Date.now() - SESSION_DAYS * 86400000).toISOString());
  db.prepare("DELETE FROM account_tokens WHERE expires < ?").run(Date.now());
  db.prepare("DELETE FROM verification_tokens WHERE expires < ?").run(Date.now());
}, 60000).unref();
function rateLimit(req, res, key, max, windowMs) {
  // Trust only the configured number of hops, never arbitrary client-supplied forwarding headers.
  const chain = [...String(req.headers["x-forwarded-for"] || "").split(",").map(x => x.trim()).filter(Boolean), req.socket.remoteAddress || "ip"];
  const clientIP = TRUST_PROXY_HOPS > 0 ? chain[Math.max(0, chain.length - 1 - TRUST_PROXY_HOPS)] : req.socket.remoteAddress || "ip";
  const ip = clientIP + ":" + key;
  const now = Date.now();
  hits[ip] = (hits[ip] || []).filter(t => now - t < windowMs);
  if (hits[ip].length >= max) { json(res, 429, { error: "Too many requests. Please try again shortly." }); return false; }
  hits[ip].push(now);
  return true;
}

function json(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { "Content-Type": "application/json; charset=utf-8", ...corsHeaders() });
  res.end(body);
}
function corsHeaders() {
  return { ...(CORS_ORIGIN ? { "Access-Control-Allow-Origin": CORS_ORIGIN, "Access-Control-Allow-Credentials": "true" } : {}),
    "Access-Control-Allow-Methods": "GET,POST,DELETE,OPTIONS", "Access-Control-Allow-Headers": "Content-Type", "Vary": "Origin", "Cache-Control": "no-store" };
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = ""; let size = 0;
    req.on("data", c => { size += c.length; if (size > MAX_BODY) { data = ""; reject(new Error("Payload too large")); return; } data += c; });
    req.on("end", () => { try { const value = data ? JSON.parse(data) : {};
      if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid JSON");
      validateInput(value);
      resolve(value); } catch (e) { reject(new Error(e.message === "Invalid JSON" ? e.message : "Invalid request fields")); } });
    req.on("error", reject);
  });
}
function setCookie(res, name, value, days) {
  res.setHeader("Set-Cookie", `${name}=${value}; HttpOnly; Path=/; SameSite=Lax; ${SECURE_COOKIES ? "Secure; " : ""}Max-Age=${days * 86400}`);
}
function clearCookie(res, name) { res.setHeader("Set-Cookie", `${name}=; HttpOnly; Path=/; SameSite=Lax; ${SECURE_COOKIES ? "Secure; " : ""}Max-Age=0`); }

function getMember(req) {
  const token = parseCookies(req).jni_session;
  if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
  const s = db.prepare("SELECT * FROM sessions WHERE token=? AND created > ?").get(tokenHash(token), new Date(Date.now() - SESSION_DAYS * 86400000).toISOString());
  return s ? db.prepare("SELECT * FROM members WHERE id=? AND disabled=0").get(s.member_id) || null : null;
}
function isAdmin(req) { const m = getMember(req); return !!m && ["owner", "admin"].includes(m.role); }
function validateInput(b) {
  const limits = { name: 120, email: 254, phone: 40, password: 128, currentPassword: 128, city: 160, involvement: 300, title: 300, topic: 300, text: 1000, testimony: 3000, desc: 30000, scripture: 10000, teaching: 50000, affirmation: 10000, understanding: 50000, prayer: 10000, instructions: 30000, reference: 200, token: 128, fileName: 180, role: 20, id: 100 };
  for (const [key, max] of Object.entries(limits)) if (b[key] !== undefined && (typeof b[key] !== "string" || b[key].length > max)) throw new Error("Invalid request fields");
  if (b.date !== undefined && (!/^\d{4}-\d{2}-\d{2}$/.test(b.date) || !Number.isFinite(Date.parse(b.date)))) throw new Error("Invalid request fields");
  for (const key of ["peopleReached", "salvations", "followUps"]) if (b[key] !== undefined && (!Number.isInteger(b[key]) || b[key] < 0 || b[key] > 1000000)) throw new Error("Invalid request fields");
}
function lessonMeta(l, visible = true) { return { day: l.day, title: l.title, desc: visible ? l.desc : "", fileName: l.fileName || "", hasFile: !!(l.fileKey || l.fileData) }; }
function storeLessonFile(data, name) {
  if (typeof data !== "string" || !/^data:[^,]*;base64,[A-Za-z0-9+/=]+$/.test(data)) throw new Error("Invalid upload");
  if (!/\.(pdf|ppt|pptx|doc|docx|txt)$/i.test(name || "") || /[\r\n\/\\]/.test(name)) throw new Error("Invalid upload");
  const bytes = Buffer.from(data.split(",")[1], "base64");
  if (!bytes.length || bytes.length > 5 * 1024 * 1024) throw new Error("Invalid upload");
  const key = crypto.randomBytes(24).toString("hex");
  fs.writeFileSync(path.join(STORAGE_PATH, key), bytes, { mode: 0o600, flag: "wx" });
  return key;
}
// One-time migration from base64-in-JSON to private, non-public file storage.
for (const l of kvGet("lessons", [])) {
  if (l.fileData && !l.fileKey) {
    l.fileKey = storeLessonFile(l.fileData, l.fileName);
    delete l.fileData;
    const lessons = kvGet("lessons", []).map(old => old.day === l.day ? l : old);
    kvSet("lessons", lessons);
  }
}
function queueVerification(mem) {
  const token = crypto.randomBytes(32).toString("hex");
  db.prepare("DELETE FROM verification_tokens WHERE member_id=?").run(mem.id);
  db.prepare("INSERT INTO verification_tokens VALUES (?,?,?)").run(tokenHash(token), mem.id, Date.now() + 86400000);
  sendMail(mem.email, "Verify your JNI email address", "Welcome to Joyful Nation International. Verify your email with this single-use link within 24 hours:\n" + APP_ORIGIN + "/login.html#verify=" + token + "\nIf you did not register, ignore this email.").catch(err => console.error("Verification email delivery failed:", err.message));
}
async function sendMail(to, subject, text) {
  const response = await fetch("https://api.resend.com/emails", { method: "POST", headers: { Authorization: "Bearer " + ENV.RESEND_API_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({ from: ENV.MAIL_FROM, to: [to], subject, text }), signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error("Email provider unavailable");
}

/* Account, role and progress endpoints share the same server-side session. */
async function handleAccountAPI(req, res, pathname) {
  const method = req.method;
  const routes = ["/api/health", "/api/auth/forgot", "/api/auth/reset", "/api/auth/verify-email", "/api/account/resend-verification", "/api/account/profile", "/api/account/password", "/api/account/activity", "/api/lessons/complete", "/api/admin/roles", "/api/admin/status", "/api/admin/audit", "/api/admin/readiness"];
  if (!routes.includes(pathname)) return false;
  const reply = (status, data) => { json(res, status, data); return true; };
  if (pathname === "/api/health" && method === "GET") {
    db.prepare("SELECT 1").get();
    return reply(200, { ok: true });
  }
  if (pathname === "/api/auth/verify-email" && method === "POST") {
    if (!rateLimit(req, res, "verify-email", 15, 600000)) return true;
    const b = await readBody(req);
    const key = tokenHash(String(b.token || ""));
    const rec = db.prepare("SELECT * FROM verification_tokens WHERE token=? AND expires>?").get(key, Date.now());
    if (!rec) return reply(400, { error: "This verification link has expired or has already been used. Request a new link from your member area." });
    db.prepare("UPDATE members SET email_verified=1 WHERE id=?").run(rec.member_id);
    db.prepare("DELETE FROM verification_tokens WHERE member_id=?").run(rec.member_id);
    audit(null, "auth.email-verified", rec.member_id);
    return reply(200, { ok: true });
  }
  if (pathname === "/api/auth/forgot" && method === "POST") {
    if (!rateLimit(req, res, "forgot", 5, 600000)) return true;
    const b = await readBody(req);
    if (!EMAIL_CONFIGURED) return reply(503, { error: "Email recovery is not configured yet. Please contact the ministry administrator." });
    const mem = db.prepare("SELECT * FROM members WHERE email=? AND disabled=0").get(String(b.email || "").trim().toLowerCase());
    if (mem) {
      const token = crypto.randomBytes(32).toString("hex");
      db.prepare("DELETE FROM account_tokens WHERE member_id=?").run(mem.id);
      db.prepare("INSERT INTO account_tokens VALUES (?,?,?)").run(tokenHash(token), mem.id, Date.now() + 1800000);
      // Delivery is asynchronous to avoid revealing registered email addresses through response timing.
      sendMail(mem.email, "Reset your JNI password", "Use this link within 30 minutes to reset your password:\n" + APP_ORIGIN + "/login.html#reset=" + token + "\nIf you did not request this, ignore this email.").catch(err => console.error("Recovery email delivery failed:", err.message));
      audit(mem, "auth.reset-requested");
    }
    return reply(200, { ok: true, message: "If an active account exists for that email, a reset link will be sent. Check your inbox and spam folder." });
  }
  if (pathname === "/api/auth/reset" && method === "POST") {
    if (!rateLimit(req, res, "reset", 10, 600000)) return true;
    const b = await readBody(req);
    if (!validPassword(b.password)) return reply(400, { error: "Use a password of 12–128 characters." });
    const key = tokenHash(String(b.token || ""));
    const rec = db.prepare("SELECT * FROM account_tokens WHERE token=? AND expires>?").get(key, Date.now());
    if (!rec) return reply(400, { error: "This reset link has expired or has already been used." });
    const salt = crypto.randomBytes(16).toString("hex");
    const hash = await hashPassword(b.password, salt);
    const removed = db.prepare("DELETE FROM account_tokens WHERE token=? AND expires>?").run(key, Date.now());
    if (!removed.changes) return reply(400, { error: "This reset link has expired or has already been used." });
    db.prepare("UPDATE members SET password_hash=?,salt=?,email_verified=1 WHERE id=?").run(hash, salt, rec.member_id);
    db.prepare("DELETE FROM sessions WHERE member_id=?").run(rec.member_id);
    audit(null, "auth.password-reset", rec.member_id);
    return reply(200, { ok: true });
  }
  const me = getMember(req);
  if (!me) return reply(401, { error: "Please sign in first." });
  if (pathname.startsWith("/api/admin/") && me.role !== "owner") return reply(403, { error: "Owner access is required." });
  if (pathname === "/api/account/resend-verification" && method === "POST") {
    if (!rateLimit(req, res, "resend-verification", 3, 600000)) return true;
    if (me.email_verified) return reply(200, { ok: true, message: "Your email is already verified." });
    if (!EMAIL_CONFIGURED) return reply(503, { error: "Email verification is not configured yet. Please contact the ministry administrator." });
    queueVerification(me);
    return reply(200, { ok: true, message: "A new verification link has been requested. Check your inbox and spam folder." });
  }
  if (pathname === "/api/account/profile" && method === "POST") {
    const b = await readBody(req);
    if (!b.name || b.name.trim().length < 2) return reply(400, { error: "Enter your full name." });
    db.prepare("UPDATE members SET name=?,phone=? WHERE id=?").run(b.name.trim(), String(b.phone || "").trim(), me.id);
    audit(me, "account.profile-updated");
    return reply(200, { me: publicMember(db.prepare("SELECT * FROM members WHERE id=?").get(me.id)) });
  }
  if (pathname === "/api/account/password" && method === "POST") {
    if (!rateLimit(req, res, "password", 10, 600000)) return true;
    const b = await readBody(req);
    if (!await passwordMatches(me, b.currentPassword)) return reply(403, { error: "Current password is incorrect." });
    if (!validPassword(b.password)) return reply(400, { error: "Use a password of 12–128 characters." });
    const salt = crypto.randomBytes(16).toString("hex");
    const hash = await hashPassword(b.password, salt);
    db.prepare("UPDATE members SET password_hash=?,salt=? WHERE id=?").run(hash, salt, me.id);
    db.prepare("DELETE FROM sessions WHERE member_id=?").run(me.id);
    db.prepare("DELETE FROM account_tokens WHERE member_id=?").run(me.id);
    createSession(res, me.id);
    audit(me, "auth.password-changed");
    return reply(200, { ok: true });
  }
  if (pathname === "/api/account/activity" && method === "GET") {
    return reply(200, {
      completed: db.prepare("SELECT day,completed FROM lesson_progress WHERE member_id=? ORDER BY day").all(me.id),
      payments: db.prepare("SELECT reference,amount,currency,status,channel,paid_at,created FROM payments WHERE member_id=? ORDER BY created DESC").all(me.id),
      reports: db.prepare("SELECT date,people_reached,salvations,follow_ups,testimony FROM soul_reports WHERE member_id=? ORDER BY rowid DESC LIMIT 50").all(me.id)
    });
  }
  if (pathname === "/api/lessons/complete" && method === "POST") {
    const b = await readBody(req);
    if (!me.enrolled || !Number.isInteger(b.day) || b.day < 1 || b.day > currentDayForMember(me)) return reply(403, { error: "This lesson is not unlocked for your account." });
    if (!kvGet("lessons", []).some(l => l.day === b.day)) return reply(404, { error: "Lesson not yet published." });
    db.prepare("INSERT OR IGNORE INTO lesson_progress VALUES (?,?,?)").run(me.id, b.day, new Date().toISOString());
    return reply(200, { ok: true });
  }
  if (pathname === "/api/admin/roles" && method === "POST") {
    if (!rateLimit(req, res, "roles", 30, 600000)) return true;
    const b = await readBody(req);
    if (!await passwordMatches(me, b.currentPassword)) return reply(403, { error: "Confirm your owner password to change access." });
    if (!["member", "editor", "admin"].includes(b.role)) return reply(400, { error: "Choose member, editor or admin." });
    const target = db.prepare("SELECT * FROM members WHERE id=?").get(b.id);
    if (!target) return reply(404, { error: "Account not found." });
    if (target.id === me.id || target.role === "owner") return reply(403, { error: "Owner access cannot be changed here." });
    if (PRODUCTION && b.role !== "member" && !target.email_verified) return reply(409, { error: "This member must verify their email before being given staff access." });
    db.prepare("UPDATE members SET role=? WHERE id=?").run(b.role, b.id);
    db.prepare("DELETE FROM sessions WHERE member_id=?").run(b.id);
    audit(me, "access.role-changed", target.email + ": " + target.role + " → " + b.role);
    return reply(200, { ok: true });
  }
  if (pathname === "/api/admin/status" && method === "POST") {
    const b = await readBody(req);
    const target = db.prepare("SELECT * FROM members WHERE id=?").get(b.id);
    if (!target) return reply(404, { error: "Account not found." });
    if (target.role === "owner" || target.id === me.id) return reply(403, { error: "Owner accounts cannot be suspended." });
    if (typeof b.disabled !== "boolean") return reply(400, { error: "Invalid account status." });
    db.prepare("UPDATE members SET disabled=? WHERE id=?").run(b.disabled ? 1 : 0, b.id);
    db.prepare("DELETE FROM sessions WHERE member_id=?").run(b.id);
    db.prepare("DELETE FROM account_tokens WHERE member_id=?").run(b.id);
    audit(me, b.disabled ? "access.suspended" : "access.restored", target.email);
    return reply(200, { ok: true });
  }
  if (pathname === "/api/admin/audit" && method === "GET") return reply(200, { entries: db.prepare("SELECT actor_email,action,detail,created FROM audit_logs ORDER BY rowid DESC LIMIT 200").all() });
  if (pathname === "/api/admin/readiness" && method === "GET") return reply(200, { production: PRODUCTION, https: SECURE_COOKIES, payments: PAYMENTS_CONFIGURED && PAYSTACK_SECRET_KEY.startsWith("sk_live_"), email: EMAIL_CONFIGURED, bank: !!(ENV.BANK_NAME && ENV.BANK_ACCOUNT_NUMBER && ENV.BANK_ACCOUNT_NAME), origin: APP_ORIGIN || null, storage: "SQLite + private filesystem (persistent volume required)", notifications: db.prepare("SELECT type,subject,body,created FROM notifications ORDER BY rowid DESC LIMIT 30").all() });
  return reply(405, { error: "Method not allowed." });
}

/* ---------------- API router ---------------- */
async function handleAPI(req, res, pathname) {
  const method = req.method;
  let m;

  if (method === "OPTIONS") { res.writeHead(204, corsHeaders()); return res.end(); }

  /* ---------- Public: bootstrap ---------- */
  if (method === "GET" && pathname === "/api/bootstrap") {
    const me = getMember(req);
    const lessons = kvGet("lessons", []).map(l => lessonMeta(l, !!me && !!me.enrolled && l.day <= currentDayForMember(me)));
    const reached = db.prepare("SELECT COALESCE(SUM(people_reached),0) AS s FROM soul_reports").get().s;
    return json(res, 200, {
      announcements: kvGet("announcements", []).filter(x => x.date <= todayISO()).sort((a, b) => String(b.date).localeCompare(String(a.date))),
      devotionals: kvGet("devotionals", []).filter(x => x.date <= todayISO()).sort((a, b) => String(b.date).localeCompare(String(a.date))),
      prayers: kvGet("prayers", []).filter(x => x.date <= todayISO()).sort((a, b) => String(b.date).localeCompare(String(a.date))),
      lessons,
      souls: { reached, goal: SOUL_GOAL },
      schoolDays: SCHOOL_DAYS,
      feeNaira: SCHOOL_FEE_NAIRA,
      bank: ENV.BANK_NAME && ENV.BANK_ACCOUNT_NUMBER && ENV.BANK_ACCOUNT_NAME ? { name: ENV.BANK_NAME, number: ENV.BANK_ACCOUNT_NUMBER, account: ENV.BANK_ACCOUNT_NAME } : null,
      onlinePayments: PAYMENTS_CONFIGURED,
      emailRecovery: EMAIL_CONFIGURED,
      me: me ? publicMember(me) : null
    });
  }

  /* ---------- Auth ---------- */
  if (method === "POST" && pathname === "/api/auth/register") {
    if (!rateLimit(req, res, "register", 10, 600000)) return;
    const b = await readBody(req);
    const name = String(b.name || "").trim();
    const email = String(b.email || "").trim().toLowerCase();
    const phone = String(b.phone || "").trim();
    const password = String(b.password || "");
    if (name.length < 2) return json(res, 400, { error: "Please enter your full name." });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(res, 400, { error: "Please enter a valid email address." });
    if (!validPassword(password)) return json(res, 400, { error: "Use a password of 12–128 characters." });
    if (db.prepare("SELECT id FROM members WHERE email=?").get(email)) return json(res, 409, { error: "An account with this email already exists. Please sign in." });
    const salt = crypto.randomBytes(16).toString("hex");
    const id = uid("m");
    const result = db.prepare("INSERT OR IGNORE INTO members (id,name,email,phone,password_hash,salt,enrolled,enroll_date,payment_note,joined) VALUES (?,?,?,?,?,?,0,NULL,'',?)")
      .run(id, name, email, phone, await hashPassword(password, salt), salt, todayISO());
    if (!result.changes) return json(res, 409, { error: "An account with this email already exists. Please sign in." });
    createSession(res, id);
    if (EMAIL_CONFIGURED) queueVerification(db.prepare("SELECT * FROM members WHERE id=?").get(id));
    notify("member_registered", "New JNI member registered", `${name} (${email}) joined on ${todayISO()}.`);
    return json(res, 200, { me: publicMember(db.prepare("SELECT * FROM members WHERE id=?").get(id)) });
  }

  if (method === "POST" && pathname === "/api/auth/login") {
    if (!rateLimit(req, res, "login", 15, 600000)) return;
    const b = await readBody(req);
    const email = String(b.email || "").trim().toLowerCase();
    const m = db.prepare("SELECT * FROM members WHERE email=?").get(email);
    if (!await passwordMatches(m, b.password) || m.disabled)
      return json(res, 401, { error: "Invalid email or password." });
    createSession(res, m.id);
    audit(m, "auth.login");
    return json(res, 200, { me: publicMember(m) });
  }

  if (method === "POST" && pathname === "/api/auth/logout") {
    const token = parseCookies(req).jni_session;
    if (token) db.prepare("DELETE FROM sessions WHERE token=?").run(tokenHash(token));
    clearCookie(res, "jni_session");
    return json(res, 200, { ok: true });
  }

  if (method === "GET" && pathname === "/api/me") {
    const me = getMember(req);
    return json(res, 200, { me: me ? publicMember(me) : null });
  }

  /* ---------- Enrollment ---------- */
  if (method === "POST" && pathname === "/api/enroll/confirm") {
    const me = getMember(req);
    if (!me) return json(res, 401, { error: "Please sign in first." });
    if (PRODUCTION && !me.email_verified) return json(res, 403, { error: "Verify your email before requesting enrollment." });
    if (!ENV.BANK_ACCOUNT_NUMBER) return json(res, 503, { error: "Bank transfers are not configured. Please contact the ministry." });
    if (me.enrolled || me.payment_note) return json(res, 200, { ok: true });
    db.prepare("UPDATE members SET payment_note=? WHERE id=?").run("Payment claimed on " + todayISO(), me.id);
    notify("payment_claimed", "School payment confirmation", `${me.name} (${me.email}) confirmed the ₦8,000 payment. Activate enrollment in the admin dashboard.`);
    return json(res, 200, { ok: true });
  }

  /* ---------- Prayer ---------- */
  if (method === "POST" && pathname === "/api/prayer-log") {
    const me = getMember(req);
    const b = await readBody(req);
    if (!Number.isInteger(b.minutes) || b.minutes < 1 || b.minutes > 1440) return json(res, 400, { error: "Minutes must be between 1 and 1440." });
    const minutes = b.minutes;
    if (!me) return json(res, 401, { error: "Sign in to save your prayer progress." });
    const email = me.email;
    db.prepare("INSERT INTO prayer_logs (id,member_email,date,minutes,created) VALUES (?,?,?,?,?)").run(uid("pl"), email, todayISO(), minutes, new Date().toISOString());
    return json(res, 200, { ok: true, guest: !me });
  }

  if (method === "GET" && pathname === "/api/prayer-progress") {
    const me = getMember(req);
    if (!me) return json(res, 200, { streak: 0, total: 0, days: 0 });
    const email = me.email;
    const rows = db.prepare("SELECT date, SUM(minutes) AS m FROM prayer_logs WHERE member_email=? GROUP BY date ORDER BY date").all(email);
    let total = 0; const days = {};
    rows.forEach(r => { total += r.m; days[r.date] = true; });
    let streak = 0; const d = new Date();
    if (!days[todayISO()]) d.setUTCDate(d.getUTCDate() - 1);
    while (days[d.toISOString().slice(0, 10)]) { streak++; d.setUTCDate(d.getUTCDate() - 1); }
    return json(res, 200, { streak, total, days: Object.keys(days).length });
  }

  /* ---------- Soul winning ---------- */
  if (method === "POST" && pathname === "/api/soulwinning") {
    if (!rateLimit(req, res, "soul", 20, 3600000)) return;
    const b = await readBody(req);
    const rec = {
      id: uid("sw"), date: todayISO(),
      name: String(b.name || "").trim(), email: String(b.email || "").trim().toLowerCase(),
      phone: String(b.phone || "").trim(), city: String(b.city || "").trim(),
      involvement: String(b.involvement || "").trim(),
      peopleReached: Math.max(0, parseInt(b.peopleReached, 10) || 0),
      salvations: Math.max(0, parseInt(b.salvations, 10) || 0),
      followUps: Math.max(0, parseInt(b.followUps, 10) || 0),
      testimony: String(b.testimony || "").trim().slice(0, 3000)
    };
    if (rec.name.length < 2 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rec.email) || !rec.involvement)
      return json(res, 400, { error: "Please fill in your name, a valid email and how you want to be involved." });
    db.prepare("INSERT INTO soul_reports (id,date,name,email,phone,city,involvement,people_reached,salvations,follow_ups,testimony) VALUES (?,?,?,?,?,?,?,?,?,?,?)")
      .run(rec.id, rec.date, rec.name, rec.email, rec.phone, rec.city, rec.involvement, rec.peopleReached, rec.salvations, rec.followUps, rec.testimony);
    const reporter = getMember(req);
    if (reporter) db.prepare("UPDATE soul_reports SET member_id=?,email=?,name=? WHERE id=?").run(reporter.id, reporter.email, reporter.name, rec.id);
    notify("soul_report", "New soul-winning report", `${rec.name} reached ${rec.peopleReached}, ${rec.salvations} saved, ${rec.followUps} follow-ups.`);
    const reached = db.prepare("SELECT COALESCE(SUM(people_reached),0) AS s FROM soul_reports").get().s;
    return json(res, 200, { ok: true, souls: { reached, goal: SOUL_GOAL } });
  }

  /* ---------- Lesson files (gated) ---------- */
  const fileMatch = pathname.match(/^\/api\/lessons\/(\d+)\/file$/);
  if (method === "GET" && fileMatch) {
    const me = getMember(req);
    if (!me) return json(res, 401, { error: "Sign in to access school materials." });
    if (!me.enrolled) return json(res, 403, { error: "Complete your enrollment to access school materials." });
    const day = parseInt(fileMatch[1], 10);
    if (day > currentDayForMember(me)) return json(res, 403, { error: "This day is not unlocked yet." });
    const lesson = kvGet("lessons", []).filter(l => l.day === day)[0];
    if (!lesson || !lesson.fileKey) return json(res, 404, { error: "No file attached to this day yet." });
    res.writeHead(200, {
      "Content-Type": "application/octet-stream",
      "Content-Disposition": `attachment; filename="${(lesson.fileName || ("Day-" + day)).replace(/[^a-zA-Z0-9_. -]/g, "_")}"`,
      ...corsHeaders()
    });
    const stream = fs.createReadStream(path.join(STORAGE_PATH, lesson.fileKey));
    stream.on("error", () => res.destroy());
    res.on("close", () => stream.destroy());
    return stream.pipe(res);
  }

  /* ---------- Payments (Paystack) ---------- */
  if (method === "GET" && pathname === "/api/payments/config") {
    return json(res, 200, {
      configured: PAYMENTS_CONFIGURED,
      mock: PAYSTACK_MOCK,
      publicKey: PAYMENTS_CONFIGURED ? PAYSTACK_PUBLIC_KEY : "",
      amountKobo: SCHOOL_FEE_NAIRA * 100,
      feeNaira: SCHOOL_FEE_NAIRA,
      currency: "NGN"
    });
  }

  if (method === "POST" && pathname === "/api/payments/initialize") {
    if (!rateLimit(req, res, "payinit", 20, 3600000)) return;
    const me = getMember(req);
    if (!me) return json(res, 401, { error: "Please sign in first." });
    if (PRODUCTION && !me.email_verified) return json(res, 403, { error: "Verify your email in your member area before paying for enrollment." });
    if (me.enrolled) return json(res, 400, { error: "You are already enrolled in the school." });
    if (!PAYMENTS_CONFIGURED && !PAYSTACK_MOCK) return json(res, 503, { error: "Online payment is not configured yet — please use the bank transfer option below." });
    const reference = "JNI-" + Date.now().toString(36).toUpperCase() + "-" + crypto.randomBytes(4).toString("hex").toUpperCase();
    const id = uid("pay");
    db.prepare("INSERT INTO payments (id,reference,member_id,email,amount,currency,status,channel,paid_at,created) VALUES (?,?,?,?,?, 'NGN','pending','',NULL,?)")
      .run(id, reference, me.id, me.email, SCHOOL_FEE_NAIRA * 100, new Date().toISOString());
    return json(res, 200, { reference, amountKobo: SCHOOL_FEE_NAIRA * 100, currency: "NGN", email: me.email, publicKey: PAYSTACK_PUBLIC_KEY, mock: PAYSTACK_MOCK });
  }

  if (method === "POST" && pathname === "/api/payments/verify") {
    const me = getMember(req);
    if (!me) return json(res, 401, { error: "Please sign in first." });
    const b = await readBody(req);
    const ref = String(b.reference || "").trim();
    const pay = db.prepare("SELECT * FROM payments WHERE reference=?").get(ref);
    if (!pay) return json(res, 404, { error: "Payment reference not found." });
    if (pay.member_id !== me.id && !isAdmin(req)) return json(res, 403, { error: "This payment does not belong to your account." });
    if (pay.status === "success") return json(res, 200, { ok: true, enrolled: true, already: true });

    if (PAYSTACK_MOCK) {
      markPaid(pay, "mock", new Date().toISOString());
      return json(res, 200, { ok: true, enrolled: true, mock: true });
    }
    if (!PAYMENTS_CONFIGURED) return json(res, 503, { error: "Payment gateway not configured." });

    let body;
    try {
      const resp = await fetch("https://api.paystack.co/transaction/verify/" + encodeURIComponent(ref), {
        headers: { Authorization: "Bearer " + PAYSTACK_SECRET_KEY },
        signal: AbortSignal.timeout(15000)
      });
      body = await resp.json();
    } catch (e) {
      return json(res, 502, { error: "Could not reach Paystack to verify. Your payment is safe — please retry in a moment." });
    }
    const d = body && body.data;
    const ok = body && body.status === true && d && d.status === "success" && d.amount === pay.amount && d.currency === "NGN" && d.reference === pay.reference;
    if (!ok) return json(res, 402, { error: "Payment not confirmed by Paystack yet. If you were charged, it will reflect automatically shortly." });
    markPaid(pay, d.channel || "card", d.paid_at || new Date().toISOString());
    return json(res, 200, { ok: true, enrolled: true });
  }

  /* Paystack webhook — set this URL in your Paystack dashboard:
     https://yourdomain.com/api/payments/webhook  */
  if (method === "POST" && pathname === "/api/payments/webhook") {
    const raw = await readRawBody(req);
    if (PAYMENTS_CONFIGURED) {
      const sig = crypto.createHmac("sha512", PAYSTACK_SECRET_KEY).update(raw).digest("hex");
      if (!equal(sig, String(req.headers["x-paystack-signature"] || ""))) return json(res, 401, { error: "Invalid signature." });
    } else if (!PAYSTACK_MOCK) {
      return json(res, 503, { error: "Not configured." });
    }
    let event;
    try { event = JSON.parse(raw); } catch (e) { return json(res, 400, { error: "Bad payload." }); }
    if (event && event.event === "charge.success" && event.data && event.data.reference) {
      const pay = db.prepare("SELECT * FROM payments WHERE reference=?").get(String(event.data.reference));
      if (pay && event.data.amount === pay.amount && event.data.currency === "NGN") markPaid(pay, event.data.channel || "card", event.data.paid_at);
    }
    return json(res, 200, { ok: true });
  }

  /* ---------- Admin ---------- */
  const actor = getMember(req);
  if (pathname.startsWith("/api/admin/")) {
    if (!actor) return json(res, 401, { error: "Please sign in with your staff account." });
    if (!["editor", "admin", "owner"].includes(actor.role)) return json(res, 403, { error: "Staff access is required." });
    const section = pathname.slice("/api/admin/".length).split("/")[0];
    const content = ["data", "announcement", "devotional", "prayer", "lesson", "logout"];
    if (actor.role === "editor" && !content.includes(section)) return json(res, 403, { error: "Administrators only." });
    if (["export", "roles", "audit", "status"].includes(section) && actor.role !== "owner") return json(res, 403, { error: "Owner access is required." });
    if (method !== "GET") audit(actor, method + " " + pathname);
  }

  if (method === "GET" && pathname === "/api/admin/data") {
    const reached = db.prepare("SELECT COALESCE(SUM(people_reached),0) AS s FROM soul_reports").get().s;
    const saved = db.prepare("SELECT COALESCE(SUM(salvations),0) AS s FROM soul_reports").get().s;
    return json(res, 200, {
      me: publicMember(actor),
      announcements: kvGet("announcements", []),
      devotionals: kvGet("devotionals", []),
      prayers: kvGet("prayers", []),
      lessons: kvGet("lessons", []).map(l => lessonMeta(l)),
      members: actor.role === "editor" ? [] : db.prepare("SELECT * FROM members ORDER BY joined DESC").all().map(publicMember),
      souls: { reports: (actor.role === "editor" ? [] : db.prepare("SELECT * FROM soul_reports ORDER BY date DESC, rowid DESC").all()).map(r => ({ id: r.id, date: r.date, name: r.name, email: r.email, phone: r.phone, city: r.city, involvement: r.involvement, peopleReached: r.people_reached, salvations: r.salvations, followUps: r.follow_ups, testimony: r.testimony })), reached, saved },
      payments: actor.role === "editor" ? [] : db.prepare("SELECT p.*, m.name AS member_name FROM payments p LEFT JOIN members m ON m.id=p.member_id ORDER BY p.created DESC").all(),
      stats: { members: db.prepare("SELECT COUNT(*) c FROM members").get().c, enrolled: db.prepare("SELECT COUNT(*) c FROM members WHERE enrolled=1").get().c, notifications: db.prepare("SELECT COUNT(*) c FROM notifications").get().c, revenue: db.prepare("SELECT COALESCE(SUM(amount),0) s FROM payments WHERE status='success'").get().s }
    });
  }

  if (method === "POST" && pathname === "/api/admin/announcement") {
    const b = await readBody(req);
    if (!String(b.text || "").trim()) return json(res, 400, { error: "Announcement text is required." });
    const list = kvGet("announcements", []).filter(a => a.id !== b.id);
    list.unshift({ id: b.id || uid("a"), date: b.date || todayISO(), text: String(b.text || "").trim().slice(0, 1000) });
    kvSet("announcements", list); return json(res, 200, { ok: true });
  }
  if (method === "DELETE" && (m = pathname.match(/^\/api\/admin\/announcement\/(.+)$/))) {
    kvSet("announcements", kvGet("announcements", []).filter(a => a.id !== m[1])); return json(res, 200, { ok: true });
  }

  if (method === "POST" && pathname === "/api/admin/devotional") {
    const b = await readBody(req);
    for (const f of ["date", "topic", "scripture", "teaching", "affirmation", "understanding", "prayer"])
      if (!b[f] || !String(b[f]).trim()) return json(res, 400, { error: "Missing field: " + f });
    const list = kvGet("devotionals", []).filter(d => d.date !== b.date);
    list.push({ id: uid("d"), date: b.date, topic: b.topic.trim(), scripture: b.scripture.trim(), teaching: b.teaching.trim(), affirmation: b.affirmation.trim(), understanding: b.understanding.trim(), prayer: b.prayer.trim() });
    kvSet("devotionals", list); return json(res, 200, { ok: true });
  }
  if (method === "DELETE" && (m = pathname.match(/^\/api\/admin\/devotional\/(.+)$/))) {
    kvSet("devotionals", kvGet("devotionals", []).filter(d => d.id !== m[1])); return json(res, 200, { ok: true });
  }

  if (method === "POST" && pathname === "/api/admin/prayer") {
    const b = await readBody(req);
    if (!b.date || !b.title || !Array.isArray(b.points) || !b.points.length) return json(res, 400, { error: "Date, title and at least one prayer point are required." });
    const list = kvGet("prayers", []).filter(p => p.date !== b.date);
    list.push({
      id: uid("p"), date: b.date, title: String(b.title).trim(), instructions: String(b.instructions || "").trim(),
      points: b.points.slice(0, 100).map(s => String(s).trim().slice(0, 5000)).filter(Boolean),
      sessions: Array.isArray(b.sessions) ? b.sessions.slice(0, 30).map(s => String(s).trim().slice(0, 300)).filter(Boolean) : [],
      links: Array.isArray(b.links) ? b.links.filter(l => l && typeof l.label === "string" && typeof l.url === "string" && /^https?:\/\//i.test(l.url)).map(l => ({ label: l.label.slice(0, 200), url: l.url.slice(0, 2000) })) : []
    });
    kvSet("prayers", list); return json(res, 200, { ok: true });
  }
  if (method === "DELETE" && (m = pathname.match(/^\/api\/admin\/prayer\/(.+)$/))) {
    kvSet("prayers", kvGet("prayers", []).filter(p => p.id !== m[1])); return json(res, 200, { ok: true });
  }

  if (method === "POST" && pathname === "/api/admin/lesson") {
    const b = await readBody(req);
    const day = parseInt(b.day, 10);
    if (!(day >= 1 && day <= SCHOOL_DAYS)) return json(res, 400, { error: "Day must be between 1 and 120." });
    if (!b.title || !String(b.title).trim()) return json(res, 400, { error: "Title is required." });
    const list = kvGet("lessons", []).filter(l => l.day !== day);
    const existing = kvGet("lessons", []).filter(l => l.day === day)[0];
    list.push({
      day, title: b.title.trim(), desc: String(b.desc || "").trim(),
      fileKey: b.fileData ? storeLessonFile(b.fileData, b.fileName) : (existing ? existing.fileKey : ""),
      fileName: b.fileName !== undefined ? b.fileName : (existing ? existing.fileName : "")
    });
    kvSet("lessons", list); return json(res, 200, { ok: true });
  }
  if (method === "DELETE" && (m = pathname.match(/^\/api\/admin\/lesson\/(\d+)$/))) {
    kvSet("lessons", kvGet("lessons", []).filter(l => l.day !== parseInt(m[1], 10))); return json(res, 200, { ok: true });
  }

  if (method === "POST" && pathname === "/api/admin/member/toggle-enroll") {
    const b = await readBody(req);
    const mem = db.prepare("SELECT * FROM members WHERE id=?").get(b.id);
    if (!mem) return json(res, 404, { error: "Member not found." });
    if (["owner", "admin"].includes(mem.role) && actor.role !== "owner") return json(res, 403, { error: "Only the owner can manage administrators." });
    const en = mem.enrolled ? 0 : 1;
    db.prepare("UPDATE members SET enrolled=?, enroll_date=?, payment_note='' WHERE id=?").run(en, en ? todayISO() : null, mem.id);
    audit(actor, en ? "enrollment.activated" : "enrollment.removed", mem.email);
    return json(res, 200, { ok: true, enrolled: !!en });
  }
  if (method === "DELETE" && (m = pathname.match(/^\/api\/admin\/member\/(.+)$/))) {
    const target = db.prepare("SELECT * FROM members WHERE id=?").get(m[1]);
    if (!target) return json(res, 404, { error: "Member not found." });
    if (target.role === "owner" || target.id === actor.id || (target.role !== "member" && actor.role !== "owner")) return json(res, 403, { error: "This account cannot be deleted." });
    if (db.prepare("SELECT id FROM payments WHERE member_id=? LIMIT 1").get(target.id)) return json(res, 409, { error: "This member has payment records. Suspend the account instead to retain the financial audit trail." });
    db.prepare("DELETE FROM prayer_logs WHERE member_email=?").run(target.email);
    db.prepare("DELETE FROM account_tokens WHERE member_id=?").run(target.id);
    db.prepare("DELETE FROM verification_tokens WHERE member_id=?").run(target.id);
    db.prepare("DELETE FROM lesson_progress WHERE member_id=?").run(target.id);
    db.prepare("DELETE FROM members WHERE id=?").run(m[1]);
    db.prepare("DELETE FROM sessions WHERE member_id=?").run(m[1]);
    return json(res, 200, { ok: true });
  }

  if (method === "DELETE" && (m = pathname.match(/^\/api\/admin\/soul\/(.+)$/))) {
    db.prepare("DELETE FROM soul_reports WHERE id=?").run(m[1]); return json(res, 200, { ok: true });
  }

  if (method === "GET" && pathname === "/api/admin/export") {
    // Online SQLite snapshot plus precisely the immutable files referenced by that snapshot.
    const stage = path.join(path.dirname(DB_PATH), "backup-" + crypto.randomBytes(12).toString("hex"));
    const archive = stage + ".tar.gz";
    fs.mkdirSync(stage, { mode: 0o700 });
    try {
      await backup(db, path.join(stage, "jni.db"));
      const snapshot = new DatabaseSync(path.join(stage, "jni.db"), { readOnly: true });
      let lessons;
      try { lessons = JSON.parse(snapshot.prepare("SELECT value FROM kv WHERE key='lessons'").get().value); }
      finally { snapshot.close(); }
      fs.mkdirSync(path.join(stage, "files"), { mode: 0o700 });
      for (const l of lessons) if (l.fileKey && /^[a-f0-9]{48}$/.test(l.fileKey)) await fs.promises.copyFile(path.join(STORAGE_PATH, l.fileKey), path.join(stage, "files", l.fileKey));
      await execFile("tar", ["-czf", archive, "-C", stage, "jni.db", "files"]);
      audit(actor, "backup.download");
      res.writeHead(200, { "Content-Type": "application/gzip", "Content-Disposition": `attachment; filename="jni-backup-${todayISO()}.tar.gz"`, "Cache-Control": "no-store" });
      const stream = fs.createReadStream(archive);
      res.on("close", () => { stream.destroy(); fs.rm(archive, { force: true }, () => {}); });
      stream.on("error", () => res.destroy());
      stream.pipe(res);
    } catch (err) { fs.rmSync(archive, { force: true }); throw err; }
    finally { fs.rmSync(stage, { recursive: true, force: true }); }
    return;
  }

  if (method === "POST" && pathname === "/api/admin/logout") {
    const token = parseCookies(req).jni_session;
    if (token) db.prepare("DELETE FROM sessions WHERE token=?").run(tokenHash(token));
    clearCookie(res, "jni_session");
    return json(res, 200, { ok: true });
  }

  return json(res, 404, { error: "Not found." });
}

/* ---------------- Static file server ---------------- */
const MIME = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "application/javascript", ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg", ".svg": "image/svg+xml", ".ico": "image/x-icon", ".woff2": "font/woff2" };
function serveStatic(req, res, pathname) {
  const root = __dirname;
  let file = path.normalize(path.join(root, pathname === "/" ? "index.html" : pathname));
  if (!file.startsWith(root + path.sep) || !(/^\/(?:index|about|school|prayer|devotional|soulwinning|login|member|admin)(?:\.html)?$/.test(pathname) || pathname === "/" || /^\/assets\/(?:css|js|images)\/[a-zA-Z0-9_.-]+$/.test(pathname))) { res.writeHead(403); return res.end("Forbidden"); }
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    // SPA-style fallback: try .html, else 404 page
    if (fs.existsSync(file + ".html")) file += ".html";
    else { res.writeHead(404, { "Content-Type": "text/html" }); return res.end("<h1>404</h1><p><a href='/'>Back to KHAH-RAH</a></p>"); }
  }
  const ext = path.extname(file).toLowerCase();
  res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream", "Cache-Control": ext === ".html" ? "no-cache" : "public, max-age=3600" });
  const stream = fs.createReadStream(file);
  stream.on("error", () => res.destroy());
  res.on("close", () => stream.destroy());
  stream.pipe(res);
}

/* ---------------- Server ---------------- */
const server = http.createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self' https://js.paystack.co; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self' https://*.paystack.co https://*.paystack.com; frame-src https://*.paystack.co https://*.paystack.com; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'");
  if (PRODUCTION) res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  try {
    const pathname = decodeURIComponent((req.url || "/").split("?")[0]);
    if (pathname.startsWith("/api/")) {
      if (!rateLimit(req, res, "all", 600, 60000)) return;
      if (["POST", "PUT", "PATCH", "DELETE"].includes(req.method) && pathname !== "/api/payments/webhook") {
        const allowed = APP_ORIGIN || "http://" + req.headers.host;
        if (req.headers.origin !== allowed && !(ENV.NODE_ENV === "test" && !req.headers.origin)) return json(res, 403, { error: "Request origin not allowed." });
        if (req.headers["sec-fetch-site"] === "cross-site") return json(res, 403, { error: "Cross-site requests are not allowed." });
        if (req.method === "POST" && !(req.headers["content-type"] || "").startsWith("application/json")) return json(res, 415, { error: "Use application/json." });
      }
      if (await handleAccountAPI(req, res, pathname)) return;
    }
    if (pathname.startsWith("/api/")) return await handleAPI(req, res, pathname);
    return serveStatic(req, res, pathname);
  } catch (err) {
    console.error("Error:", err.message);
    if (!res.headersSent) json(res, err instanceof URIError ? 400 : err.message === "Payload too large" ? 413 : /Invalid (JSON|request fields|upload)/.test(err.message) ? 400 : 500, { error: /^(Invalid |Payload too large)/.test(err.message) ? err.message : "An unexpected server error occurred. Please retry." });
  }
});
server.requestTimeout = 30000;
server.headersTimeout = 15000;
bootstrapOwner().then(() => server.listen(PORT, HOST, () => {
  console.log(`JNI listening on ${HOST}:${PORT}`);
  console.log(`Payments: ${PAYMENTS_CONFIGURED ? "Paystack configured" : "Not configured"}; email recovery: ${ENV.RESEND_API_KEY ? "configured" : "not configured"}`);
})).catch(err => { console.error(err.message); db.close(); process.exitCode = 1; });
for (const signal of ["SIGTERM", "SIGINT"]) process.on(signal, () => server.close(() => { db.close(); process.exit(0); }));
