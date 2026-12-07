# FH1-WORDS-APPLY — the first-hour words a player reads say one name per thing

Seat: DeepSeek (OpenCode). Build, test, commit by exact paths (never `git add -A`). Do not push. No game boots.

Changes: `.devshots/codex/deep-review/sweep-0107/rows/words.json` holds 60 rows `{screen, file, line, old, new, why}`
(the words pass read at HEAD this morning: berth/tether/latch/sector/spawn/warm/Massline/Gyre out; credits read
`N cr`; speed reads `m/s`; sentence case; one name each for harbor, Dock, the Line/rope, the 47-A objective, the
Helios desk). Apply every row whose file is NOT in the "Do not touch" list below (about 40 rows): find `old` at or
near `line` (`git grep -n -F`), replace with `new` exactly. If `old` is gone (already changed), skip and list it.
Where a test pins the old string, update the test to the new string. Where the same old string is produced in a
second place the row did not list, change it too and say so. Never change an identifier, a save key, a data id or
a localization key — only text a player reads. Note: the Line is now F (not "RMB / F"); right mouse is Telekinesis.

Number: rows applied: 0 → every row outside the excluded files (list applied, skipped-already-done, and refused rows).

Budget: 75 minutes.

## Check
- `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --import ./scripts/test-kit/register.mjs --test <tests that read those strings>` (≤8 test files per call; `git grep -l -F "<old>" -- test` finds them).
- the 47-A hash compare under the machine lock, `node scripts/fleet/game-lock.mjs run -- node scripts/test-kit/own-tree.mjs --own=<your files> -- node scripts/sf-sim.mjs run 47a --seed 47 --ticks 720 --inputs test/47a.inputs.json --hash --repeat 2` (once with `--own=` empty for the base, once with your files; compare the hashes; never the 20-repeat check:sim, which starved the machine 12-07 and is red until the golden re-record) stays exit 0.

## Do not touch
`src/ui/screens/{settings,crucible,crucibleDraft,help}.js`, `src/ui/swarmTeaching.js`, `src/ui/orrery/cruciblePreparation.js`,
`src/ui/orrery/settingsPreview.js`, `src/ui/{powerRail,pilotCards,pilotCardArt,pilotCardsCss,loadingFlightCard,hud,hudAttention}.js`,
`src/ui/ship/shipStats.js`, `src/ui/station/stationMissionModel.js`, `src/ui/crucibleLaunch.js`, `src/systems/input.js`,
`src/systems/onboarding.js`, `src/core/**`, `src/render/**`, `index.html` (other builders hold them now; their rows go to them).
