# PACKET FH2-CONVERGE-REROLLS-TRACK-RETIRED (fh2-converge-rerolls-track-retired)

Changes: src/data/swarmHangar.js, test/swarm-hangar-rerolls-retired.test.mjs, test/fb-swarm-hangar-bank.test.mjs, test/swarm-hangar-hull-rack.test.mjs, test/crucible-swarm.test.mjs
Number: node --test test/swarm-hangar-rerolls-retired.test.mjs (plus the three hangar tests) passes; check:sim:quick hash unchanged
Budget: 20 minutes

## Rules
- Shared checkout: several agents edit this folder at once. Edit only the files named in Changes.
- Commit by path only: git commit -m "<msg> [fh2:fh2-converge-rerolls-track-retired]" -- <paths>. Never git add -A or commit -a.
- Never push. Never git reset, restore, checkout --, stash, clean tree-wide. Never merge or rebase.
- Done means ON and wired on the ordinary route; no off-by-default switch, no second path.
- Never write the word demo anywhere.
- Test through: node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>. No game boots.
- Stop at the budget: commit, or revert your own hunks and give two lines why.

## Brief

# fh2-converge-rerolls-track-retired: The Swarm Hangar never sells Rerolls

- **Player gets:** The Swarm door's Hangar lists only tracks that change a run; no Bounty buys a Rerolls rank the run ignores.
- **Feel / skill / environment:** Feel: honest shop. Skill: none. Environment: none.
- **Design call:** Advisor call 3: "The Swarm setup screen must not sell Rerolls or a Perks loadout the run ignores." The code half has LANDED: `'rerolls'` is already in `RETIRED_STAT_TRACK_IDS` (`src/data/swarmHangar.js:22`) and `activeHangarTracks()` already filters it. What is left is two stale lines and a test. Saved ranks: `migrateHangar` keeps `ranks.rerolls` untouched and `hangarRerollState` reads it, but `runSession` zeroes hangar ranks so it never reaches a run; the rule for a retired track is the same as plating/shield/war_chest/broker/magnet: the rank stays on the profile as a service mark, is ignored, and is never refunded. The Perks row is deleted by `fh2-feel-swarm-curve-10`, not here.
- **Build:**
  1. Fix the doc comment at `swarmHangar.js:205` (`rerolls ... stays live`) to say rerolls is retired with the five stat tracks.
  2. Add `test/swarm-hangar-rerolls-retired.test.mjs`: `activeHangarTracks()` has no `rerolls`; `isRetiredHangarTrack('rerolls')` is true; `migrateHangar({ranks:{rerolls:3}})` keeps rank 3 unchanged (message: "rerolls are retired: the run never reads them, the saved rank is a service mark").
  3. Fix any hangar test that still buys a Rerolls rank (Grep `rerolls` in the three tests below).
- **Files:** `src/data/swarmHangar.js`, `test/swarm-hangar-rerolls-retired.test.mjs`, `test/fb-swarm-hangar-bank.test.mjs`, `test/swarm-hangar-hull-rack.test.mjs`, `test/crucible-swarm.test.mjs`. **Lane:** sim
- **Deletes:** The stale comment and any test that buys the dead track.
- **Done means on:** The Swarm door Hangar lists only tracks that change a run.
- **Check:** node --test on the four tests above; npm run -s check:sim:quick (exact: comment and test only).
- **Budget:** 20 minutes. **Seat:** zcode
- **Depends on:** none
- **Wave:** 0



## Resume (lead, 12-08 13:25)

A previous run of this packet was cut off before it committed, when the shared OpenCode service restarted (12:35 and 13:06). Its edits are still uncommitted in the working tree.

1. Run `git diff -- <each file this packet names>` first. Hunks that do what this packet asks are that earlier run's work: review them, finish what is missing, run the checks, and commit them by exact path. Hunks that do not match this packet's intent belong to other agents: leave them.
2. If a job in this packet is already landed (`git log --oneline -5 -- <its files>` shows it), skip it.
3. If an earlier hunk is wrong and you cannot finish it in this run, remove only that hunk, so nothing half-done stays in the tree.
