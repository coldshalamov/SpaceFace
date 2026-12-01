# BOSS-RESERVE-1 — the round-five boss is on screen the moment it enters

Seat: DeepSeek. Owner priority: nothing invisible or late. Commit as you go, by exact paths.

## Evidence
SWARM-15-LOOK-1 run 1 (`.devshots/director/marathon/swarm-15-look/run1-rounds1-5/summary.txt`; report finding 2):
- `shipsLateReal`: `ship_leviathan` 19.3 s late at wave 5 (the boss), `ship_wasp` 0.3 s at wave 4.
- The reserve built 51/52 at `cleanup->wave_intro`, missing the boss itself. During the five entrance frames
  (`frames/078`..`085`) the boss is absent.
- `programsAfterVeilLive` 3: `SF_Shared_hull_textured_hull`, `BombTelegraphGeometry` ×2.

## Do
1. **First answer WHY 51/52**: is the boss left out of the reserve's roster (an omission), or listed and skipped (a
   build that failed, was budget-capped or deferred)? Write the answer with file:line in the receipt before changing code.
2. Fix it at that cause. Every hull a Swarm run can field, including each round's boss, is fetched, built and compiled
   during an EARLIER round's calm (time-sliced by the reserve's existing sliced builder), so the boss draws on the first
   frame of its entrance.
   - Do NOT move work to launch or to the title: LOAD-3 (Neon) owns title warm, the launch cook, `pipelineAdmissions` and
     `materialHasCompiledProgram` in `src/render/partsLibrary.js`. Do not edit those functions.
   - `src/render/renderer.js` is also in POLISH-2's list: keep any diff there small and commit it by exact path.
3. Warm `BombTelegraphGeometry` and the `hull_textured_hull` variant the same way, before they are due.
4. A focused test for the roster/scheduling rule (no GPU).
5. **One lock turn**: `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm
   --start-round=4 --max-min=6 --out=.devshots/director/marathon/boss-reserve-1/r4` (read its options; it must reach the
   round-5 entrance). Required: `shipsLateReal` has no `ship_leviathan`; those programs are not compiled after the veil.
   Open the entrance frames.

## Checks
`npm run check:sim` (sha256 unchanged), `npm run check:src-syntax`, `npm run check:src-imports`, your test. Receipt:
`.devshots/director/marathon/BOSS-RESERVE-1.RECEIPT.md` with the before/after numbers and frames.

## Rules
Shared checkout; edit only what this needs; never stash/reset/amend/rebase. The lead runs playable and pushes. Never trade
gameplay smoothness for this (owner rule R27). Never write the word "demo".
