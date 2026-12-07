# W2-MAW-FEED — whatever you put in the Iron Maw's open mouth is swallowed, wherever the Maw appears, and the fight never silently pauses

Seat: Claude builder (simulation lane, the only sim writer while it runs). The design call is made below; build exactly it. Commit by exact paths when your checks pass. Do not push.

Changes:
1. The Maw's mouth, feed and jaw read key on the live fight record, never on `run.wave === 5` or the fight id `'swarm:w5'`.
2. A payload the PLAYER delivered (on the player's Line, or carrying the player's assist chain) is swallowed whenever the open mouth's sweep touches it, at any speed. Bodies with no player chain keep today's 80 WU/s floor, so the boss never vacuums its own shell cases or drifting wrecks.
3. The mouth is refit to the Maw's real body: the score actor is radius 28 since commit 22af4e45606, but the mouth (`centerAhead: 70, radius: 40`) was sized for the old 60-radius stock body and is now bigger than the boss.
4. A Swarm capital fight never silently suspends at range.
Number: Maw sites keyed on wave 5 / `'swarm:w5'` (`git grep -n "swarm:w5\|wave !== 5\|wave === 5" -- src`): 19 → 0; minimum speed for a player-delivered swallow: 80 WU/s → 0; mouth vs body: radius 40 mouth on a 28 body → radius 30 mouth whose near edge is the bow (centre 58 ahead); Swarm fights that suspend at range: all → 0.
Budget: 2 hours.

## Why (playtest 1324, Findings 1 and 7; read `.devshots/codex/deep-review/research/playtest-roots-1324.md` both first)
- "Why did my throw not count?" The intake (`scanSwarmMawIntake`, `src/systems/capitalBossEncounters.js` ~511–556) skips any body whose own step is under `speedAbove * dt`. A slow tow, or a rock the player dropped in the jaw, is never swallowed. The credit rule (R45-MAW-CREDIT, `swallowMawPayload` ~297) already tells the player's payloads from drift: on the Line = full, the player's assist chain = full or shot, no chain = drift.
- The feed is wired to wave 5: all 19 lines of `git grep -n "swarm:w5|wave !== 5|wave === 5" -- src` (geometry, encounters ×10, `masslineImpacts.js:131`, `survivalWave.js:1213-1215`, the bot runner, `masslineHud.js:1895`, the overlay and two toasts). The rotation fields the Maw again later and those fights have no mouth.
- `readIronMawMouth` also gates on `boss.data.lootTableId !== 'dreadnought_boss'`, a body detail rather than the fight.
- At 900 WU the score suspends silently (`capitalBossInRange` ~1079, read in `src/systems/capitalBossRuntime.js:470`), so a pilot who drifts away finds a frozen boss. The bounded boss room is a separate later job (W2-MAW-ROOM). This job only removes the silent pause in Swarm.

## Build (the design call)
1. **One Maw predicate.**
   - In `src/combat/capitalBossGeometry.js` export `isSwarmIronMawFight(record)`. It is true when `record.encounterId` is the Iron Maw score id (the constant the encounters file already compares against) and the record is a Swarm fight (its `fightId` starts with `'swarm:'`).
   - `liveSwarmIronMaw(state)` finds the live fight with this predicate.
   - Replace every `'swarm:w5'` and wave-5 check listed above with the predicate (or, where the code only has the run, "a live Swarm Iron Maw fight exists" via `liveSwarmIronMaw(state)`). In the UI, bot and massline sites, change only the condition.
   - `readIronMawMouth` drops the `run.wave !== 5` check and the `lootTableId` check.
2. **Player payloads have no speed floor.**
   - In `scanSwarmMawIntake`, apply the `minStepDistance2` gate only to bodies that are neither on the player's Line (the same `onPlayerLine` test as `swallowMawPayload`) nor carrying a player assist chain (`readPlayerAssistChain(body, state, { observeOnly: true })`).
   - Factor that test into one local helper that both the scan and `swallowMawPayload` use.
   - Keep the existing swept test in the mouth's frame exactly as it is. Keep `speedAbove` in the data (it now names the drift floor); rename the comment so it says that.
3. **Refit the mouth to the body** in `src/data/encounters/capital-boss/iron-maw.js` `swarmMouth`: `centerAhead: 58`, `radius: 30`. In `src/data/encounters/capital-boss/validate.js`, add the rule that `swarmMouth.centerAhead - swarmMouth.radius >= ` the score's `capital_hull` actor radius, so the mouth never overlaps the hull: 58 − 30 = 28.
4. **No silent suspension in Swarm.** `capitalBossInRange(record, boss, target)` returns true for any record whose `fightId` starts with `'swarm:'`. The 620/900 hysteresis is unchanged for Adventure, missions and `lastArgument`.
5. **Not changed:**
   - The Maw's stats, the hull bar and its pips.
   - The jaw clock and beats, the bite fractions, the credit rule and plate tearing.
   - Any render or presentation file, which a later job owns. The one exception is the condition lines in `capitalBossOverlayMount.js` and `toasts.js`.
   - Adventure and mission capital fights.

Files:
- `src/combat/capitalBossGeometry.js`
- `src/systems/capitalBossEncounters.js`
- `src/systems/survivalWave.js`, `src/systems/masslineImpacts.js`, `src/testing/bots/runner.js` (their wave-5 lines only)
- `src/data/encounters/capital-boss/iron-maw.js`
- `src/data/encounters/capital-boss/validate.js`
- `src/ui/capitalBossOverlayMount.js`, `src/ui/toasts.js`, `src/ui/masslineHud.js` (condition lines only)
- tests

## Checks
- New `test/w2-maw-feed.test.mjs`. Build fixtures from the real spawn path (`waveMaterialization` / `makeEnemySpawnSpec` plus the capital stamp), not hand-made bodies. Cover:
  - (a) a Maw fight with a Swarm record at a wave other than 5 reports a mouth when the jaw is open;
  - (b) a rock on the player's Line, moving 10 WU/s into the open mouth, is swallowed;
  - (c) a rock with no player chain drifting at 10 WU/s through the mouth is not swallowed;
  - (d) a Swarm Maw fight with the pilot 1,500 WU away is not suspended;
  - (e) the validator rejects a mouth whose near edge is inside the hull.
- Rewrite the tests that pin the old rules, with the new rule in each assertion message ("W-2 2026-12-06: …"). Candidates: `capital-boss-plate-pool`, `maw-aim-bend`, `rc-02-iron-maw-boss-score`, `rc-463-boss-read-4242`, `swarm-942-bank-corridor`, `swarm-boss-rites`, `swarm-hud-2`, `bots-headless`, `gate-show-route-eval`, `iron-maw-firebox` (only its `'swarm:w5'` fixture line).
- `git grep -n "swarm:w5|wave !== 5|wave === 5" -- src` and `git grep -n "swarm:w5" -- test` return nothing.
- Run every test that imports a changed file, at most 8 files per run, `--test-concurrency=2`.
- `node --check` the changed files.
- `npm run -s check:sim`: the final sha256 must stay `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e`.

## Replays
This is expected to move `boss-iron_maw` and possibly other `swarm-*` replays that reach a Maw. Do not re-record anything; the lead does that after landing.

## Rules
- Edit only the files named.
- No game boots, browsers, stills or captures.
- Never stash, reset, restore, rebase or amend.
- Receipt: what the player now gets, the files, the commit hash, the test results.
