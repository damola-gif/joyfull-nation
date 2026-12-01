# KHAH-RAH — Joyful Nation International

JNI’s original ministry website, with a same-origin Node.js API, individual member/staff accounts, SQLite persistence and private lesson storage. The original customer logo and purple/gold design are preserved.

## Status and requirements

The application is implemented and has automated API and desktop/mobile browser coverage. A sandbox preview is **not** a production deployment or a durable backup. Live email delivery and real-money checkout require your credentials and must be tested with your provider accounts before launch.

- Node.js **24 LTS recommended** (minimum 22.13; Node 22 reports experimental SQLite warnings).
- `tar` available on the server for complete backup downloads (included in the Docker base image).
- A single persistent Node instance, HTTPS, and a mounted persistent `storage/` directory.
- Verified sending domain and Resend credentials for production email verification/recovery.
- Paystack account and keys for online checkout, or real bank details for manual transfers.
- This is not a static-only or Cloudflare Pages application. Do not deploy the HTML alone: authentication, payments and downloads require `server.js`.

## Local development

```sh
npm ci
cp .env.example .env
# Set OWNER_EMAIL and a unique OWNER_PASSWORD (12–128 characters).
# APP_ORIGIN must match the browser URL exactly (default http://localhost:3000).
npm start
```

Open `http://localhost:3000`. The first run provisions exactly one owner from the environment. There is no default admin passcode. Once provisioned, remove `OWNER_PASSWORD` from the environment and change the password in the member area. Existing owners are never overwritten by environment changes.

Register regular accounts at `/login.html?mode=register`. Members land in `/member.html`; staff land in `/admin.html`. The owner assigns staff roles after those users register. In production, staff must verify their email before promotion.

## Roles (enforced by the API)

| Role | Permissions |
| --- | --- |
| Member | Own profile, password, enrollment, prayer logs, receipts, outreach history, unlocked lesson downloads and completion |
| Editor | Member features plus publishing/editing/deleting announcements, devotionals, prayer guides and lesson materials; no private member/payment/report records |
| Administrator | Editor tools plus member enrollment, member management, payment records and outreach reports |
| Owner | All features plus password-confirmed staff-role changes, suspension, audit history, configuration readiness and full backups |

Public registration ignores submitted roles and enrollment status. The owner cannot be deleted, suspended or demoted through the website. Role changes and suspension revoke the target’s sessions. Administrators cannot delete staff accounts or change another administrator’s enrollment. Member accounts with payment records must be suspended instead of deleted, preserving the financial record.

The dashboard is a UI shell; hiding a panel is not the security boundary. Every staff API checks the current database role on every request. Personal activity queries are scoped to the signed-in account.

## Authentication and email

- Passwords: independently salted asynchronous scrypt hashes; 12–128 character new passwords.
- Sessions: random opaque tokens, only token hashes in SQLite, HttpOnly/SameSite cookies, 30-day **server-side** expiration. Production cookies are Secure.
- Profile changes cannot alter account email or privileges. Email changes require a separately verified workflow and are intentionally not exposed as a blind text update.
- Password changes rotate the session and revoke all other sessions and outstanding reset links.
- Verification links expire after 24 hours; reset links after 30 minutes. Both are hashed, single-use tokens sent through Resend. Links put tokens in the URL fragment, not access-log query strings.
- Successful password recovery also verifies email ownership and revokes existing sessions. It does not automatically sign in.
- No offline account/password storage, shared admin passcodes, client-side authentication fallback or simulated payment success.
- Recovery requests return a generic acknowledgement whether an active email exists. Delivery errors are logged without credentials or reset tokens. A resend action is available in the member area.
- Rate limits cover login, signup, recovery, token verification, role reauthentication, payments and reports. Cookie-session writes require the canonical Origin and JSON; the signed Paystack webhook is treated separately.

In development/preview without email configuration, signup still works, the member area displays an explicit unverified/configuration notice, and recovery/resend actions report that delivery is unavailable. **Production startup refuses to run without the email settings**, and production enrollment payments require a verified email.

## Payments and enrollment

Configure `PAYSTACK_PUBLIC_KEY`, `PAYSTACK_SECRET_KEY` and `SCHOOL_FEE_NAIRA` (default 8000). Use matching test/test keys for provider testing, live/live for real money. Set this webhook in Paystack:

```
https://your-domain.org/api/payments/webhook
```

The server creates the payment reference and expected amount. A browser callback alone never activates enrollment. Verification checks the gateway status, reference, amount and currency; webhooks check the raw-body HMAC signature, amount and currency. Duplicate successful notifications are idempotent. Members can only verify their own references.

Manual transfer details appear only when `BANK_NAME`, `BANK_ACCOUNT_NUMBER` and `BANK_ACCOUNT_NAME` are set. A member’s “I have paid” action is only a verification request: an administrator must independently confirm receipt, then activate enrollment. Administrators may also grant an approved scholarship without recording a fictitious online payment. Manual payments do not appear as Paystack receipts.

Without configured payment options, the site clearly reports that enrollment assistance is needed. It never displays dummy bank details or silently grants paid access. Production refuses `PAYSTACK_MOCK_MODE=1`.

The school supports 120 daily unlocks from enrollment date (UTC). Only the starter orientation is supplied: the ministry must upload its actual curriculum. Completion is saved per account; downloading notes does not automatically mark a lesson complete. Future lesson descriptions and files are not sent to locked accounts.

## Storage and backups

Default layout (private; never served by the static handler):

```
storage/
  jni.db          # SQLite, WAL enabled
  jni.db-wal
  jni.db-shm
  files/          # opaque immutable lesson files
```

Set `DB_PATH` / `STORAGE_PATH` to paths inside the application directory. Mount the **entire** `storage/` directory on durable storage, not only the database. PDFs, PPT/PPTX, DOC/DOCX and TXT uploads are capped at 5 MB; files are served as attachments, only after server-side enrollment/day checks. No public upload URL is exposed. Old base64 lessons are migrated into private files on startup.

Owner → Settings & Data → **Download full backup** creates an online SQLite snapshot plus the exact lesson files referenced by that snapshot in a `.tar.gz` archive. The tests extract the archive, validate SQLite integrity and read a restored lesson. The archive contains private information and password hashes; encrypt backups at rest and restrict access. Schedule off-server encrypted backups and monitor disk space. Old replaced files are intentionally retained on the server rather than deleting files that an in-flight snapshot could reference; arrange offline retention/cleanup as storage grows.

### Restore (offline, trusted archive only)

1. Download and securely retain a fresh backup of the current installation.
2. Stop the Node process/container completely.
3. Extract the trusted backup into a staging directory and check `jni.db` plus `files/`. Do not extract untrusted archives as the server user.
4. Move the existing database, WAL/SHM and files directory aside together. Restore `jni.db` and `files/` to the configured paths; set ownership to the application’s OS user. Do not retain WAL/SHM files from a different database.
5. Restart, check `/api/health`, sign in and download an enrolled member’s lesson. Revoke restored sessions if the snapshot is old (delete `sessions`, `account_tokens` and `verification_tokens` with the service stopped).
6. Keep the original directory until the restore has been verified.

There is deliberately no destructive reset or credential-bearing JSON import endpoint in the web dashboard. Restores are operational tasks, not public browser uploads.

## Production deployment

The supplied Dockerfile runs as a non-root user and includes a health check. Example:

```sh
docker build -t jni-platform .
docker volume create jni-storage
docker run -d --name jni --restart unless-stopped \
  --env-file .env -e NODE_ENV=production \
  -v jni-storage:/app/storage -p 127.0.0.1:3000:3000 jni-platform
```

Before starting production, configure `.env`/the host’s secret manager:

- `NODE_ENV=production`
- `APP_ORIGIN=https://your-real-domain.org` (no path or trailing slash)
- Real owner email and bootstrap password on a fresh database; remove bootstrap password afterward.
- `RESEND_API_KEY` and `MAIL_FROM` with a verified Resend sending domain. Actually deliver and use both verification and reset emails before launch.
- Matching Paystack keys and webhook, and/or verified bank details.
- Persistent volume, encrypted backups, disk monitoring and a process restart policy.

Place Caddy/Nginx/your host’s managed HTTPS reverse proxy in front. Forward requests and cookies to the Node server and allow upload bodies of at least 8 MB. The Node service should be private to that proxy. Set `TRUST_PROXY_HOPS=1` **only** if the service is reachable solely through one trusted proxy that appends/sanitizes `X-Forwarded-For`; otherwise leave it 0. Never trust forwarding headers from an openly reachable backend. Adjust only for your verified proxy topology. A load-balanced multi-instance deployment needs a shared database/file store and distributed rate limiter; this SQLite/filesystem edition is intentionally single-instance.

The owner’s Settings panel reports configuration readiness; it is not a live provider credential check. Perform a small live transaction, signed webhook delivery check, refund test through Paystack, verification/reset email delivery test, full restore drill and permission review before admitting real users. The current automated payment tests use signed test fixtures, not live charges. The Docker image recipe is supplied; it was not built in the sandbox if Docker is unavailable.

Operational/privacy decisions still belong to the ministry: use only authorized content, publish the applicable privacy/retention/contact policies, set retention for prayer/outreach records, and obtain any required payment and communications consent. MFA and automatic malicious-document scanning are not implemented; restrict staff grants to trusted people and use host/network controls where required.

## Configuration reference

See `.env.example`. Sensitive settings, databases, uploaded files, test artifacts and credentials are excluded from git and the Docker build context. The static handler serves only named website pages and assets, never the workspace root. Responses include CSP, frame blocking, nosniff and referrer headers; production adds HSTS. API responses are not cached.

Optional `WEBHOOK_URL` sends member/payment/report notifications to your trusted integration. That integration receives personal information; do not configure an untrusted service.

If migrating the original upload, set `DB_PATH` to your old database location once (within the app directory), back it up first, and configure a unique owner email. Schema updates are additive; legacy shared admin sessions/passcodes are discarded, and old member sessions must sign in again. Existing passwords remain usable, but replacements must meet the new length policy. Legacy member identities are not automatically promoted to owner. Old guest prayer logs and unassociated outreach records remain staff-visible historical data rather than being assigned to arbitrary member emails.

## Validation

```sh
npm ci
npm run check
npm test
npx playwright install --with-deps chromium
npm run test:browser
```

API tests start an isolated server/database under `.test-data/` and cover role boundaries, session expiry/revocation, email token use/expiry, input validation, private storage, enrollment/day gating, progress isolation, signed payment webhooks, backup restore and persistence across restart. Browser tests exercise registration, profile changes, prayer/outreach, owner role management, enrollment, content uploads/editing, audit, backups, editor separation, downloads, completion and mobile layouts. Test accounts never modify the preview database. `tests/ci.workflow.yml` is a ready-to-activate GitHub Actions template. The connected GitHub App did not have `workflows` permission, so the template is not active: a repository administrator must copy it to `.github/workflows/ci.yml` with an appropriately authorized account to run checks automatically on pushes/PRs.

## Structure

- `server.js` — API, database migrations, authentication, RBAC, payments and allowlisted static serving.
- `*.html`, `assets/css/style.css` — original site and expanded account/staff views.
- `assets/js/api.js` — same-origin fetch/download layer, no offline credential fallback.
- `assets/js/main.js`, `assets/js/admin.js` — public/member flows and role-aware staff UI.
- `tests/` — isolated API and real-browser journeys.
- `Dockerfile` — production runtime recipe.
