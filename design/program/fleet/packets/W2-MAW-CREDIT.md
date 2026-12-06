# W2-MAW-CREDIT — the Iron Maw only loses hull to what the player did; its pressure clock counts from the player's last hit

Seat: Claude builder (the Iron Maw fight: `src/systems/capitalBossEncounters.js`, `src/combat/capitalBossScore.js`, `src/data/encounters/capital-boss/iron-maw.js`, and the Maw tests). The design call is made below. Build exactly that. Commit by exact paths when your checks pass. Do not push.

Changes: a cloud run on the T4 (origin/master d5f4a9d56d4, issue #1324, 2026-12-06) hit the round-5 Maw once at 98.7 % hull (sim 9.5 s), then stopped firing.
- The Maw fell to 60.0 % hull by sim 30.07 s and to 22.2 % by sim 31.93 s. It was swallowing its own spent slugs and husks; every intake event carried `credit: none`.
- Act II arrived at fight tick 1800 and act III at tick 1905. Both came off those self-inflicted hull thresholds, not off the pressure clock (30 s / 75 s since the pilot's last hit).

The boss burns itself down while the player watches. The acts arrive on the wrong clock.

Number:
- Maw hull lost with no player credit in a 90 s idle fight: about 38 % → 0.
- Act II after the pilot's last hit: on the self-damage threshold → exactly 30 s (1800 ticks).
- Act III after the pilot's last hit: on the self-damage threshold → exactly 75 s (4500 ticks).

Budget: 90 minutes.

## Why (lines on HEAD; re-find them with `git grep -n` before editing)
- `src/systems/capitalBossEncounters.js` `swallowMawPayload` (~305-345), R45-MAW-CREDIT:
  - `credit` is 'full' (on or released from the Line, or an assist chain not rooted in a weapon hit), 'shot' (a chain rooted in a weapon hit) or 'none' (drift).
  - `creditScale` is 1 / 0.35 / 0.12, so drift still pays 12 % of the open bite.
  - `scanSwarmMawIntake` (~520-560) admits a drift body that moves faster than `speedAbove` (80) per step. That covers the Maw's own flung slugs (`slugs`, three per broadside), the food Wasps (`food`, one per 6 s) and husks.
- `_stepMawStall` (same file) resets `mawStallTicks` on ANY hull drop. Self-inflicted drift damage therefore keeps resetting the pressure clock. The act thresholds in `capitalBossScore.js` `shouldEnter` (`hullAtMost` 0.68 / 0.30) fire on the self-inflicted hull instead.

## Build (the design call; do not redesign it)
1. **Drift never hurts the Maw.**
   - The jaw still eats a drift body that reaches it, so the room keeps reacting. That means removal with the existing `iron_maw_swallowed` reason and the existing `capitalBoss:mawHullBite` / intake facts, so audio and VFX still fire. It deals **zero** hull damage.
   - Credit 'full' pays the full open bite. Credit 'shot' pays 0.35, as now.
   - Delete the 0.12 drift scale. Do not route a zero-damage packet through `routeCombatDamage`: skip the damage call for credit 'none' and keep the swallow.
   - The closed-jaw `mawHullBite` path already requires a Line attempt. Confirm that it cannot be reached by drift; if it can, apply the same rule.
2. **The pressure clock counts from the player's last credited hit.**
   - `mawStallTicks` resets only when the Maw loses hull to damage the player caused: the attacker is the player, or an assist chain rooted at the player (the same `readPlayerAssistChain` test the intake uses). Any other hull loss does not reset it.
   - Read the credit from the damage result or receipt the combat kernel already produces for the boss. Do not add a second damage path or a second clock.
   - Act II enters at `stalledTicksAtLeast` 1800 and act III at 4500, counted from the player's last credited hit. The hull thresholds stay as authored: a player who brings the hull down still advances the acts.
3. **The first engagement.** The clock starts when the fight starts, as now. A pilot who never fires sees act II at fight tick 1800. That is intended pressure: say so in a code comment.

## Rules
- Edit only `src/systems/capitalBossEncounters.js`, `src/combat/capitalBossScore.js`, `src/data/encounters/capital-boss/iron-maw.js` and Maw tests (`test/swarm-maw-stall-pressure.test.mjs` and any test that pins the 0.12 drift scale).
- Other builders own `src/save/saveSystem.js`, `src/core/newGameBoot.js`, `src/core/perfRuntime.js` (save warm-up delete), `src/render/feel.js`, `src/ui/floatingText.js`, `src/render/velocityLanguage.js`, `src/ui/uiRoot.js` (zcode), roster, faction-kit and cargo-continue data and systems (red-fixes builder). Stay out of them.
- No game boots, no captures, no `ui-bench`, no `behaviour-lock` (the lead runs the replays).
- Search with the Grep tool or `git grep -n`; never `grep -r` from the repo root; never `git log -S`, `-G` or `--all`.

## Checks
- Extend `test/swarm-maw-stall-pressure.test.mjs` with a headless Swarm Maw fight that has the real room running: slugs from the broadsides, food Wasps and husks. Assert:
  - one player hit at sim 9.5 s, then no player input for 90 s:
    - Maw hull after that hit never drops;
    - act II enters at exactly the hit tick + 1800;
    - act III enters at exactly the hit tick + 4500;
  - a drift body crossing the open jaw is removed with zero hull loss;
  - a body on the player's Line pays the full open bite; a shot-knocked body pays 0.35;
  - a player hit at tick T resets the clock: act II waits until T + 1800.
- Every test that `git grep -ln "capitalBossEncounters\|capitalBossScore\|iron-maw\|IRON_MAW\|mawStall\|mawHullBite" test` lists, through the watchdog, at most 8 per call:
  `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`
  Anything red must be red on HEAD too (prove it by swapping the HEAD file in, then restore and verify with `git diff --stat`), or be fixed.
- `node --check` on every touched file.
- `npm run -s check:sim` must still print sha `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e`. This is a Swarm boss change. The lead expects the `boss-iron_maw` replay to move and re-records it, so say in your report which events you expect to change.

## Report
Lead with done or not done. Give the commit sha, the Maw's hull and act ticks in the idle test before and after, what a drift swallow now does on screen and in sound, the check:sim sha, and anything still red with proof it was red before.
