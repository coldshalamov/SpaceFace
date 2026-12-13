# The title and the Run Over screen look like this game, not a web app

**Player today.** Title: rounded dark glass door cards, key-chip rows, a dead greyed Load button and two different smiley
implementations (src/ui/orrery/titleDoorsLayouts.js:22-24 PLATE_IMG punk-smiley-spray-white.png and src/ui/views/menuFrames.js:72-73
createBrandMark 'title' punk-mark.webp). Run Over: a SaaS stats dashboard (tiles, "Your build" card, "Last 5 hits", an upsell line
from src/data/barks.js:3615 otherDoorHint, "Ended early, so this run is unranked" at src/ui/screens/crucible.js:4645), and the logo
spray-in that already exists (styles/brand-mark.css:20-25 .sf-mark--spray) is never used: crucible.js:4627 calls
createBrandMark(doc,'death') without {spray:true}.

**Targets (open them):** .devshots/ast/imagery/target-title.png and target-run-over.png. Match the *ideas*, built from the game's
real assets and CSS, not by pasting the concept image:
- Title: the two doors are freight-bay doors in a hangar wall — Swarm and Adventure each a lit threshold with its door name in a
  stencil display face with spray/brush emphasis on the focused door; the parked ship and the spray smiley on the shutter; LOAD /
  SETTINGS / HELP as plain stencil words; Load is either live (a save exists) or absent, never greyed. One smiley implementation:
  keep createBrandMark (menuFrames.js) and delete the PLATE_IMG path.
- Run Over: big stencil headline, three figures (round, kills, time), one build line, PLAY AGAIN as the one hazard-painted
  chamfered button with its key, then plain words for the rest. The smiley sprays in (spray:true) on every result, win or lose,
  never swapped for a portrait. Punk second-person copy: "Twenty seconds. No kills. You walked." / "Round 7. They got you." No
  upsell line, no "unranked" clerk sentence (a quit run can say "You walked." and that is all).
- Type: one stencil display face for hero words only (SPACEFACE, door names, RUN OVER, round numbers); body stays Instrument Sans,
  figures Spline Sans Mono. Use the Field Hardware tokens (assets/ui/kit/kit/fh.css: warm amber and bone, printed-and-lit edges).

**Files:** src/ui/screens/mainMenu.js, src/ui/orrery/titleDoorsLayouts.js, src/ui/views/menuFrames.js, src/ui/screens/crucible.js
(run-over region only), src/data/barks.js (run-over lines only), styles/brand-mark.css, styles/crucible.css, focused tests.
crucible.js and brand-mark.css carry an earlier agent's uncommitted edits: `bash scripts/fleet/own-commit.sh begin src/ui/screens/crucible.js styles/brand-mark.css`
BEFORE editing and commit them with own-commit.
**Check** `node scripts/ui-bench.mjs --shot=<title id>` and the run-over shot id (see scripts/ui-bench.mjs --help), open the PNGs,
fix what you see, then `--walk` the controls on both screens (keyboard, controller focus order). · tier 2 · ui · 90 min
