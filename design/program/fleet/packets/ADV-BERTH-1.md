# ADV-BERTH-1 — docking at Helios works on stage, and the berth looks built, not scattered

Seat: DeepSeek. The owner docks at Helios live tonight (run sheet beat 11: "Latch the loose rock, throw it, dock, then
take the first job"). The live capture `.devshots/director/marathon/frame-qa-4/adventure/frames/` (report
`.devshots/director/marathon/FRAME-QA-4.REPORT.md`, top 10) shows the beat failing.

Look at `013-beat-docked.png`, `012-t0076.png` and `011-t0066.png`. They show:
- "Autopilot arrived" pops while the objective still reads `Dock at Helios Station ← 79 m · ETA 14s` at 6 m/s. **The
  dock never happened.** The ship sits against the station's outer ring wall, clipping it, with a kinked exhaust trail.
- A **giant flat-shaded, untextured pale-blue faceted block** sits top right of the berth approach.
- **Unattached props float in the void beside the berth:**
  - two street-lamp posts with glowing heads;
  - a lit grey cube;
  - detached green crosses (`+++`);
  - green approach bars and a vertical green dot fence;
  - two soft beige pillow pads.
- A hover card `Hitch / Ship · You · 0 m` sits over the player's OWN ship (frames `009`-`011`).
- The bottom-left HUD washes out over the bright station tiles. It has no backing plate.

## Do, in this order (the dock first: it is the show)
1. **Make the dock work on the ordinary route.**
   - Fly to the Helios berth the way the objective and autopilot lead. The `E · DOCK` prompt appears in range. Pressing
     E docks: the station opens. Undock returns to flight.
   - Find why the autopilot "arrives" without a dock and 79 m short. Look at the berth point, the dock range and dock
     readiness: `src/systems/world.js` dock readiness, `src/core/dockRange.js`, `routeFollower`, `src/ui/berthOffer.js`
     and the docking cradle `src/render/dockingCradle.js`.
   - A focused test pins the berth point against the dock range.
   - If the fix must change simulation behaviour, it is allowed. Re-record `test/47a.telemetry.save-v27.expected.json`
     in the same commit (the hash and every `phase0ObservedTraceCounts` value), and explain it in the commit message.
     Docking working outranks the old hash.
2. **The docked or arriving ship never clips the ring wall.** Fix the berth pose against the station mesh.
3. **Name the pale-blue faceted block** (a placeholder, a rock without its material, or a fallback). Give it its real
   material, or remove it from the harbour if it is a placeholder. Put the file:line in the receipt.
4. **Nothing floats.**
   - Every lamp post, cube, cross, bar, fence and pad near the berth either stands on station geometry or is removed.
   - The docking cradle's approach preview may stay only if it reads as part of the berth: at most one clean guide,
     not a cloud of marks.
5. **No hover card on the player's own ship.**
6. **A plate under the bottom-left HUD cluster**, so it reads over bright surfaces. Keep the existing glass style:
   - a subtle dark plate, never a flat box;
   - check it with `node scripts/ui-bench.mjs`.
7. **The objective line updates on dock** (not `← 79 m` after arrival).

## Checks
- Focused tests for 1, 5 and 7. `npm run check:sim` (see item 1). `npm run check:src-syntax`.
- Lock turns at the lead's priority (granted: this is a broken show beat):
  `SF_LOCK_URGENT=1 node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=adventure
  --minutes=6 --out=.devshots/director/marathon/adv-berth-1/<before|after>`.
  If it ends with "Host pressure", wait 5 minutes and run it again.
- Playable through the lock at the end: `SF_LOCK_URGENT=1 node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs`.
- Receipt: `.devshots/director/marathon/ADV-BERTH-1.RECEIPT.md`, holding one row per item (cause, file:line, fix, test, frame).
  You cannot see images: list the frame paths and the lead looks.

## Rules
- Shared checkout: commit each item by exact paths. Never stash, reset, amend or rebase.
- Do not touch `src/render/renderer.js` hunks that belong to LOAD-3 or BOSS-RESERVE-1 (both are in it). Keep yours
  separate.
- Never write the word "demo".
