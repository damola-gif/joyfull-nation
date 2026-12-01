# Shot List — KHAH-RAH UI/UX Redesign

| Shot | Ref | Shows | Viewport | Take from it | Watch for |
|---|---|---|---|---|---|
| S01 | R01, R02, R03 | Homepage (`index.html`) — Hero + Stacked Editorial Bands | Desktop 1440x900 & fullPage | R02 color blocking + vertical black/gold monolith framing `khah-rah-original.png`; R01 clean pill buttons & generous whitespace; R03 alternating color-blocked horizontal bands | No muddiness between purple/gold/cream/beige; logo black square blends into black pillar seamlessly |
| S02 | R01, R03 | Public Inner Pages (`about.html`, `school.html`, `devotional.html`, `prayer.html`, `soulwinning.html`) | Desktop 1440x900 | R03 alternating color bands (purple hero -> cream/white content -> beige accent -> black footer); R01 uncluttered readable forms & cards | All dynamic IDs (`#day-grid`, `#devo-today`, `#prayer-today`, `#sw-form`, `#school-cta`) preserved and cleanly styled |
| S03 | R01, R03 | Auth & Member Portal (`login.html`, `member.html`) | Desktop 1440x900 | R01 calm minimal split/card forms with clean pill buttons; R03 crisp high-contrast status band for welcome & today-grid | High readability for inputs, tabs, badges, and `#verification-banner` |
| S04 | R01 | Staff Admin Dashboard (`admin.html`) | Desktop 1440x900 | R01 clean minimalist sidebar + spacious editorial table/form workspace | Preserves `#admin-gate`, `#admin-app`, `.admin-side`, `#panel-*`, `#role-dialog`, and role-based `[data-access]` |
| S05 | R01, R03 | Mobile Responsive (`index.html`, `school.html`, `admin.html`) | Mobile 390x844 | Clean single-column color-blocked stacking, readable typography, zero horizontal overflow | `scrollWidth <= innerWidth + 1` across all pages |
