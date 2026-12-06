# W2-HUD-ARCRAIL — the pause dial seats itself in one layout, and the flight receipts read before they write

Seat: Claude builder (screens lane; the only screens writer while it runs). The design call is made below. Build exactly that. Commit by exact paths when your checks pass. Do not push.

Changes: pressing Esc mid-fight hitches 60-300 ms on the frame after the press. The pause dial's arc rail seats its verbs with a write-then-measure loop, which forces one whole-page layout per verb. It then rebuilds the same seat again two frames later, again when fonts report ready, and again on a text change, even when nothing moved. After this change:
- the rail measures every word first and writes every seat once, in one layout;
- a rebuild whose inputs did not change does nothing;
- in flight, the receipt placer reads the alert lane's height before it writes, and stops re-measuring captions it has already measured at the same width.

Number:
- Forced layouts per arc-rail build: one per verb plus one per head (about 8-12) → 1.
- Reads plus writes on a rebuild with an unchanged signature: a full rebuild → 0.
- Receipt placement modes: 2 (`'original'`, `'shared'`) → 1.

Budget: 2 hours.

## Why (lines on HEAD 848c1dbdfc1; re-find them with `git grep -n` before editing)
- **The arc rail.** In `src/ui/orrery/arcRail.js` `build()` (~900-960), each row reads a head's `legend.getComputedTextLength()` after earlier rows' style writes. Each verb then does `button.offsetHeight`, writes `li.style.left/top`, `data-row` and `--orr-i`, then reads `li.offsetWidth`. Every read after a write is a forced layout.
  - The mount comment (~1244) already says each build costs a whole-page layout.
  - The rebuilds come from:
    - the two-frame `relayout` (~1254);
    - `doc.fonts.ready`;
    - the text observer (~1262+);
    - the arrival paths.
  - Each re-runs the same work with nothing changed.
- **The flight receipts.** In `src/ui/hud.js`, `placeAlertLaneInSafeBands` (~9364-9370) writes fixed-position styles, then reads `lane.scrollHeight`. `placeExternalFlightCaptions` (~9434-9446) calls `prepareReceiptCaptionSize` then reads, for every candidate, even when the width has not changed. `receiptPlacementMode` (~8846, setter ~9079) keeps a second `'original'` path alive that nothing ships.

## Build (the design call; do not redesign it)
1. **`arcRail.js`: read pass, then write pass.**
   - Read pass: walk all rows before any style write and collect:
     - each head's text length (keep the existing `getComputedTextLength` fallback maths);
     - each verb's `button.offsetHeight` and `li.offsetWidth`;
     - the `bottomOf` rects (~857-880).
   - Write pass: run the existing seating maths (`cursor`, `rowTop`, `rowH`, `ROW_GAP`, `seatOpts`, `stacked`, `VERB_LIFT`) over the pre-read sizes and apply `left`, `top`, `data-row` and `--orr-i` from the arrays. The maths and the resulting seats must be identical to today's.
   - Build signature: `host.clientWidth`, `host.clientHeight`, the joined verb text, and `doc.fonts.status`.
     - `build()` returns immediately when the signature equals the last built one, unless a caller forces it.
     - The two-frame relayout, `fonts.ready`, the text observer and the arrival paths call the plain `build()`.
     - Keep the existing ResizeObserver size gate (~1246).
2. **`hud.js` receipts: reads first, no new cache.**
   - `placeAlertLaneInSafeBands`: read `lane.scrollHeight` at the top of the placer, before the fixed-position writes, and write once.
   - `placeExternalFlightCaptions`: memoise caption heights per (caption, width) inside the existing `receiptGeometryRects` map. It is already cleared on invalidation; do not add a separate global cache. A candidate at an already-measured width does no `prepareReceiptCaptionSize` and no read.
3. **Delete `receiptPlacementMode 'original'`**, as its own second commit.
   - `'shared'` becomes the only path.
   - Delete the mode variable, its setter, every `=== 'original'` branch, the `setStyle` fallback chosen by mode where it becomes dead, and the tests' mode loop.
   - `git grep -n "receiptPlacementMode\|setReceiptPlacementMode"` across `src`, `test` and `scripts` must come back empty, or show only the deletion.

**Not in this job:**
- `floatingText.js` (first-sight measuring with its own cache);
- `input.js` wheel handling;
- `hudStyles.js` containment;
- the steady 55-per-second style recalculation seen in flight profiles. The lead will profile that separately; do not guess at it.

## Checks
- New `test/arc-rail-layout-batch.test.mjs`:
  - Use a stub DOM whose `offsetWidth`/`offsetHeight`/`getComputedTextLength` getters and `style.left`/`style.top` setters append to one ordered log.
  - Assert that within one `build()`, every read comes before every write.
  - Assert that a second `build()` with the same signature logs zero reads and zero writes.
  - Assert that changing the host width rebuilds.
  - The seats written must equal what today's code writes for the same sizes. Compute the expected values from the same maths in the test, or snapshot today's output before your change.
- `test/hud-receipt-geometry.test.mjs`:
  - Add: the alert lane's `scrollHeight` read comes before the lane's style writes.
  - Add: a settled flush (unchanged text and width) makes zero style writes and no extra `scrollHeight` reads.
  - Rewrite the mode loop (~376-378) to the single shared path when you delete `'original'`.
- Find and run every test that imports `arcRail` or references receipts:
  `git grep -ln "arcRail\|receiptGeometry\|placeAlertLane\|ExternalFlightCaptions" test`
  - Run through the watchdog only, at most 8 files per call:
    `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`
  - Anything red must either be red on HEAD too (prove it by running the HEAD file) or be fixed.
- Look: `node scripts/ui-bench.mjs --shot=<pause id>` before and after, on the pause screen ids the bench lists (`node scripts/ui-bench.mjs --list` or read its help). Open both PNGs. The dial's verbs must sit exactly where they did. Then `--walk` the pause screen's controls. This is a bench still, not a game boot; it is allowed.
- No game boots and no captures beyond those bench stills.

## Report
Lead with done or not done. Give the two commit shas, the before and after bench PNG paths, and anything you could not verify.
