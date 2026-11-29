# HUD-RATE-1 — the HUD updates only what the eye needs, when it changes

Seat: Claude (Fable) or Neon. Files: src/ui/hud.js, src/ui/radar.js, src/ui/hudAvoidRects.js, src/ui/uiRoot.js,
src/ui/orrery/hudAdapter.js, src/ui/killFeed.js and their tests. Do NOT edit src/render/renderer.js or vfx.js.
Frontend rule (CLAUDE.md): shoot the real screen with `node scripts/ui-bench.mjs --shot=<id>`, open the PNG, and
`--walk` the controls you touched. Stage only your files by exact path; push; receipt with raw output.

## Measured (FRAME-COST, owner's laptop, round 6)
HUD costs ~3.0 ms of main-thread time per frame inside the callback: uiRoot.frame → hud.frame 3.0 ms
(runSlowReadouts 0.74, slow tether block 0.53, syncSwarmGlanceChrome 0.46, updateCombatHud 0.53, radar draw 0.33,
orrery hudAdapter 0.32), plus hudAvoidRects 0.41 ms outside it. Part of the ~7 ms of browser-native time
(style/layout/paint) per frame likely comes from HUD DOM writes and layout reads (a Cursor review counted ~3,400
layout reads and ~2,000 DOM mutations per window). Budget: HUD ≤ 0.7 ms/frame including its layout.

FRAME-COST final (2026-11-29): hiding all DOM cut browser-native time from ~6.5 to ~2.5 ms/frame, so the HUD
costs about **3 ms of script + 4 ms of style/paint/layout = ~7 ms per frame** — the single biggest lever in the
frame. Native split: style 1.5, paint/layers 1.5, layout 0.4. There is a per-frame `querySelectorAll` in
src/ui/hud.js — remove it (cache node refs). Expected −3 to −4 ms main thread plus most of the native share.
If per-element rates and no-op writes cannot get there, move the fast-updating readouts (speed gauge, reticle)
to a canvas layer.

## Owner's rule
"I don't think every part of the HUD needs to be redrawn so often — the speed gauge is really the only thing
you'd even notice if it wasn't updating faster than 5 times a second."

## Build
1. A per-element rate table in one place:
   - **Every frame:** speed gauge, aim/target reticle and lock, Line state, the hull/shield hit flash.
   - **10 Hz:** radar/minimap.
   - **4-5 Hz:** everything else (counters, readouts, tether block, glance chrome, objective text).
   - **On change only:** text and labels.
   Stagger the slow groups across frames so they never all land on the same frame.
2. **Never write the DOM when the value is unchanged.** Cache the last written string/number/class per node.
   Batch all layout reads before any writes; no read after write in one frame. Cache avoid-rects and only
   recompute on resize, panel open/close or font change.
3. Keep immediacy where it matters: damage taken, target acquired and the kill feed entry appear on the
   frame the fact arrives.
4. Tests pin the rate table and the no-write-on-unchanged rule; a profile or perf counter shows HUD ms
   per frame before and after.

## Check
Before and after: HUD ms per frame from a short profile (the frame-cost tooling in .devshots/director/polish/frame-cost-1
shows how), plus ui-bench shots of the flight HUD. Live round-6 capture through the game lock; open frames.
