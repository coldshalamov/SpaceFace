# FH1-DEV-FLAG-BUILD-TIME — the player bundle ships no dev-only code

Seat: zcode (builder).

Changes: the shipped game stops carrying dev-only screens and dev-gated code. Today `scripts/build-bundle.mjs` defines `__SPACEFACE_DEV__: 'false'`, but `SF_DEV` in `src/core/devMode.js` is a computed `const` exported to other modules, and esbuild does not fold an imported binding. So the bundle still holds `Ld&&AW.push({path:"./screens/sandbox.js",...},{path:"./screens/physicsVenues.js",...})` (in a `build/web/chunk-*.js`) and still writes `build/web/sandbox-*.js` and `build/web/physicsVenues-*.js` chunks. The shipped value is `!1`, so a player never runs them; the job makes the build drop them.
Number: dev-only chunks in `build/web/` (files matching `sandbox-*.js` or `physicsVenues-*.js`, plus files containing the string `Move the world.`): 2+ → 0. Bundled JS size before and after (the build prints it: "bundled JS (minified + tree-shaken): 40.05 MB").
Budget: 90 minutes.

## Design call (made by the lead; do not reopen)
Fix it in the build, never at call sites (no `typeof __SPACEFACE_DEV__` sprinkled into modules):
1. In `scripts/build-bundle.mjs`, add an esbuild `onLoad` plugin for the path ending `src/core/devMode.js` that returns a source where `SF_DEV` is the literal `false` (`const SF_DEV = false;` and the same exports: `SF_DEV`, `IS_DEV`, `devSurfacesOpen` returning `false`, and every other export devMode.js has today with its player-build value). Read devMode.js in full first and keep every export name.
2. Build once (`node scripts/build-bundle.mjs`, about 1 minute) and check the number. If esbuild still keeps the `X&&...push(...)` branch because it does not inline an imported `const` literal, fall back to this: also mark the devMode module `sideEffects: false` and use esbuild's `define` for the identifier only where it is safe; say in the report which variant worked and paste the before/after grep.
3. `src/core/devMode.js` itself changes only if the plugin needs a stable marker; the source run (`node`, unbundled, tests) must behave exactly as today.
4. New test `test/dev-flag-build-time.test.mjs`: a fast unit test of the plugin's transform (feed it the real devMode.js text, assert the output exports the same names and `SF_DEV === false`). Do not run a full build inside the test.

## Files
Owned: `scripts/build-bundle.mjs`, `src/core/devMode.js` (only if step 3 needs it), `test/dev-flag-build-time.test.mjs` (new).
Never touch anything else. Other builders are in `src/ui/*`, `src/render/*`, `src/save/*`, `src/systems/*`, `src/main.js`, `index.html`, `package.json`.

## Checks
- `node --check` on every edited file.
- Tests only through the watchdog, at most 8 files per call: `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 test/dev-flag-build-time.test.mjs test/dev-surfaces-hidden.test.mjs test/title-doors-route.test.mjs`, plus any test that names build-bundle (`git grep -ln "build-bundle" -- test`).
- `node scripts/build-bundle.mjs` once after the change (it is not a game boot); report the chunk list grep and the bundled size line.
- `npm run -s check:sim` prints sha `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e` (a second sha starting 63f86ca9 is telemetry; ignore it).
- No game boots, browsers or captures.

## Rules
Never `git merge`, `git pull`, `git stash`, `git add -A`, `commit -a`, tree-wide reset/restore/checkout -- ./clean. Never `grep -r` from the repo root; never `git log -S/-G/--all`. Keep each file's line endings (`git ls-files --eol <file>`). Commit by exact paths (`git add -- <new file>` then `git commit -m "<msg>" -- <paths>`); the message says what a player gets in plain words and ends with `Co-Authored-By: zcode <noreply@z.ai>`. Do not push.

## Report
Lead with done or not done; commit shas; the chunk count and bundle size before and after; which variant worked; tests with pass/fail; anything left red with proof it was red before you.
