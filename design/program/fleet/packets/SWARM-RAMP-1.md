# SWARM-RAMP-1 — the Brood count never climbs back to a horde

Seat: DeepSeek V4.1 Flash (cursor). Data check + fix with a test. Commit when green (stage only your own
hunks). RECEIPT.md with RAW output.

SWARM-TRUTH-1 (commits 15878844ed, f2deb8c3fd, 8d5ca9d5a9, 0a59e23983) cut Swarm Brood in rounds 1-6 to
12/14/16/18/12/26 bodies arriving in packs. Its receipt says the count follows a "cubic ramp back to 400
by wave 21". A strong first hour can reach round 15-21. The owner's ruling R19
(design/overhaul/00_RULINGS.md): fights are composed episodes of DISTINCT kinds, "dozens, not hundreds";
the laptop cannot draw hundreds and the owner withdrew the full-horde target.
1. Print the per-round Brood totals for rounds 1-30 from src/data/swarmBrood.js (and any multiplier in
   src/systems/swarmBrood.js or the round plan) into the receipt.
2. Cap the ramp so Brood never exceeds ~40 bodies in any round (suggested: grow from the round-6 value
   toward ~36-40 by round 20 and hold), keeping the 6-body packs on a beat and the outside-215 WU arrival.
   Difficulty past that point comes from composition (other kinds), not Brood volume.
3. Add a test asserting every round's Brood total <= 40 and that rounds 1-6 keep their current values.
Run test/swarm-causality.test.mjs, any test importing swarmBrood, and `npm run check:sim`.

## Continuation (2026-11-29 08:20Z)
A previous attempt ran out its 45-minute limit before committing. Its UNCOMMITTED work in
src/data/swarmBrood.js is good and should be kept: SWARM_BROOD_MAX 40 by wave 20, the authored opening
SWARM_BROOD_OPENING [12,14,16,18,12,26], cohort numbers read as a SHARE of the old 400-body room
(swarmBroodCohortCount), a cast cap of 8 kinds (swarmBroodCastFor, newest kinds win), boss waves keep the
full room. Read `git diff -- src/data/swarmBrood.js`, finish wiring (src/systems/swarmBrood.js callers,
any test pinning 400 / FULL_WAVE 21 / boss fraction), add the <= 40 test, run the tests, COMMIT, write the
receipt. Commit early, then polish.
