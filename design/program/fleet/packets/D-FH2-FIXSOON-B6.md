# D-FH2-FIXSOON-B6 — BATCH: "1 unit" wording, the narrow-phone level-up card header, the Swarm Pilot Tree test

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md (commit each job the moment its checks pass; at minute 40 start nothing new). Do not push. No game boots.
Checklist row: gates 17, 20 and 21 fix-soon findings (.devshots/director/gates/gate17.md, gate20.md, gate21.md).

Changes: three small file-disjoint jobs below, each built by its own subagent, refuted by a fresh one, and committed on its own with its [fh2:<job id>] tag.
Number: every job LANDED or REVERTED with the refuter's reason; each job's named tests pass at HEAD plus the batch through own-tree.

Budget: 45 minutes. Commit each job as soon as it is green; never hold a finished job for the others.

## Job 1 — fix6-pilot-card-phone-css: the tallest level-up card's header stops sliding under its art on narrow landscape phones
Files: src/ui/pilotCardsCss.js
- Gate 20 measured this on the real screen: on landscape phones narrower than about 760 px (740x360, 667x375), the card with the Power chip has a header taller than its grid row, so its art panel draws over the rank pips and the 'Rank 3 of 3' tag wraps under the art.
- Add exactly this inside the landscape block that starts near line 221 (the refuter injected it into the real screen and measured both dealt hands at 1536x864, 1280x720, 844x390, 740x360 and 667x375: no overlap, no right-edge clipping, art panels aligned, desktop unchanged):
  `.pc__top { min-height:57px; } .pc__where { flex:1 1 0; min-width:0; } .pc__branch { overflow:hidden; text-overflow:ellipsis; }`
- Touch nothing outside that landscape block.
Checks: `node --check src/ui/pilotCardsCss.js`; test/swarm-ranked-cards.test.mjs and test/ovh-01b-level-up-cards.test.mjs through own-tree.

## Job 2 — fix6-one-unit: one unit of iron reads "1 unit", never "1 units"
Files: src/data/heliosFirstIronContact.js, test/helios-first-iron-homebound.test.mjs, src/systems/shipLedger.js (and its own test only if one pins the plural)
- heliosFirstIronContact.js:201 builds `${qty} units of unsealed iron aboard.` With exactly one free iron the Helios buyer reply reads "1 units". Use `unit` when qty is 1, `units` otherwise. The test at test/helios-first-iron-homebound.test.mjs:211 builds the literal `${change.free} units of unsealed iron` for a free:1 case: make it expect the singular for 1.
- shipLedger.js (~line 455, the Bought/Sold row) can read "Bought 1 units". Apply the same singular rule where the quantity and the word 'units' are joined. Read the code first; change only the wording, never the numbers.
- `git grep -n "1 units" -- src test` afterwards must find nothing you left.
Checks: test/helios-first-iron-homebound.test.mjs, test/helios-first-iron-contact.test.mjs, test/helios-first-shift-return.test.mjs and every test that `git grep -l shipLedger -- test` names (at most 8 per call) through own-tree.

## Job 3 — fix6-pilot-tree-swarm-test: the rule "Swarm never deals Ricochet or Gold Thread" gets a real test
Files: test/ovh-01a-pilot-tree.test.mjs, test/progression-pilot-tree-screen.test.mjs (tests only; never edit src)
- 240f0fdf73b moved the capstone test's pilot from { gunner: 5 } to { bruiser: 5 }, so its `goldThreadSeen === false` check can no longer fail: with zero Guns points Gold Thread is never dealt. Nothing tests the filter at src/systems/runSession.js:961 any more, and nothing ever tested Ricochet's side of it.
- In test/ovh-01a-pilot-tree.test.mjs add a Swarm loop over seeds 1-40 with the pilot at { gunner: 5 } holding real Guns nodes (gunner_steady_hands, gunner_hollow_point, gunner_drum, gunner_spin_up, gunner_execution), and assert drawPilotOffer never returns gunner_ricochet or gunner_gold_thread. Keep the bruiser capstone check as it is.
- In test/progression-pilot-tree-screen.test.mjs add one assertion: a Swarm run whose pilot holds ['gunner_drum','gunner_ricochet'] lists gunner_ricochet in readPilotTree(...).nodes.
- Prove the new loop can fail: temporarily delete the filter at runSession.js:961 in your head (read the code path), or run the loop against a copy; never commit a src change.
Checks: both files through own-tree.

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use scripts/fleet/own-commit.sh (PROTOCOL.md rule 2) or skip the job and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add` a path that is not your job's. Commit only with paths: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`; a bare `git commit` takes every other agent's staged files. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/systems/runSession.js, src/ui/screens/pilotTree.js, src/ui/hud.js, and anything outside each job's files.
