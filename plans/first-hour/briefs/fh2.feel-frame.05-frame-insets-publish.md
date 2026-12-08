# fh2-feel-frame-05-frame-insets-publish: The HUD tells the camera where it sits

- **Player gets:** The shot is fitted above the real bottom panels at every size, including the phone layout, with no overlap.
- **Feel / skill / environment:** Feel: the HUD and the world agree. Skill: none to learn. Environment: a lighter HUD (P7) automatically gives the frame more room.
- **Design call:** One writer: hudAvoidRects already measures the HUD rectangles (AVOID_SELECTORS, invalidate coalesce 500 ms). Call: after each layout invalidate, it publishes the union of the bottom band (panels whose top is in the lower 40% of the viewport) and any top/side bands as NDC insets into src/render/frameInsets.js via setFrameInsets, clamped by setFrameInsets (0.30 per side, 0.45 left plus right, finished in job 04) so no layout can squeeze the shot to nothing. Phone: the deck's stick and wheel sit in both bottom corners, so the bottom band and the left and right bands from their rects are all published; the test feeds a phone rect list and asserts the sums clamp. No new DOM reads: reuse the rectangles it already holds.
- **Build:**
  1. In src/ui/hudAvoidRects.js after the rect refresh, compute insets from visible rects and call setFrameInsets.
  2. Phone and desktop test: a fake rect list yields the right NDC insets and clamps at 0.30.
  3. Run node scripts/ui-bench.mjs --shot=flight --viewports=1536x864,1280x720 --walk and, for the phone deck, node scripts/ui-bench.mjs --shot=flight --phone; open the PNGs.
- **Files:** src/ui/hudAvoidRects.js, test/hud-avoid-rects-batched.test.mjs. **Lane:** screens.
- **Deletes:** Nothing; replaces the assumption of a fixed 0.14 default once published.
- **Done means on:** Every HUD layout change on the ordinary route.
- **Check:** node --test test/hud-avoid-rects-batched.test.mjs through own-tree; ui-bench shots (desktop and --phone) opened by eye. Replays must not move.
- **Budget:** 45 minutes. **Seat:** lane.
- **Depends on:** fh2-feel-frame-04-frame-insets-camera
- **Wave:** 3
