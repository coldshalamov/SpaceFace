# LEFTOVERS-1 — finish and land the stranded UI and dead-path edits

Seat: ZCode (GLM). Small packet: commit early. The working tree holds UNCOMMITTED edits from an earlier ZCode
popup-polish pass and DEAD-PATHS-1 (dead-code cleanup). Files (only these): src/ui/accessibility.js,
src/ui/commsRadial.js, src/ui/labelCase.js (new), src/ui/orrery/commsLayouts.js, src/ui/orrery/saveSortieTape.js,
src/ui/orrery/typeGovernor.js, src/ui/screens/codex.js, src/ui/screens/gameOver.js, src/ui/screens/missionLog.js,
src/ui/screens/motionAsk.js (deleted), src/ui/screens/sandbox.js, src/render/uiStage.js, src/systems/alienEcology.js,
src/systems/emergentPrimitives.js, src/data/swarmHangar.js, src/systems/swarmHangar.js, scripts/check-ui-screen-imports.mjs,
scripts/lib/uiBenchCatalog.mjs, scripts/lib/bench/scenarios/feel.shove_magnitude.mjs, styles/intro.css, styles/kit.css,
and their tests: test/accessibility-settings-parity, crucible-swarm-screens, emergent-arpg-primitives,
pkg3-swarm-shop-tree-pacing, pkg5-polish-focus-audio, pq-210-07-motion-ask, rc-473-front-door, swarm-drops,
ui-type-governor, ui-stage-berth-prewarm, load-style-02-quiet-js-behind-veil (.test.mjs).
DO NOT touch src/ui/hud.js, src/ui/uiRoot.js, src/main.js, electron/*, src/core/*, src/render/renderer.js (other
agents are editing them).
1. `git diff -- <file>` each; run every listed test plus `node scripts/check-ui-screen-imports.mjs`.
2. Make them green: a test that pins removed dead code gets rewritten to the new rule (say so in its message); a
   real breakage gets fixed. For screens you changed, shoot them: `node scripts/ui-bench.mjs --shot=<id>` and open
   the PNG.
3. Commit by exact path (`git add -- <paths>`; never add -A/reset/restore/stash/checkout -- ./clean), push. RECEIPT.md
   with raw test output. Never end your turn before the receipt.
