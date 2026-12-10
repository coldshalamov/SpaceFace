# fh2-content-first-hour-friendly-contact-glyph: A hailable contact wears a glyph, and the minimap has a legend

- **Player gets:** Friendly contacts show three colours, a glyph inside the blue sigil when hailable, a lock frame that holds ship and contact during a hail, and the minimap has a legend.
- **Feel / skill / environment:** Feel: you can tell who talks. Skill: none. Environment: the cutter hail is the first-dock path.
- **Design call:** Advisor call 2: three colours only. Glyph for hailable (`contactHail.js` already decides it). Minimap legend: one line of three swatches.
- **Build:** 1. Hail glyph. 2. Lock frame holds both during hail. 3. Minimap legend. 4. Still and walk.
- **Files:** `src/data/contactHail.js` (read only: it already decides hailable), `src/ui/map/flightMinimap.js`, `src/ui/survivalHud.js`, `test/contact-hail-glyph.test.mjs`. **Lane:** screens
- **Deletes:** bare minimap numbers
- **Done means on:** Adventure first dock.
- **Check:** `node scripts/ui-bench.mjs --shot=crucibleHud --walk`; `node --test test/contact-hail-glyph.test.mjs`.
- **Lead amendment (12-09, verified at HEAD — overrides scope/files/check above):**
  1. **Files expanded to real owners:** `src/render/selectionSigil.js` (blue friendly sigil :72-84, palette hostile/friendly/cargo; glyph drawn inside it), `src/ui/hud.js` (DOM mirror :2676 if glyph mirrors there), `src/render/cameraFraming.js` (held-selection framing :645-663,763 — hail lock-frame input). `survivalHud.js` has no sigil (cast glyphs only) — drop it unless your grep proves otherwise. `contactHail.js` stays read-only.
  2. **Glyph scope = locked target only:** `contactHailAvailability` (contactHail.js:658-661) decides hailable via `player.targetId` — sigil glyph appears on the locked hailable contact only. Do NOT generalise availability to all minimap contacts in this job.
  3. **Colours scoped:** "three colours only" applies to the sigil palette, NOT the minimap — tacticalMapGrammar's 8 job hues (R19 ruling) stay untouched. Minimap legend = the 3 sigil swatches (hostile/friendly/cargo) as one legend line; data exists unused (tacticalMapGrammar:595,637).
  4. **Bare numbers KEPT (brief override):** flightMinimap cluster counts are the deliberate threat readout (flightMinimap.js:28-34,179-183) — do not delete. Legend addition only.
  5. **Check corrected:** crucibleHud shot is Swarm (wrong door). Proof = unit test through live sigil/contactHail path (locked hailable -> glyph; locked non-hailable -> none; hostile -> none) + Adventure first-dock/helios cutter hail still if bench catalog has a state for it (report if not; unit test carries proof). Dependency one-teaching-ledger is landed in code at HEAD.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-one-teaching-ledger
- **Wave:** 2
