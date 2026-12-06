# W2-MAW-STALL — the Swarm Iron Maw presses a pilot who stops hurting it

Seat: Claude builder (simulation lane; the only simulation writer while it runs). The design call is made below. Build exactly that. Commit by exact paths when your checks pass. Do not push.

Changes: in the Swarm Iron Maw round (rounds 5 and 10), a pilot who stops shooting can idle for 14 minutes with no death and no round end. The Maw's three authored acts, its `maw_screen` wing and its keelbreaker lane all wait on the player damaging its hull. After this change the Maw keeps one stall clock: fight ticks since its hull last dropped. At 30 s of no damage it enters act II (it sheds plates and barks, the wing arrives, and the keelbreaker lane aims at the pilot). At 75 s it enters act III. Any hull loss resets the clock, from a shot, a rope or throw hit, a ram or a jaw feed. So a pilot playing the verbs never sees it, and an idle pilot is under real fire within about 40 s.
Number: Swarm Maw acts that can advance with no player damage: 0 of 2 → 2 of 2 (act II at 1800 stall ticks, act III at 4500). Pressure systems on the Maw: unchanged at 1, because the stall clock feeds the existing authored acts. Adventure Maw behaviour change: none.
Budget: 2 hours.

## Why (lines on HEAD 848c1dbdfc1; re-find them with `git grep -n` before editing)
- The score silences the dreadnought's stock guns. Every order carries `suppressStockFire:true` (`src/combat/capitalBossScore.js:~108`), so the Maw's only damage is the authored beat wedges.
  - The side batteries are world-fixed sectors that do not aim at the player.
  - The keelbreaker lane is dodgeable.
- Acts enter only through `shouldEnter` (`capitalBossScore.js:~258`): a hull threshold or a disabled subsystem. Both are player-driven.
- The wing is requested only once the act index is 1 or higher (`~166`).
- The round is a kill-target round with no clock (`src/systems/survivalWave.js:~2477`).
- `BOSS-UNSTICK-1` exists only as two comments (`survivalWave.js:~212`, `~2114`).

## Build (the design call; do not redesign it)
1. **`src/systems/capitalBossEncounters.js`**
   - Add `_stepMawStall(record, state)` and call it beside `_stepMawFood` inside the `isSwarmIronMawFight(r)` block (~825-828).
   - It keeps `record.mawStallTicks` and `record.mawLastHull`. Read the boss's `hull` from `state.entities.get(record.bossId)`.
   - If `hull < mawLastHull`, set `mawStallTicks = 0`. Otherwise increment it, but only while `record.started && !record.terminal && !record.suspended`.
   - Always update `mawLastHull`. A missing boss counts nothing.
   - In the observation object passed to `stepCapitalBossFight` (~811-816, beside `canStartCast`), add `stallTicks: isSwarmIronMawFight(r) ? (r.mawStallTicks|0) : undefined`. The score reads it on the next tick; that one-tick lag is deterministic and fine.
   - These are system-record fields, the same kind as `mawFoodAt` and `mawSupplyRequestedAt`. `restoreCapitalBossFight` copies the whole record (`capitalBossScore.js:~46`), so saves need no version bump or migration.
2. **`src/combat/capitalBossScore.js`**
   - `shouldEnter(act, boss, disabled, stallTicks)` gains `|| (Number.isFinite(stallTicks) && act.enter.stalledTicksAtLeast != null && stallTicks >= act.enter.stalledTicksAtLeast)`.
   - Pass `o.stallTicks` at both call sites (~174 and ~179).
   - Nothing else in the score changes: no stall state, no `wingGate` change, no order change. It stays pure and knows nothing of Swarm.
3. **`src/data/encounters/capital-boss/iron-maw.js`**
   - Act II `the_broken_rudder`: `enter.stalledTicksAtLeast: 30*60`.
   - Act III `the_last_bearing`: `enter.stalledTicksAtLeast: 75*60`.
   - The hull thresholds are unchanged. The Adventure Maw shares this data, but only the Swarm system supplies `stallTicks`, so the Adventure Maw cannot move.
4. **`src/data/encounters/capital-boss/validate.js`**
   - Inside the act loop (~58-66), add `check(act.enter.stalledTicksAtLeast == null || integer(act.enter.stalledTicksAtLeast, 1), \`${act.id}: stall threshold\`)`.
   - Use whatever integer helper the file already has.
   - Leave the `attackDuring === 'recovery'` rule (~71) alone.
5. **`src/systems/survivalWave.js`**, comments only: reword the two `BOSS-UNSTICK-1` comments to say the Maw's stall clock (`capitalBossEncounters._stepMawStall`) owns boss pressure.

**Not in this job:**
- no `wingGate` change;
- no Maw motion channel (`transitMotion`);
- no top-up Wasps, and no new event to `survivalWave`;
- no enrage multiplier;
- no attacker cap.

## Checks
New `test/swarm-maw-stall-pressure.test.mjs`. Reuse the helpers in `test/rc-02-iron-maw-boss-score.test.mjs` for the system half.
- Pure score half: drive `stepCapitalBossFight` for the iron-maw score with a fixed boss hull, and assert:
  - act index stays 0 while `stallTicks < 1800`;
  - at 1800 or more it becomes 1, and a wing request for `maw_screen` is emitted;
  - at 4500 or more it becomes 2;
  - with `stallTicks` undefined it never advances, however long the fight runs (the Adventure path).
- System half: a capital system with a `swarm:` fight id and one with an Adventure id, both with a constant-hull boss. Assert:
  - `mawStallTicks` counts only for the Swarm fight;
  - a hull drop resets it to 0 and delays act II;
  - an unstarted or suspended record does not count;
  - a save/restore round trip keeps `mawStallTicks`.
- Run through the watchdog only, with at most 8 files per call:
  `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 test/swarm-maw-stall-pressure.test.mjs test/capital-boss-score-contract.test.mjs test/rc-02-iron-maw-boss-score.test.mjs test/w2-maw-feed.test.mjs test/swarm-maw-aftermath.test.mjs test/maw-recovery.test.mjs test/capital-boss-save-roundtrip.test.mjs`
  - Then find the capital-boss validator test (`git grep -ln "validate" test | grep -i capital`) and run it the same way.
  - All must pass unchanged except your new file.
- `npm run -s check:sim` must print sha `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e`, because the opening flight has no Maw.
- Replays: run `node scripts/engine/behaviour-lock.mjs check --jobs=2`.
  - The lead's check of the HEAD you start from is in `C:\Users\93rob\AppData\Local\Temp\claude\d586cbbc767bf284\e4f226d9-5a00-4f1c-b6fe-143b669f7d61\scratchpad\bl-848c.txt`; compare against it.
  - Only a Swarm replay that sits in a Maw fight for 30 s or more without hurting it may move. The likely candidates are `boss-iron_maw` and maybe `swarm-r4`/`swarm-r12-tape`.
  - Re-record exactly the moved ones with `node scripts/engine/behaviour-lock.mjs record --only=<ids>`. Run `check --only=<ids>` twice, and both runs must pass. Commit the re-recorded `.expected.json` files in the same commit, and say which moved and why.
  - If an Adventure replay or a non-boss replay moves, that is a bug in your change: fix it.
- Do not boot the game or take captures.

## Report
Lead with done or not done. Give the commit sha, the replays you re-recorded (or "none moved"), and anything you could not verify.
