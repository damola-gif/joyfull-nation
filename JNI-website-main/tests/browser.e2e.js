"use strict";
// Real browser coverage against an isolated database; never mutates the preview.
const fs = require("node:fs");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const assert = require("node:assert/strict");
const ROOT = path.resolve(__dirname, "..");
const DATA = path.join(ROOT, ".test-data", "browser");
const CACHE = path.join(ROOT, "node_modules", ".cache", "ms-playwright");
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && fs.existsSync(CACHE)) process.env.PLAYWRIGHT_BROWSERS_PATH = CACHE;
const { chromium, expect } = require("@playwright/test");
const BASE = "http://127.0.0.1:3102";
const PASSWORD = "Browser-test-passphrase!";
const OWNER_PASSWORD = "Browser-owner-passphrase!";
let child, browser, page, logs = "";

(async () => {
  fs.rmSync(DATA, { recursive: true, force: true });
  fs.mkdirSync(path.join(DATA, "temp"), { recursive: true });
  fs.mkdirSync(path.join(ROOT, "test-results"), { recursive: true });
  child = spawn(process.execPath, ["server.js"], { cwd: ROOT, env: { ...process.env, NODE_ENV: "test", PORT: "3102", HOST: "127.0.0.1", APP_ORIGIN: BASE, SECURE_COOKIES: "0", OWNER_EMAIL: "owner@browser.local", OWNER_PASSWORD, DB_PATH: ".test-data/browser/jni.db", STORAGE_PATH: ".test-data/browser/files", PAYSTACK_PUBLIC_KEY: "", PAYSTACK_SECRET_KEY: "", RESEND_API_KEY: "", MAIL_FROM: "", WEBHOOK_URL: "", BANK_NAME: "", BANK_ACCOUNT_NUMBER: "", BANK_ACCOUNT_NAME: "" }, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout.on("data", d => { logs += d; }); child.stderr.on("data", d => { logs += d; });
  let ready = false;
  for (let i = 0; i < 100; i++) {
    try { ready = (await fetch(BASE + "/api/health")).ok; } catch {}
    if (ready) break;
    if (child.exitCode !== null) throw new Error(logs);
    await new Promise(r => setTimeout(r, 50));
  }
  assert.ok(ready, logs);
  process.env.TMPDIR = path.join(DATA, "temp");
  browser = await chromium.launch({ headless: true, env: { ...process.env, TMPDIR: path.join(DATA, "temp") } });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, acceptDownloads: true });
  page = await context.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("dialog", d => d.accept());
  await page.goto(BASE); await expect(page.locator(".brand-logo").first()).toBeVisible();
  await page.screenshot({ path: "test-results/home-desktop.png", fullPage: true });
  console.log("PASS: homepage renders original brand artwork");

  await page.goto(BASE + "/login.html?mode=register");
  const registration = page.locator("#form-register");
  await registration.locator('[name="name"]').fill("Browser Member");
  await registration.locator('[name="email"]').fill("member@browser.local");
  await registration.locator('[name="password"]').fill(PASSWORD);
  await registration.locator('[name="confirmPassword"]').fill("Different-passphrase!");
  await registration.getByRole("button", { name: "Create my account" }).click();
  await expect(page.locator("#reg-error")).toContainText("do not match");
  await registration.locator('[name="confirmPassword"]').fill(PASSWORD);
  await registration.getByRole("button", { name: "Create my account" }).click();
  await page.waitForURL("**/member.html");
  await expect(page.locator("#member-name")).toHaveText("Browser");
  await expect(page.locator("#member-role")).toHaveText("member");
  await page.locator('#profile-form [name="name"]').fill("Browser Updated");
  await page.locator("#profile-form").getByRole("button", { name: "Save profile" }).click();
  await expect(page.locator("#profile-message")).toContainText("saved");
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.screenshot({ path: "test-results/member-desktop.png", fullPage: true });
  console.log("PASS: registration, confirmation and persistent profile editing");

  await page.goto(BASE + "/school.html");
  await expect(page.locator("#school-cta")).toContainText("not available");
  await expect(page.locator("#pay-online")).toHaveCount(0);
  await page.locator('.day-cell[data-day="1"]').click();
  await expect(page.locator("#day-detail")).toContainText("locked");
  await page.goto(BASE + "/prayer.html");
  await page.locator("#timer-start").click(); await page.waitForTimeout(1000); await page.locator("#timer-stop").click();
  await expect(page.locator("#prayer-progress")).toContainText("1");
  await page.goto(BASE + "/soulwinning.html");
  const report = page.locator("#sw-form");
  await expect(report.locator('[name="name"]')).toHaveValue("Browser Updated");
  await report.locator('[name="involvement"]').selectOption({ index: 1 });
  await report.locator('[name="peopleReached"]').fill("3");
  await report.locator('[name="salvations"]').fill("1");
  await report.locator('[name="followUps"]').fill("1");
  await page.locator("#sw-submit").click(); await expect(page.locator("#sw-success")).toBeVisible();
  console.log("PASS: locked enrollment, unavailable payment state, prayer timer and outreach submission");

  await page.goto(BASE + "/member.html"); await page.locator("#logout").click(); await page.waitForURL("**/index.html");
  await page.goto(BASE + "/login.html");
  await page.locator('#form-login [name="email"]').fill("owner@browser.local");
  await page.locator('#form-login [name="password"]').fill(OWNER_PASSWORD);
  await page.locator("#form-login").getByRole("button", { name: "Sign In", exact: true }).click();
  await page.waitForURL("**/admin.html"); await expect(page.locator("#admin-app")).toBeVisible();
  await page.locator('[data-panel="members"]').click();
  await page.locator("#member-search").fill("member@browser.local");
  await expect(page.locator("#list-members tr")).toHaveCount(1);
  await page.locator("[data-role]").click();
  await expect(page.locator("#role-dialog")).toBeVisible();
  await page.locator("#role-choice").selectOption("editor");
  await page.locator("#role-password").fill(OWNER_PASSWORD);
  await page.locator("#role-form").getByRole("button", { name: "Save role" }).click();
  await expect(page.locator("#role-dialog")).not.toBeVisible();
  await expect(page.locator("#list-members")).toContainText("editor");
  await page.locator("[data-enroll]").click(); await expect(page.locator("#list-members")).toContainText("Enrolled");
  console.log("PASS: owner sign-in, member search, role confirmation and enrollment activation");

  await page.locator('[data-panel="lessons"]').click();
  await page.locator('#f-lesson [name="title"]').fill("Browser-tested lesson");
  await page.locator('#f-lesson [name="desc"]').fill("Private notes for enrolled members.");
  await page.locator('#f-lesson [name="file"]').setInputFiles({ name: "teaching.txt", mimeType: "text/plain", buffer: Buffer.from("Browser-tested private lesson material") });
  await page.locator("#f-lesson").getByRole("button", { name: "Save material" }).click();
  await expect(page.locator("#list-lesson")).toContainText("teaching.txt");
  await page.locator('[data-edit-lesson="1"]').click();
  await expect(page.locator('#f-lesson [name="title"]')).toHaveValue("Browser-tested lesson");
  await page.locator('[data-panel="announcements"]').click();
  await page.locator('#f-ann [name="text"]').fill("A browser-tested announcement");
  await page.locator("#f-ann").getByRole("button", { name: "Publish announcement" }).click();
  await expect(page.locator("#list-ann")).toContainText("browser-tested announcement");
  await page.locator("[data-edit-ann]").first().click();
  await expect(page.locator('#f-ann [name="text"]')).toHaveValue("A browser-tested announcement");
  await page.locator('[data-panel="audit"]').click();
  await expect(page.locator("#audit-list")).toContainText("access.role-changed");
  await page.locator('[data-panel="settings"]').click();
  const downloadEvent = page.waitForEvent("download"); await page.locator("#btn-export").click();
  const backup = await downloadEvent; assert.match(backup.suggestedFilename(), /^jni-backup-.*\.tar\.gz$/);
  await expect(page.locator("#readiness-list")).toContainText("Not configured");
  await page.locator('[data-panel="overview"]').click();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
  await page.screenshot({ path: "test-results/admin-desktop.png", fullPage: true });
  console.log("PASS: lesson upload/edit, publishing/editing, owner audit and full backup download");

  await page.goto(BASE + "/member.html"); await page.locator("#logout").click(); await page.waitForURL("**/index.html");
  await page.goto(BASE + "/login.html");
  await page.locator('#form-login [name="email"]').fill("member@browser.local");
  await page.locator('#form-login [name="password"]').fill(PASSWORD);
  await page.locator("#form-login").getByRole("button", { name: "Sign In", exact: true }).click();
  await page.waitForURL("**/admin.html"); await expect(page.locator("#admin-app")).toBeVisible();
  await expect(page.locator('[data-panel="members"]')).not.toBeVisible();
  await expect(page.locator('[data-panel="payments"]')).not.toBeVisible();
  await expect(page.locator('[data-panel="audit"]')).not.toBeVisible();
  await expect(page.locator('[data-panel="lessons"]')).toBeVisible();
  await page.goto(BASE + "/school.html");
  await page.locator('.day-cell[data-day="1"]').click();
  await expect(page.locator("#day-detail")).toContainText("Browser-tested lesson");
  const materialEvent = page.waitForEvent("download"); await page.locator("#dl-lesson").click();
  const material = await materialEvent; assert.equal(material.suggestedFilename(), "teaching.txt");
  await page.locator("#complete-lesson").click(); await expect(page.locator("#complete-lesson")).toHaveText("Completed");
  await page.goto(BASE + "/member.html"); await expect(page.locator("#m-completed")).toHaveText("1");
  await expect(page.locator("#my-reports")).toContainText("3 reached");
  console.log("PASS: editor permission split, gated file download and lesson completion");

  await page.setViewportSize({ width: 390, height: 844 });
  for (const url of ["/", "/about.html", "/school.html", "/prayer.html", "/devotional.html", "/soulwinning.html", "/member.html", "/admin.html"]) {
    await page.goto(BASE + url); await page.waitForTimeout(100);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
    assert.equal(overflow, false, "Mobile overflow at " + url);
  }
  await page.screenshot({ path: "test-results/admin-mobile.png", fullPage: true });
  await page.goto(BASE + "/member.html"); await page.locator("#logout").click(); await page.waitForURL("**/index.html");
  await page.goto(BASE + "/login.html"); await page.locator("#forgot-link").click();
  await page.locator('#form-forgot [name="email"]').fill("member@browser.local");
  await page.locator("#form-forgot").getByRole("button", { name: "Send reset link" }).click();
  await expect(page.locator("#forgot-message")).toContainText("not configured");
  await page.screenshot({ path: "test-results/login-mobile.png", fullPage: true });
  assert.deepEqual(errors, [], "Browser JavaScript errors");
  console.log("PASS: mobile layouts and honest recovery-email configuration state");
  console.log("All browser journeys passed; no uncaught JavaScript errors.");
})().catch(async err => {
  console.error(err);
  if (page) await page.screenshot({ path: "test-results/browser-failure.png", fullPage: true }).catch(() => {});
  console.error("Server output:\n" + logs);
  process.exitCode = 1;
}).finally(async () => {
  if (browser) await browser.close();
  if (child && child.exitCode === null) { child.kill("SIGTERM"); await once(child, "exit"); }
  fs.rmSync(DATA, { recursive: true, force: true });
});
