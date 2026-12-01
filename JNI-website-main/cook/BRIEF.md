# Brief: KHAH-RAH (JNI) UI/UX Redesign

Target: Index the existing Joyful Nation International (KHAH-RAH) platform and redesign the UI/UX across all 9 pages in-place while preserving every live API, JS, and E2E selector connection. Stack: HTML5, CSS3, vanilla JS (`assets/js/api.js`, `main.js`, `admin.js`), Node.js (`server.js`).
References: `cook/refs/R01.jpg` (simplicity & minimalism), `cook/refs/R02.jpg` (bold play with color & vertical focal pillar), `cook/refs/R03.jpg` (stacked full-bleed color-blocked editorial layout). Match their quality in JNI's own royal-simple style.
Bar (UI rubric): layout & spacing 95, light & contrast 95, color 95, typography & components 95, detail & consistency 95.
Calibration offset: none yet.
Rules:
- Pure typography, architectural color blocks, and the original logo (`assets/images/khah-rah-original.png`) only. Zero stock/generated photography; keep original logo uncropped, unrotated, unfiltered.
- Authorized brand palette: royal purple (`#3E0F6B`, `#241540`), burnished gold (`#C9A24A`, `#DABB78`), crisp white (`#FFFFFF`), cream (`#F6F0E6`), warm beige (`#EAE0CF`), and black (`#111111`, `#000000`). (Purple and beige explicitly authorized by user.)
- Typography: clean sans-serif primary system (`Plus Jakarta Sans` display + `Inter` UI/body), testing `Cormorant Garamond` italic strictly for sacred scripture quotes; drop serif if critics judge it clashes.
- Respect `server.js` CSP (`img-src 'self' data:`, `script-src 'self' https://js.paystack.co`, no inline scripts) and preserve all DOM IDs/classes used by `main.js`, `admin.js`, and `tests/browser.e2e.js`.
- Slop ban list still applies: no glowing orbs, shockwave rings, decorative particles, 01/02/03 counters, purple gradients, or em-dash clutter in new UI copy.
Time: cap 1.5h. Started: 2026-11-29 08:12 -08:00.
Deliverable: Redesigned `assets/css/style.css`, all 9 HTML pages, and `assets/js/main.js` / `assets/js/admin.js` markup templates, plus verified round stills/inspections.
Permissions: download none, push no, publish no.
User's words: "use pure typography, color blocks, and the logo only. 3. Redesign all 9 pages. 4 use the existing royal font paired with a clean san serif font , but then if the existing royal font doesnt go, go with what the skill asks for. 5 i am installing node js currently, so carry on"
