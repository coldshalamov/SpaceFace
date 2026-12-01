# SWARM-WORDS-1 — the words on screen in Swarm's first rounds are right, once, and in the right place

Seat: DeepSeek. Every item below is on screen in tonight's show (Swarm rounds 1-5). The fresh-eyes pass
(`.devshots/director/marathon/SWARM-15-LOOK-1.REPORT.md`, findings 7-10 and 12) traced each one to its cause. Its seat
ran out of credits before it could fix them. Frames are under
`.devshots/director/marathon/swarm-15-look/run1-rounds1-5/frames/`.

## Fix these, in order (each with a focused test)
1. **The `▲ INCOMING` tell clips off the left edge** and reads `COMING Sidestep or send it back` (frame `076`).
   - Cause, traced in `src/ui/hud.js` `updateDoctrineTells`: a slot is measured with an empty or hidden hint. Then
     `pickLeadTell` restores the full sentence AFTER measurement, without updating `slot.geometry`, so
     `translate(-50%,-50%)` pushes it past x=0.
   - Fix: measure after the final text, and clamp inside the safe margin.
2. **Adventure radio in Swarm** (frames `021`, `068`, `082`, `115`):
   - "Yardmaster: loose silicate rock in the lane…"
   - "Hull's opening! Take his guns…"
   - Cause: `src/systems/barkDirector.js` `_speakOreFlood` and `_speakStationPa` lack the `state.run && state.run.kind ===
     'survival'` guard that the same file already uses near line 3112. Add the guard to every Adventure-only voice there.
   - `npm run check:sim` must keep its sha256: this is Swarm-only. If the hash moves, the guard is wrong.
3. **Madame Kiln twice on round 2** (live-kestrel `023-round-2-start.png`, repro1 `011`), and **round 1's amber plate
   wiped** (repro1 `008`).
   - Cause, in `src/ui/swarmJuiceHud.js`: `swarmSlamSub()` prefers `course.question` (Kiln's voice), while `_onSlam()`
     also adds `kilnMomentLine('start')`.
   - `ROUND N / <Name>` also repeats under the Round Plate.
   - `_onFight()` sets `this._slam = null` on `run:waveStarted`, hiding round 1's plate behind a bare `FIGHT`.
   - Fix: one Kiln line per round start; round 1's plate holds its full time.
4. **Round 1 guidance clashes:**
   - (a) The toast says "Contact from the southwest" when the door and pack are EAST (frame `010`). Find the bearing math
     in `src/systems/survivalAnnounce.js`: the compass must come from the actual gate position relative to the pilot.
   - (b) The round-1 teaching card stays pinned into round 2 (repro1 `011`). `src/ui/swarmTeaching.js` must retire the
     previous round's brief on wave advance.
   - (c) The card "Shoot the nearest Wasp first" fights a big `[RMB / F] Latch` callout pointed at a distant Wasp. The
     latch callout must never point at a target farther than the Line's reach.
5. **Small polish (finding 12):**
   - (a) top-left `LV 1` lags `LEVEL 2` on the level-up frame. One source of truth for the level.
   - (d) the chain readout must not flash a red/amber `×1` for one-kill chains. Show nothing until ×2.
   - (e) the level-up card `Cue Sight` says "kick-gun". Use the plain name of the gun family the player has.

## Checks
- A focused test per fix. `npm run check:sim` (sha256 unchanged). `npm run check:src-syntax`. `npm run check:plain-words`.
- `node scripts/ui-bench.mjs` shots for the HUD pieces you touched (no lock; you cannot see them; read the bench's
  DOM/geometry output).
- ONE lock turn at the end:
  `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --rounds=2 --max-min=4 --out=.devshots/director/marathon/swarm-words-1/r1`.
  Write the frames out; the lead looks.
- Receipt: `.devshots/director/marathon/SWARM-WORDS-1.RECEIPT.md`, with one row per fix (cause, change, test, frame).

## Rules
- Shared checkout: commit each fix by exact paths. Never stash, reset, amend or rebase.
- HUD-HITCH-1 is editing `src/ui/hudAvoidRects.js`. Do not touch that file. If you must change `hud.js` near its edits,
  keep your hunks separate.
- Never write the word "demo".
