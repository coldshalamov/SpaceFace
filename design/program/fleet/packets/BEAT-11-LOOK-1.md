# BEAT-11-LOOK-1 — the ambush on the first haul plays on the ordinary route, and the lead sees it

Seat: DeepSeek. This is the LAST beat of tonight's live show. The run sheet
(`design/overhaul/30_SHOW_RUN_SHEET.md`, beat 11) says: "On the first haul road a small Wasp attack waits at a dead
stretch, with loose rocks sitting nearby for you to use. The road is meant to teach you to throw your way out." Its
status line: "pending: first live look at the first-haul ambush on the road — the lead has not seen this cleanly from
the seat yet." Nobody has watched it play on the current tree.

## The code
- The encounter: `src/data/encounters/587-first-haul-ambush.js`, registered through `src/data/encounters.js`,
  `index.generated.js` and `presentation.generated.js`.
- The road: `src/data/travelLaneRoutes.js` and `src/systems/travelLanes.js`.
- The teaching: `src/systems/onboarding.js`.
- The design intent: find the road-cast design with `grep -ril "road cast" design/overhaul`. Rulings R19 (composed
  encounters: a few distinct kinds, not a crowd) and R26 apply.

## Do
1. **Reach the beat cheaply and honestly.** Write a NEW script, `scripts/probe-first-haul.mjs`.
   - Do not edit `scripts/probe-owner-baseline.mjs`: VANISH-1 has uncommitted edits in it right now. Import its
     helpers if they are exported; otherwise copy the few you need.
   - Read how its `--capture=adventure` and `--capture=swarm --start-round=` work, and follow that pattern.
   - It starts the way a player arrives: docked at Helios with the first haul job accepted. Use the save system or an
     existing fixture save if one fits (search `test/fixtures` and the probe for `save`). Otherwise drive the ordinary
     route: dock, take the first job, undock.
   - It flies the haul road on the ordinary route follower, and plays the beat:
     - fire at the Wasps;
     - if the probe can drive the Line (right mouse / F), latch the nearest loose rock and throw it at a Wasp. Read how
       the Swarm capture drives inputs.
   - It records one frame per second, plus named event frames:
     - `ambush-armed`;
     - `first-wasp-visible`;
     - `first-wasp-attack`;
     - `latch`;
     - `throw-hit`;
     - `last-wasp-down`;
     - `arrival`.
   - It writes `timeline.json`:
     - did the ambush trigger, and at what road distance;
     - Wasp count and kinds;
     - loose rocks within 250 WU of the ambush point when it triggered;
     - any refused draws, late textures or presented-hidden episodes (the residency counters the Swarm capture
       already reports);
     - frame pacing (the probe's existing fps lines);
     - the objective and radio lines shown, with timestamps.
2. **Capture it through the lock.** Lead priority is granted, because this is a show beat:
   `SF_LOCK_URGENT=1 node scripts/fleet/game-lock.mjs run -- node scripts/probe-first-haul.mjs --max-min=8 --out=.devshots/director/marathon/beat-11/before`.
   If it ends with "Host pressure", wait 5 minutes and run it again.
3. **Judge it from the timeline. You cannot see frames.** The beat works when all of these hold:
   - the ambush triggers on the ordinary route;
   - 3-6 Wasps, spawned off-screen or behind cover, never popping into view;
   - at least 3 loose rocks within reach of the fight;
   - a thrown rock can kill a Wasp;
   - the words fit Adventure (no Swarm round words);
   - after the last Wasp the objective resumes;
   - no refused draws or presented-hidden episodes.
4. **Fix what fails, at the cause, with a focused test each:** encounter data, the trigger distance, the rock placement,
   the spawn placement, or the words.
   - If a fix moves `npm run check:sim`, that is allowed for this beat. Re-record
     `test/47a.telemetry.save-v27.expected.json` (the hash and every `phase0ObservedTraceCounts` value) in the same
     commit, and explain it in the message.
   - ADV-BERTH-1 may also re-record that file today. Run `git log -3 -- test/47a.telemetry.save-v27.expected.json`
     right before you re-record, and re-run check:sim on the current tree so both changes are in the recording.
5. **Capture again** into `.devshots/director/marathon/beat-11/after`.

## Checks
- `npm run check:sim` (see 4), `npm run check:src-syntax`, your focused tests, and `npm run check:plain-words`.
- Receipt: `.devshots/director/marathon/BEAT-11-LOOK-1.RECEIPT.md`, containing:
  - the before and after timelines summarised as a table;
  - each fix (cause, file:line, test);
  - **the 10 frame paths the lead should open**: the event frames first, then the frames where anything looked wrong
    in the numbers.

## Rules
- Shared checkout: commit by exact paths. Never stash, reset, amend or rebase.
- Do not edit ADV-BERTH-1's files: `src/systems/world.js` dock readiness, `src/core/dockRange.js`, `routeFollower`,
  `src/ui/berthOffer.js`, `src/render/dockingCradle.js`. If the dock blocks the route, start from the save and say so.
- Do not touch the HUD CSS. HUD-POLISH-1 owns it.
- Never trade smooth play for this (R27). Never write the word "demo".
