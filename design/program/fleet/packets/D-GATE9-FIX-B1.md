# D-GATE9-FIX-B1 — BATCH: gate 9's exact fixes for words, settings, the loading card and stale tests

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md. Do not push. No game boots.
Checklist row: pre-push gate 9 (Opus refuters). Full verdicts are in .devshots/director/gates/gate9.md. Read the section for each job's commit before building it, because the refuter gives the exact lines.

Changes: every job below, each built by its own subagent, refuted by a fresh one, and committed on its own with its [fh2:<job id>] tag.
Number: every job LANDED or REVERTED with the refuter's reason; `npm run -s check:sim` stays exact.

Budget: 60 minutes.

These go into the show build, so every job keeps `npm run -s check:sim` exact (replays: exact). If a job would move check:sim, revert it and say so.

## Job 1 — gate9-kiln-line: Madame Kiln's round-one line reaches the player (commit 43189bfcdd8)
Files: src/ui/swarmJuiceHud.js, src/ui/alerts.js, test/swarm-juice-kiln-open.test.mjs (new)
- In swarmSlamBanner (swarmJuiceHud.js:165-173), let wave 1 through the subIsKiln gate, so Kiln's line "Doors open, darling. Do try." shows on the round-one card. The gate file has the exact expression.
- In alerts.js:479, the /^survival:w\d+:open$/ filter hides the opener for every survival ruleset. Gauntlet ('scored') still shows its mode card and needs its opener. Scope the filter to Swarm rulesets only, reading the ruleset from what the presenter already has.
- Do NOT touch src/systems/survivalAnnounce.js (another agent has it dirty). Moving the announcer stop to its source is a later job.
- Test: on the round-one card, Kiln's line is present in Swarm, and the Gauntlet opener still passes the filter.
Checks: the new test plus the existing swarm juice and alerts tests (find them with `git grep -l swarmSlamBanner -- test` and `git grep -l "survival:w" -- test`).

## Job 2 — gate9-autofire-key: the Auto-fire rebind row works (commit cd30f4533ff)
Files: src/systems/input.js, src/ui/screens/settings.js, test/input-autofire-sampled-edge.test.mjs (new)
- On the default worker lane, a key bound to 'autoFire' does nothing. Add 'autoFire' to SAMPLED_EDGE_ACTIONS (input.js:428-431) so a bound key queues a sampled press, as the wheel tap does.
- check:sim must stay exact. If it moves, put input.js back and instead delete the Auto-fire row from the Settings controls list (settings.js:279), and say which one you did.
Checks: the new test (a bound autoFire key produces one sampled press), the existing input tests that `git grep -l SAMPLED_EDGE_ACTIONS -- test` finds, and check:sim through game-lock.

## Job 3 — gate9-words: first-hour word fixes (commits 3f620ca61e7, 06a9d8e53c4)
Files: src/data/factions/fulfillment.js, src/data/heliosFirstIronContact.js, src/data/achievements.js, src/systems/vonnFreightLoss.js, src/systems/scanReveal.js, src/data/shipLedgerTemplates.js
(Find the real paths of vonnFreightLoss, scanReveal and shipLedgerTemplates with `git ls-files | grep -i <name>`, and list them in the receipt. Skip any file that is dirty.)
- fulfillment.js:120: the destinationLabel reads 'Sump at Helios (Ruined Cache Station)', but the station is Ash Cache. Change it to 'Sump at Ash Cache (Ruined Cache Station) — tow it into the berth'.
- heliosFirstIronContact.js:201: `${qty}u unsealed iron aboard` becomes `${qty} units of unsealed iron aboard. Helios Market buys it — separate from your ticket pay.` (exact text in the gate file).
- The other player-visible "u" leftovers listed in the gate file (vonnFreightLoss.js:188-191, scanReveal.js:125, shipLedgerTemplates.js:54-57) read "units" too, with one word for one meaning.
- achievements.js:135: 'Rope another body with the Rope.' becomes 'Rope another body.'
- Leave missionConditions.js alone: it is sim-side. Name it in the receipt for a later job.
Checks: `git grep -n` that each old string is gone, the tests that import these files (at most 8 files), and check:sim through game-lock.

## Job 4 — gate9-loadcard-tk: the cold-boot loading card keeps teaching Telekinesis (commit 3f620ca61e7)
Files: src/ui/loadingFlightCard.js, test/loading-flight-card-cold-boot.test.mjs (new)
- index.html:452 shows a Telekinesis row on the static boot card. At mount, loadingPresenter.js:1518 repaints the card from flightCardRows(state), which adds Telekinesis only when telekinesisOwned(state) is true. So on a cold boot the row vanishes.
- Make flightCardRows also teach Telekinesis on a cold boot (no run set and no pilot record loaded). Keep hiding it on an Adventure launch where the pilot does not own it.
- Do not edit index.html or loadingPresenter.js.
Checks: the new test (cold-boot rows include Telekinesis; an Adventure pilot without it does not) and the existing loading-card tests.

## Job 5 — gate9-vfx-tests: vfx tests read the lean pool (commit 843ad91893c)
Files: test/vfx-priority-admission.test.mjs, plus the other vfx test files the gate file names for 843ad91893c (tests only)
- The lean-effects flip left 5 of 13 tests red at HEAD. Change the live-count and spawn assertions to read the lean pool: system._leanEffects.liveCount('shard'|'streak'|'puff') and _leanEffects.stats.spawns.
- Tests of legacy-only mechanics, such as packed slots, are deleted, with the reason in the commit.
- Never edit src.
Checks: those test files through own-tree, all green.

## Job 6 — gate9-baseline: the off-switch baseline drops switches that are now on (commits a2ba67f4caa, a458c5936bd)
Files: test/fixtures/off-switch-baseline.json, test/no-new-off-switches.test.mjs, src/ui/hudLeanInputs.js (comments only)
- Delete the PASSES_LEAN_DEFAULT and PRESENTATION_LEAN_DEFAULT entries from the baseline and from FROZEN_BASELINE. Change no other entry.
- Reword the hudLeanInputs.js:9-10 and :29 comments to say lean is the default. Change no code.
Checks: test/no-new-off-switches.test.mjs green.

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, someone else has uncommitted work there: skip that file and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some src files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Stage exact paths and commit with `git commit -m "<msg> [fh2:<job id>]" -- <paths>`. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/systems/survivalAnnounce.js, index.html, src/ui/loadingPresenter.js, and anything outside each job's files.
