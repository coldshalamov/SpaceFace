# CX-055: One finish across every screen: the HUD's polish everywhere, on a phone, with a controller

Chunk: I · Wave 3 · Owners: HUD-POLISH-1 (landed steps 1-4 on 2026-12-01: the shared tokens `--dp-fin-*` in
`src/ui/orrery/tokens.js`, commit `99abb16b14`) and SCREENS-POLISH-1 (continued on ZCode). Read both receipts in
`.devshots/director/marathon/`.

## The owner's direction (2026-12-01, verbatim)
"I don't want to change it drastically, I want to polish the same idea it is now, it's near perfect but still stale in
some ways. Modernize the current UI." Then: "more complex, less lopsided, more intentional versions of what it is now,
intentional shades and effects, bevel, borders, outdent... those microinteractions and tiny frontend polish techniques
that'd take this same UI and make it look totally sleek."

## Build
1. **Finish what is open:**
   - HUD steps 5-6: the minimap and objective card take the plate; dotted range rings with ticks; the latch callout
     ends in a diamond, never a ring; crossfades; alert slide-in;
   - every screen in SCREENS-POLISH-1's show order.
2. **Every other screen** listed by `node scripts/ui-bench.mjs --list`:
   - same layout, the shared finish tokens;
   - microinteractions: hover and focus lift, press depress, a selection glide, rolling numbers;
   - honour `html.sf-reduce-motion`.
3. **Phone:** every screen at 844×390 and 390×844 (MOBILE-1's phone preset), with text at least 14 CSS px. Touch
   targets are at least 44 px.
4. **Controller:** every control reachable by D-pad and A/B (CONTROLLER-1's mapping). Focus visible with the finish's
   lift.

## Targets
| Target | Measure |
|---|---|
| 100% of bench screens pass the bench measurements at 1920×1080, 1280×720 and on the phone sizes | the bench sweep |
| `--walk` reaches every control by keyboard and controller on every screen | the bench walk |
| No synthesized italics (`font-synthesis: none`) and no `backdrop-filter` anywhere | a CSS grep test |
| A before and after side by side for 12 key screens; the lead's look | the frames |

## Don'ts
- No redesign. No new layouts. No dark-mode SaaS dashboards (§7).
