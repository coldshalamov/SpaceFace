# fh2-content-first-hour-friendly-contact-glyph: A hailable contact wears a glyph, and the minimap has a legend

- **Player gets:** Friendly contacts show three colours, a glyph inside the blue sigil when hailable, a lock frame that holds ship and contact during a hail, and the minimap has a legend.
- **Feel / skill / environment:** Feel: you can tell who talks. Skill: none. Environment: the cutter hail is the first-dock path.
- **Design call:** Advisor call 2: three colours only. Glyph for hailable (`contactHail.js` already decides it). Minimap legend: one line of three swatches.
- **Build:** 1. Hail glyph. 2. Lock frame holds both during hail. 3. Minimap legend. 4. Still and walk.
- **Files:** `src/data/contactHail.js` (read only: it already decides hailable), `src/ui/map/flightMinimap.js`, `src/ui/survivalHud.js`, `test/contact-hail-glyph.test.mjs`. **Lane:** screens
- **Deletes:** bare minimap numbers
- **Done means on:** Adventure first dock.
- **Check:** `node scripts/ui-bench.mjs --shot=crucibleHud --walk`; `node --test test/contact-hail-glyph.test.mjs`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-one-teaching-ledger
- **Wave:** 2
