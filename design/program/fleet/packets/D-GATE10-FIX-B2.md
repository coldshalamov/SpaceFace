# D-GATE10-FIX-B2 — BATCH: the Motion setting is the one switch everywhere, stale test pins, and the sim stops reading the page

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md. Do not push. No game boots.
Checklist row: pre-push gate 10 (Opus refuters). Full verdicts are in .devshots/director/gates/gate10.md. Read the section named for each job before building it; the refuter gives the exact lines.

Changes: every job below, each built by its own subagent, refuted by a fresh one, and committed on its own with its [fh2:<job id>] tag.
Number: every job LANDED or REVERTED with the refuter's reason; `npm run -s check:sim` stays exact.

Budget: 60 minutes.

Every job keeps `npm run -s check:sim` exact (replays: exact). If a job would move check:sim, revert it and say so.

Owner rule behind jobs 1-3 (advisor call 3): the in-game Motion setting (`html.sf-reduce-motion`, written by applyMotionPreference in src/ui/accessibility.js) is the ONE switch for reduced motion. No stylesheet or script reads the Windows `prefers-reduced-motion` flag directly. A player whose Windows animations are off but whose Motion setting is Full gets full motion.

## Job 1 — gate10-motion-tokens: the station token sheet obeys the Motion setting (gate10.md, sections 316c5c305b3 and 671acd267f4)
Files: assets/ui/kit/tools/build_tokens_css.py, assets/ui/kit/tokens/tokens.css, test/motion-setting-is-the-one-owner.test.mjs
- In build_tokens_css.py:126 emit `html.sf-reduce-motion {` in place of `@media (prefers-reduced-motion: reduce) { :root {`, drop the extra closing brace, and regenerate tokens.css with the generator (do not hand-edit tokens.css unless the generator cannot run; then make the identical change by hand and say so).
- In the test, add assets/ui/kit/tokens/tokens.css (and any other assets/ui stylesheet the game loads at runtime: check styles/kit.css @imports and src/ui/station/stationStyles.js) to the files it walks.
- In the same test (line 44), restore `document` the same way matchMedia is restored: `if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;`.
Checks: test/motion-setting-is-the-one-owner.test.mjs green, and `git grep -n "prefers-reduced-motion" -- assets/ui/kit/tokens` returns nothing.

## Job 2 — gate10-motion-tests: tests drive the Motion setting, not the Windows flag (gate10.md, sections 671acd267f4 and 316c5c305b3)
Files: test/kit.test.mjs, test/intro-signal-remix.test.mjs, test/popup-motion-contract.test.mjs, test/a11y-threat-halo-strobe.test.mjs
- kit.test.mjs:128-140 "reduced motion is a named synchronous cut with no scheduled work": replace env.reduce(true) with env.html.classList.add('sf-reduce-motion').
- intro-signal-remix.test.mjs:209-214: fixture({reduced:true}) puts sf-reduce-motion on html. Drive the preference change by removing the class and calling f.mutate(f.html); the module no longer listens for the media 'change' event.
- popup-motion-contract.test.mjs:1-3, :28 and a11y-threat-halo-strobe.test.mjs:1, :25: reword the headers to say the Motion setting (html.sf-reduce-motion) is the one switch, and rename assertDualGuards to assertMotionSettingGuard (update every call).
- Tests only. Never edit src.
Checks: all four files green through own-tree.

## Job 3 — gate10-check-scripts: check scripts and the check list follow the new rule (gate10.md, sections 671acd267f4 and 1134cf82ae4)
Files: scripts/check-massline2.mjs, scripts/check-data-states.mjs, scripts/check-map-information-depth.mjs, package.json
- check-massline2.mjs:215, check-data-states.mjs:188-204, check-map-information-depth.mjs:1024: change each pattern that requires the `prefers-reduced-motion` media query to match `html.sf-reduce-motion …` instead, with "owner rule (advisor call 3)" in the assertion message.
- package.json:676: delete test/flight-footage-worker-encode.test.mjs, test/flight-footage-software-readback.test.mjs and test/flight-footage-videoframe.test.mjs from the `check:runtime-maturity` command (those files were deleted). package.json is often dirty: use `bash scripts/fleet/own-commit.sh begin package.json` before editing and commit only your lines.
Checks: run each of the three scripts with node (they are static file readers) and `npm run -s check:runtime-maturity`, all through own-tree.

## Job 4 — gate10-stale-pins: two tests pin rules that landed changes replaced (gate10.md, section e612b27bdf7)
Files: test/pro-status-d7.test.mjs, test/ovh-04-swarm-census.test.mjs
- pro-status-d7.test.mjs:66-67: assert.equal(HAZARD_TOTEMS_DEFAULT_ON, true) and retitle to '...radius 24, and the flag is on (owner 12-08: lands ON)'.
- ovh-04-swarm-census.test.mjs:89-97: add `|| data?.hazardTotemOwner === HAZARD_TOTEM_OWNER` (import HAZARD_TOTEM_OWNER from src/systems/hazardTotems.js) to the foreign-body allowlist. Then look at what else it lists as foreign (world.discovery poiXpBySector/poiCapNotified, heckler drone, volatile barrel, gong). Each of those is a deliberate Foundry or Swarm prop or record that landed on purpose: allow each one by its owner tag, with the landing commit named in a comment (`git log -5 --format='%h %s' -- <its src file>`). Never search history with -S, -G or --all.
Checks: both files green through own-tree.

## Job 5 — gate10-moment-viewport: the simulation stops reading the page window
Files: src/systems/momentDetector.js, plus the one file that builds the helpers object momentDetector receives (find it: `git grep -n "worldToScreen" -- src/runtime src/main.js src/render src/ui src/core`), plus test/moment-detector-viewport.test.mjs (new)
- momentDetector.js `_framingSafe` (around :219-223) reads `typeof window` and `window.innerWidth/innerHeight` inside src/systems. That breaks the architecture law (the simulation never touches the DOM) and makes `npm run check:arch` fail at HEAD.
- Read the viewport size from the helpers object instead: `this.helpers.viewportSize?.()` returning `{width, height}`, and return false when it is missing (exactly as the window check does today). Add viewportSize to the place that already supplies worldToScreen, reading window size there (that file is main-thread code).
- Behaviour must not change in replays: replays run without helpers, so the check returns false there just as it does today. check:sim stays exact.
Checks: the new test (with no viewportSize helper `_framingSafe` returns false; with one it uses that width and height), `npm run -s check:arch` no longer lists momentDetector.js, and check:sim through game-lock.

## Job 6 — gate10-hud-reds: four HUD tests red at HEAD get their real cause (gate10.md, section 577ce002208)
Files: test/hud-flight-attention.test.mjs, test/objective-edge-arrow.test.mjs, plus src only under the rule below
- Red at HEAD: hud-flight-attention 'receipt taxonomy rejects Target and danger' (:326); objective-edge-arrow 'a Swarm incoming warning clears the visible crate label' at 960x540 and 390x844 (:391); objective-edge-arrow 'an entering visible presentation caption reserves its measured box while transparent' (:550, the caption never gets the `show` class).
- For each: find the commit that turned it red with `git log -8 --format='%h %s' -- <the src files the test imports>`. If the test pins an old rule that a landed change replaced on purpose, rewrite the test to the new rule and name the commit in its message. If a player would feel it (a caption that never shows on the first event), fix the src only if the file is clean (`git diff --quiet -- <file>`), the fix is 20 lines or fewer, and check:sim stays exact; otherwise describe the exact fix in the receipt.
Checks: both test files through own-tree.

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use own-commit.sh (PROTOCOL.md rule 2) or skip it and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some src files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Stage exact paths and commit with `git commit -m "<msg> [fh2:<job id>]" -- <paths>`. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/ui/hud.js, src/ui/accessibility.js, index.html, src/core/entityIndexRead.js (W3-INDEX-READ-2 owns it), and anything outside each job's files.
