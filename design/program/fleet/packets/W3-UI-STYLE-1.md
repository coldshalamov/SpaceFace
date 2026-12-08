# W3-UI-STYLE-1 — one ensureStyle helper (waste audit W15)

Seat: deepseek. Build it, commit by exact paths. Do not push. No game boots.
Checklist row: Waste convergence (.devshots/waste-audit-2026-12-08.md): one system instead of copies; delete the old ones in the same commit.

Changes: 36 private injectStyle helpers (src/ui/orrery/barReplyDial.js:50, chainBeam.js:136, crestOrbit.js:150, deathDial.js:64, footprintDial.js:341, helpInstruments.js:225, helpRig.js:265, hullRing.js:40, hullSchematic.js:75, ledgerTape.js:98, routeOrrery.js:83, saveFilmstrip.js:75, saveSortieTape.js:64, slotJig.js:39, station-shipworksLayouts.js:44, waveform.js:47, yardCarousel.js:37, plus 7 in flight panels and 12 in screens/layouts) and 107 `style.id = STYLE_ID` injections. Create src/ui/kit/style.js exporting ensureStyle(doc, id, css) with the shared guard (`if (!doc?.head || doc.getElementById(id)) return`, create style, set id, textContent, append). Replace every private helper and every inline injection; keep each component's CSS constant where it is. Delete the private helpers in the same commit. Fan out in-process: read W15 section in .devshots/waste-audit-2026-12-08.md for the exact files and lines, then split the work into disjoint file sets and run them as parallel subagents (at most 6, never two on one file, no game boots in subagents). ONE tester (you, after they finish) runs the checks sequentially so this adds no processes. Other packets run at the same time on other families; a file that is dirty is skipped and reported.

Number: private injectStyle definitions 36 -> 0; one definition in src/ui/kit/style.js; the look of every screen is unchanged (same ids, same CSS).

Budget: 60 minutes (the runner stops at 60; commit each finished file group as you go so a stop never strands work).

## Files
src/ui/kit/style.js (new), test/ui-kit-style.test.mjs (new: two components mount without duplicate style ids), and the UI files the audit lists. The look must not change: same style ids and CSS text.

Shared checkout: several agents edit this folder at once. Before editing any file run `git diff --quiet -- <file>`; if it is not clean, someone else has uncommitted work there: skip that file and list it in the receipt. Preserve line endings (`file <path>` before and after; some src files are CRLF). Never run git reset, restore, checkout --, clean, stash, merge or rebase; stage exact paths and commit with `git commit -m "<msg>" -- <paths>`. Check through `node scripts/test-kit/own-tree.mjs --own=<your files> -- <command>`; a red that shows only without --own is someone else's in-flight work.

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Check
node --test the new test and the existing UI tests that import a touched file (git grep -l), at most 8 per call. Then `node scripts/ui-bench.mjs --shot=<id>` is NOT required; this moves no pixels. check:sim:quick is untouched (UI only) but run it once at the end through own-tree to confirm.

## Do not touch
src/core/simLaneMain.js, src/systems/input.js, src/render/telekinesisVfx.js, src/render/bloom.js, src/systems/flight*.js, src/core/registry.js, src/runtime/* unless the audit names them for this family and the file is clean. Anything outside this family.


## Resume (lead, 12-08 13:25)

A previous run of this packet was cut off before it committed, when the shared OpenCode service restarted (12:35 and 13:06). Its edits are still uncommitted in the working tree.

1. Run `git diff -- <each file this packet names>` first. Hunks that do what this packet asks are that earlier run's work: review them, finish what is missing, run the checks, and commit them by exact path. Hunks that do not match this packet's intent belong to other agents: leave them.
2. If a job in this packet is already landed (`git log --oneline -5 -- <its files>` shows it), skip it.
3. If an earlier hunk is wrong and you cannot finish it in this run, remove only that hunk, so nothing half-done stays in the tree.
