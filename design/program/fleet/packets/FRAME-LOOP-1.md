# FRAME-LOOP-1 — one frame loop (doc 23 row R8)

Seat: Claude. Files: src/core/presentationRunner.js, src/core/frameTaskScheduler.js and the modules that register
their own rAF/setInterval/setTimeout ticks (found by inventory); NOT src/render/renderer.js or vfx.js (renderer writer
queue — list needed changes there instead). Stage only your files; receipt.

The frame-cost profile shows ~1.8 ms/frame of per-frame callbacks outside the runner, including a main-menu tick
running during flight (src/ui/screens/mainMenu.js ~1156), the orrery motion tick (src/ui/orrery/motion.js:22) and
hudAvoidRects (src/ui/hudAvoidRects.js:254). Inventory every requestAnimationFrame / setInterval / recurring setTimeout
in src/**; fold per-frame work into the runner's phases with a budget each; stop ticks for screens that are not open.
Test: no rAF/setInterval outside the runner except an allow-list with reasons. Gate: NET-1 lines; nothing stops
ticking that should tick (ui-bench --walk the affected screens).
