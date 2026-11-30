# HUD-MARKERS-1 — moving world markers draw on one canvas, not as page elements (doc 23 W3, first slice)

Seat: Devin SWE-2.1 Max (devin3). Files: src/ui/hud.js, src/ui/uiRoot.js, src/ui/orrery/hudAdapter.js, a new
src/ui/markerCanvas.js, styles/hud.css (marker rules only), and tests. Not: src/render/** (other workers).
Frontend rule (CLAUDE.md): shoot `node scripts/ui-bench.mjs --shot=<id>` before and after, open the PNGs and look,
`--walk` the controls on screens you change. The markers must look the same.

## Why
In the busy round-6 fight (now a pinned, repeatable capture: `npm run check:backend`, cbP50 ~22 ms) hiding the whole
HUD removes ~5 ms per frame of browser style/layout/paint/hit-test (`.devshots/perf/owner-ab-lead2/owner-hide.json`
cond "hud"; trace: recalcStyle ~0.9 ms, HitTest ~0.4, layout/paint). HUD-NATIVE-1 (6087e5104e) did the safe write
avoidance (−0.4 ms, HUD mutations 48 → 41 per frame) and found the rest is genuine per-frame DOM movement: world
markers that track ships every frame (contact marks `.sf-cmark`, lock diamond/ring, lead pip, target arcs, threat
ring, objective arrows, sense pips, pro-ticks). A shipped game draws these on one overlay canvas.

## Do
1. Inventory every per-frame-moving world marker in hud.js (and hudAdapter): what it draws, where its position comes
   from, its states and colours, and any pointer interaction (most are pointer-events:none).
2. Move the non-interactive ones to one full-screen 2D canvas layer above the 3D canvas and below the HUD panels,
   drawn once per presented frame from the same data, at device pixel ratio (crisp text and lines). Keep the existing
   look (shapes, glow via shadowBlur or pre-rendered sprites, label fonts from the HUD's CSS variables), the HUD-RATE
   rate table, reduced-motion/flash settings, and colour-blind palette.
3. Interactive or text-heavy elements stay DOM. Delete the DOM path for every marker you move (one system, not two).

## Check (all required)
- ui-bench before/after shots of the flight HUD with markers on screen, opened and compared; `--walk` passes.
- `npm run check:backend` (takes the game lock itself — do not wrap; the capture is pinned: 21 ships, sim s 10–120):
  cbP50 drops (report before/after); every other line no worse. Exit 2 = machine busy → rerun when quieter.
- `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs` 18/18.
- `npm run check:sim`: top-level "sha256" equals "baselineSha256". Focused tests for every file you change.

## Continue from the first pass (2026-11-30 05:00)
The first pass stopped early after the inventory and the new module. Its checkpoint is `.devshots/fleet/runs/HUD-MARKERS-1.devin3.2026-11-30T10-42-55//WORKLOG.md`
(marker inventory, design, before-shots in `.devshots/fleet/runs/HUD-MARKERS-1.devin3.2026-11-30T10-42-55//before-ui/`) and `src/ui/markerCanvas.js` exists uncommitted.
Read both and continue: migrate the markers, delete their DOM paths, verify, commit. Finish the whole packet in this run.
