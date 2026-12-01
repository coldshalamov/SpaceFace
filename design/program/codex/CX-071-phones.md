# CX-071: Phones. Landscape twin-stick play that feels native, at a steady frame rate, with readable text

Chunk: I/M · Wave 4 · Owners: MOBILE-1's work (2026-12-01; receipt `.devshots/director/marathon/MOBILE-1.RECEIPT.md`),
`src/systems/mobile/**`, `src/ui/orrery/mobileScreenLayouts.js`, the bench `mobile-*` shots, and
`design/overhaul/32_MOBILE_AND_CONTROLLER.md`

## The lead's calls (2026-12-01, keep them)
- Landscape only. In portrait, a card reads `Turn your phone sideways to fly`.
- Twin-stick touch: the left stick moves, the right stick aims and fires on hold. The Line is a button by the right
  stick: tap to latch or throw, hold to reel. Powers sit on a radial or row above.
- **The phone preset is chosen once at boot:**
  - render scale 0.7;
  - a fixed 30 fps;
  - cheap bloom;
  - reduced particles;
  - shadows off.
- Text ≥ 14 CSS px. Touch targets ≥ 44 px.

## Build
1. **Finish MOBILE-1's open items** (its receipt lists them).
2. **Feel:**
   - stick dead zones of 8% with a response curve;
   - aim assist for the Line pick on touch (a larger screen-pixel radius, CX-057);
   - haptics on hit and on the Line's tension, where the Vibration API exists.
3. **Performance on a mid-range phone:** 30 fps steady in Swarm round 5 (Chrome's mobile emulation on the laptop as a
   proxy, plus a real-device check by the lead later).
4. **Every screen on the phone sizes** (CX-055).

## Targets
| Target | Measure |
|---|---|
| The `mobile-*` bench shots pass at 844×390, and the portrait card shows at 390×844 | the bench |
| A touch bot (CX-007 with touch inputs) clears Swarm round 1 | the bot |
| p95 ≤ 33 ms in round 5 under 4× CPU throttling in mobile emulation | the probe |

## Don'ts
- No portrait gameplay. No text under 14 px. No auto quality changes during play.
