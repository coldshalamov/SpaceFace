# ADV-HARBOUR-2 — the harbour's first frames, as seen live after ADV-HARBOUR-1

Seat: Devin SWE-2.1 Max (devin3 — you did ADV-PICTURE-1 and ADV-HARBOUR-1; read both receipts). Files: the opening seat /
camera / spawn composition (src/core/newGameBoot.js, src/data/sectors.js, the opening framing owner), the floating verb
caption anchor (src/ui/worldObjectInteraction.js and its lesson-body rule), the Helios docking hub visuals
(src/render/dockingCradle.js or the station part that glows), src/ui/station/screens/contracts.js (~:1358 decrypt), plus
tests. Small Edit-tool hunks only in src/render/renderer.js.

## Why (lead's live capture after ADV-HARBOUR-1, 2026-11-30 16:20)
Frames: `.devshots/director/marathon/adv-harbour-verify/frames/` (007, 013, 014, 016, 017, 020).
1. **007-adventure-control:** at first control the station is NOT in view — ship, a small rock and a passing freighter
   in black space. ADV-HARBOUR-1 moved the pilot close to Helios facing it, but the camera frame does not include the
   station. The harbour must be in the first frame behind the lesson rock (the title promises "the Helios harbour").
2. **007:** the floating "RMB / F Latch" caption sits on the passing FREIGHTER, not on the loose rock the objective names
   ("Latch the loose rock · 75 m"). ADV-PICTURE-1's rule was: during the opening lesson only the lesson body carries the
   latch verb. Find why the freighter qualifies and fix the rule.
3. **016-station-jobs-board / approach:** a bright cyan ring glows around the docking hub — it reads as a UI ring
   (the owner bans rings on HUD/targets). Find what draws it; if it is an overlay, remove it; if it is station geometry,
   tone it into the station's own lights so it reads as lamps, not a target ring.
4. **017:** the job dossier's three-line title is captured mid-"decrypt" (contracts.js ~:1358): block glyphs over a whole
   headline read as a rendering bug for a beat in front of an audience. Keep decrypt for short labels; a multi-line
   title fades or types in instead (or decrypt only its first line).

## Check (all required)
- `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=adventure --profile=devin3 --minutes=3 --out=<run>/probe`
  (keep the lock turn short); open 007/013/016/017 equivalents before (paths above) and after; describe each.
- Focused tests: caption anchor rule (lesson body only), title effect rule. `npm run check:sim` — if the 47-A hash moves
  only because the opening composition changed on purpose, re-record the golden in the same commit and say so.
- `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- Commit each item by exact paths.
