# SHOW-SCRIPT-1 — the owner's run sheet for showing SpaceFace live this evening (draft now, finalised after the freeze)

Seat: Ember (muse, Ember Max). Writing only. **Change no game code**, run no game, need no lock.

## Why
The owner plays SpaceFace live in front of developers this evening (2026-12-01). He needs a one-page run sheet he can
glance at on stage: what to show and in what order, what to point out, what is ON or OFF tonight, how to launch, and
what to do if something goes wrong. Plan 25 J3 calls for this checklist.

## Sources (facts only; trust the newest)
- `design/overhaul/26_OWNER_DIRECTIONS_LEDGER.md`: every owner direction and its status.
- `design/overhaul/25_FIRST_HOUR_PLAN.md`, sections J and K.
- `.devshots/director/marathon/RESUME.md`: the lead's running log; the bottom is newest.
- The receipts in `.devshots/director/marathon/*.RECEIPT.md` and `.devshots/fleet/runs/*/RECEIPT.md` from the last 24 h:
  - SWARM-LAUNCH-1, HITCH-HUNT-2/3, TEXTURE-LATE-1, TRAITS-UI-1, SHIP-TRIAD-1, TUMBLE-ANIM-1, HAZARD-TOW-1, FLOOR-GRAVITY-1;
  - UI-DECLUTTER-1, VISUAL-DEFECTS-1, LOAD-1/2, PLAYER-BUILD-1, SOAK-1, TITLE-ATTRACT-1, FOUNDRY-HALL-1;
  - SWARM-FIRST-RUN-1, ADV-HARBOUR-1/2, ADV-FIRST-FIGHT-1, ADV-SMOOTH-1.
- `design/overhaul/01_THE_GAME.md`: the owner's own description of the game.

## Write `design/overhaul/30_SHOW_RUN_SHEET.md`
Plain words, no file paths or jargon. The owner reads it on stage.
1. **Before the show.** Machine and launch checklist:
   - quiet machine, nothing else running;
   - AC power;
   - one warm-up launch beforehand (caches);
   - the exact launcher to double-click (PLAYER-BUILD-1 decides Electron vs Chrome tonight; leave a clear placeholder
     if it has not landed);
   - the 30 fps preset;
   - fullscreen.
2. **The 10–15 minute route.**
   - Title (the live Foundry fight behind the menu).
   - Swarm door: the three-ship ring — Hitch Balanced, Wasp Light, Mule Juggernaut, with the stat bars.
   - Round 1 in Madame Kiln's Foundry: the enclosed hall, Doors Open.
   - What to DO to show off:
     - throw a rock into a pack;
     - ram with the Mule;
     - knock an enemy into an end-over-end tumble that bowls into others;
     - the Arc Coil if it is ON;
     - the round-5 boss through the gate, and its death.
   - Again: about 3 s back to flying.
   - Then Adventure: the Helios harbour opening, the latch lesson, the first job, the ambush on the first haul.
   - One sentence per beat on what to say, in the game's voice: "everything has mass".
3. **What is ON / OFF tonight.** A table filled from the 12:00 decisions:
   - floor gravity (FLOOR-GRAVITY-1);
   - the Arc Coil (HAZARD-TOW-1).

   Leave "decision at 12:00" if it is not known yet.
4. **If something goes wrong.**
   - Loading screen "Startup could not finish": press Retry.
   - A stutter: keep flying.
   - Returning to the menu.
   - Name only the recovery buttons that actually exist (read the receipts).
5. **The two or three things not to wander into live** (known rough edges from the receipts), said plainly.
6. **Talking points.** What makes the game different (the tether as a weapon, mass, the Foundry as a room that fights
   back), and what is coming next: towable hazards and their combinations, weapon verbs and fire, gravity in bounded
   places.

Commit it by exact path (`git add -- design/overhaul/30_SHOW_RUN_SHEET.md` then
`git commit -m ... -- design/overhaul/30_SHOW_RUN_SHEET.md`). Never stash, reset or amend. Never write the word "demo".
Mark the facts that are still pending as "pending: <what>" so the lead can fill them after the freeze.
