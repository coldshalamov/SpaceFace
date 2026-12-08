# fh2-feel-verbs-flight-never-ignores: The ship shows its stun, its tow and its guns' weight

- **Player gets:** When the ship cannot fly freely (stunned, tow-locked) it shows a visible reason on the hull instead of silence, and each gun kicks the hull by its weight class.
- **Feel / skill / environment:** Feel: responsive and honest. Skill: new players learn the rules by seeing causes. Environment: none.
- **Design call:** Catalog codex.ship-never-ignores-you and og.gun-hull-recoil. Stun = a blue spark pulse on the hull every 0.2 s (cool family: it is the player's own ship); tow lock = a short line glyph at the hitch; gun recoil is a PRESENTATION kick on top of the sim's real recoil (the sim already applies recoil; this adds a hull-model nudge so you see it, never a second physical kick), by gun family from `src/data/gunFamilies.js` (ids `thump`, `needle`, `hose`, `pew`, `burn`, `flame`, `boom`): `thump` nudge 1.0, `needle` 0.5, `boom` 1.2, others none. Refusal words are out of scope (`fh2-feel-frame-18` owns the one refusal surface and the verb word Rope). Order: lands after `time-beats-presentation` because both edit `feel.js`.
- **Build:**
  1. In `src/render/feel.js` add the stun spark and recoil kick from existing streamed status and fire events; no sim state.
  2. Tow glyph in `shipMicroMotion.js` from the streamed tow lock.
  3. Test `test/feel-flight-honesty.test.mjs`: spark cadence, kick by family id, none for `hose`.
- **Files:** src/render/feel.js, src/render/shipMicroMotion.js, test/feel-flight-honesty.test.mjs (new). **Lane:** render
- **Deletes:** Nothing.
- **Done means on:** Get stunned in round 3; fire any gun. Lands switched on, no flag.
- **Check:** node --test test/feel-flight-honesty.test.mjs
- **Budget:** 60
- **Seat:** lane
- **Depends on:** fh2-feel-verbs-time-beats-presentation
- **Wave:** 2
