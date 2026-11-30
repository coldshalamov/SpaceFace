# HUD-NATIVE-1 — the browser spends less time laying out and painting the HUD each frame

Seat: Neon (Gemini) — frontend. Files: src/ui/hud.js, src/ui/uiRoot.js, src/ui/radar.js, src/ui/killFeed.js,
src/ui/hudAvoidRects.js, src/ui/orrery/hudAdapter.js, styles/*.css (only HUD/flight selectors), and their tests.
Not: src/render/**, src/core/** (other workers).
Frontend rule (CLAUDE.md): shoot the real screen with `node scripts/ui-bench.mjs --shot=<id>` before and after, open
the PNGs and look, and `--walk` every control on the screens you changed. The HUD must look exactly as it does now.

## Why
In a Swarm round-6 fight on the owner's laptop (fixed 30 fps cap), about a quarter of frames miss their 33 ms slot.
Hiding the whole HUD removed ~5 ms per frame of browser-native work outside the game's frame callback
(`.devshots/perf/owner-ab-lead2/owner-hide.json`: cond "hud", nativeOutside 2.0 ms vs ~6–7 ms in the untouched blocks).
The trace (`.devshots/perf/owner-ab-lead2/trace-summary.json`) names: Document::recalcStyle ~0.93 ms/frame, HitTest 0.39,
EventHandler::handleMouseMoveEvent 0.38, PaintArtifactCompositor::Update 0.28, performLayout 0.18, Paint 0.16,
UpdateLifecycle 0.13. Script-side HUD rates already landed (HUD-RATE-1, 4973d5178b).

## Do (measure → fix → measure)
1. Find which HUD writes cause the style recalcs and layouts each frame (class toggles on high-level containers
   invalidate whole subtrees; inline style writes of layout properties; reading offsetWidth/getBoundingClientRect after
   a write = forced layout; live collections; text writes of unchanged values).
2. Fix at the cause, the way a shipped game HUD in DOM does it:
   - per-frame moving things (reticle, speed needle, markers) move with `transform`/`opacity` only;
   - CSS containment on each independent HUD panel (`contain: layout paint style` or `content-visibility` where safe)
     so a change in one panel does not restyle the document;
   - toggle classes on the smallest element that needs it, never on body/#hud per frame;
   - no write of an unchanged value; batch reads before writes;
   - pointer hit-testing: HUD layers that never take input get `pointer-events: none` (the mousemove hit test walks them).
3. Do not change what the HUD shows or when (the HUD-RATE-1 rate table stays).

## Check (all required)
- ui-bench shots before/after for the flight HUD in a fight state, opened and compared; `--walk` the controls.
- `node scripts/fleet/game-lock.mjs run -- node scripts/probe-frame-cost.mjs --capture=swarm --start-round=6
  --out=.devshots/perf/hud-native-after --owner-ab` and compare `owner-hide.json` (nativeOutside in "none" blocks
  vs the "hud" block) and `trace-summary.json` with `.devshots/perf/owner-ab-lead2/` — native outside the callback
  should drop by ≥ 2 ms/frame.
- `npm run check:backend` (takes the game lock itself — do NOT wrap it; exit 2 = machine busy → rerun) passes.
- Focused tests for every file you change.
Receipt: the causes found (file:line), each fix, before/after native ms, the bench PNG paths.
