# The tumble keeps its phase between worker samples

`fh2-visceral-coast` · Risk 2 · 75 minutes · Player value 5/5

Turn a solved impulse into a legible end-over-end roll on a flat gameplay plane. Use the existing transform and presentation owners. Keep the hit footprint, nose convention, weapon sockets and shadow truthful. No camera roll or global shake. Inspect this in motion.

## Build

Sample unwrapped phase at the presented time. Preserve it through frame gaps and restart only on a new physical impulse or body generation. Respect pause and slow time.

**Files:** `src/render/shipMicroMotion.js`, `src/render/renderEntityFrame.js`, `src/render/presentedFrameRecord.js`, `test/visceral-coast.test.mjs` **Lane:** render

**Depends on:** fh2-visceral-axis

## Done in play

Present the same thrown ship at 30 and 60 display frames per second. Its nose crosses the same landmark on the same beat.

Feed the ordinary presenter from its real producer in own-tree. Inspect the affected frame in the batch. Moving effects need the short motion check, with reduced motion respected.
