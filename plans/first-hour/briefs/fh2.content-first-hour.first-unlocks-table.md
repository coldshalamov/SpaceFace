# fh2-content-first-hour-first-unlocks-table: You earn something to keep in your first ten rounds

- **Player gets:** Clearing round 5 earns a Maw stencil for your ship's second panel; round 10 opens Boss Circuit and two more things; round 15 earns the foundry foreman's mark. Each shows as "Unlocked: name" on Run Over.
- **Feel / skill / environment:** Feel: a trophy for each chapter, kept across runs. Skill: the explicit unlock marks what you cleared; the implicit one (your mastery) is the feats job. Environment: none.
- **Design call:** The 12-08 ruling keeps outside-the-run unlocks as "options, never stats". Today every unlock in `survivalUnlocks.js` earns at round 10 or later, so nothing is earned in the first ten rounds. Add exactly two cosmetic rows with the existing `earn: { kind: 'waves_cleared', min: N }` kind: `unlock_mark_maw` (min 5, "Maw Stencil": a second-panel decal, no combat effect) and `unlock_mark_foreman` (min 15, "Foreman's Mark"). Round 10 already pays Boss Circuit, Wreck Ballast, One Hull and One Weapon; keep them. Cosmetic ids route through the same second panel the deed decals use (advisor call 2: deed decals go on a second panel and never erase the Hitch's personal mark); the decal asset choice and the panel overwrite fix belong to the assets and ships work, so this job only grants `cosmetics: ['mark_maw_stencil']` and `cosmetics: ['mark_foreman']` and a test that the grants are listed. The Run Over "Unlocked" line already renders any new row (`crucible.js` reads `result.unlocksEarned`). This is the thing a player keeps, so it lands early and `run-over-build-and-again` depends on it to show the earned unlock. Save key: this job adds its one new key as a row in `src/data/firstHourProfileKeys.js` (owned by `profile-keys-one-owner`) with its default, so every older save loads and gets the default; its test loads the previous shape.
- **Build:**
  1. Add the two rows to `SURVIVAL_UNLOCK_CATALOG`.
  2. Test `unlock-table` style: both earn once, are idempotent on a repeat clear, a profile without them loads, no row raises a power axis (the existing zero-power check).
- **Files:** `src/data/survivalUnlocks.js`, `src/systems/survivalUnlocks.js`, `test/swarm-first-unlocks.test.mjs` (new), `src/data/firstHourProfileKeys.js`. **Lane:** sim
- **Deletes:** none.
- **Done means on:** a Swarm run reaching round 5 on the ordinary route.
- **Check:** `node --test test/swarm-first-unlocks.test.mjs test/crucible-meta.test.mjs`; `npm run -s check:sim`.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-profile-keys-one-owner
- **Wave:** 1

## Gate 18 (12-08): the first attempt was reverted; changed approach

The first build (022ff72c364) saved both rewards silently. A player never saw them, so it was reverted.
- The Run Over plate must list every `result.unlocksEarned` row. Reuse the label lookup in resultCelebration (crucible.js ~5061-5070), because a Swarm result returns from `_mountRunOver` before resultCelebration mounts.
- Each cosmetic must be drawable and paintable on the player's Hitch on the ordinary route. This needs the deed panel (fh2-look-bodies-hitch-ghost-and-deed-panel) and a stencil drawer for each id in `STYLE_DRAWERS`.
- Land the table, the plate row and the paint path in one change, with a Run Over shot at 1280x720 and 1536x864.
- The round-30 `mark_foundry_clearance` has the same gap; close it in the same change.
