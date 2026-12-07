# FH1-COPY-LINES — HUD alerts that say what to do, in sentence case; settings that say what a choice means

Seat: ember.

Changes: plan job `content.copy-first-hour-lines`. Words only, on screens that exist today. No new features, no layout changes.

1. HUD alerts (`src/ui/alerts.js`). Every alert the player reads in flight is sentence case and, where there is an action, says it. The calls (made):
   - `SHIELDS DOWN` -> `Shield down — protect the hull`
   - `TAKING FIRE` -> `Taking fire`
   - `CARGO HOLD FULL` / `CARGO FULL` -> `Cargo hold full — dock to sell`
   - `OUT OF FUEL` -> `Out of fuel`
   - Heat, Line strain, gravity well and boundary alerts, wherever they are raised today (find them: `git grep -n -i -E "overheat|running hot|strain|well pull|turn back|boundary" -- src/ui src/systems src/combat`): `Running hot`, `Line straining`, `Well pull`, `Turn back`. Only rewrite alerts that already exist; do not add new ones.
   - Any other ALL-CAPS alert text in alerts.js becomes sentence case. Keep numbers, credit and key names exactly as they are (`CR`, key prompts from bindings).
   `VOICE_OWNED_ALERT_TEXTS` in alerts.js and the matching de-duplication in `src/ui/toasts.js` must list the new texts (keep the old ones in the list only if some other emitter still raises them: check with git grep), so the one-voice rule still holds and nothing speaks twice.
2. Settings (`src/ui/screens/settings.js`). The graphics preset choices and the frame-cap choices each get one short plain description of what the player gets, e.g. Low `Smooth on laptops`, Medium `Balanced`, High `Best look; needs a strong graphics card`; frame cap `Match your screen` / `30: saves battery` (read the real option ids and keep them; only the visible words change). Difficulty names stay Casual / Standard / Veteran.
3. The web refusal page (the page shown when the browser cannot run the game: find it with `git grep -n -i -E "webgl2? (is )?not|cannot run|unsupported browser" -- src index.html public`): plain words, what happened and what to try (another browser, update graphics drivers).

Leave out lines for features that do not exist (achievements, Endless, wagers, intercepts, Practice Yard). Boss arrival lines are another job.

Number: count of ALL-CAPS alert strings in src/ui/alerts.js before and after (`git grep -c -E "text: '[A-Z][A-Z ]{3,}'" -- src/ui/alerts.js`), after: 0; and `npm run -s check:plain-words` passes.
Budget: 75 minutes.

Files: src/ui/alerts.js, src/ui/toasts.js, src/ui/screens/settings.js, the refusal page file you find, and tests that pin the old words (git grep -l -E "SHIELDS DOWN|CARGO HOLD FULL|OUT OF FUEL|TAKING FIRE" -- test). Rewrite such a test to the new words; never delete a test that checks behaviour.

## Machine rule
This laptop's SSD link drops under heavy disk I/O and blue-screens the machine. No test sweeps, builds or game boots: at most 8 test files per test call, one call at a time. Anything that starts a browser (ui-bench) runs under `node scripts/fleet/game-lock.mjs run -- <command>`.

## Checks
- Test against HEAD plus only your own edits: `node scripts/test-kit/own-tree.mjs --own=<your files, comma list> -- node --import ./scripts/test-kit/register.mjs --test <at most 8 test files>`. A red that also fails with `--own=` empty is not yours; leave it.
- `node --check` on each edited file; `npm run -s check:plain-words`.
- `npm run -s check:sim` through own-tree must equal the `--own=` empty baseline (words must not move the simulation).
- Look once: `node scripts/fleet/game-lock.mjs run -- node scripts/ui-bench.mjs --shot=settings` and open the PNG; the descriptions read and nothing is cut.

## Rules
- Edit only the files this packet names. Other agents edit this folder at the same time.
- NEVER `git checkout --` or `git restore` a file you did not edit in this job. Never build a revert list from git status or git diff.
- Never `git merge`, `pull`, `stash`, `rebase`, `add -A` or `commit -a`; no tree-wide reset, restore or clean. Never `grep -r` from the repo root; use `git grep`.
- Re-verify every line anchor with `git grep -n` before you change it: HEAD has moved since the job was written.
- Commit by exact path (`git commit -m "<plain words>" -- <paths>`), one commit per step. If .git/index.lock is busy, retry in a short loop. Keep line endings (many files are CRLF). Do not push.

## Report
Lead with done or not done. Then the commit shas, the Number before and after, the checks with their output, and anything left and why.
