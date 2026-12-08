# fh2-gap-touch-verbs-and-phone-preset: Phones get touch controls for rope, throw and telekinesis, and a one-time phone graphics preset

- **Player gets:** On a phone: tap to select, a rope button, a throw flick and a two-finger box for telekinesis; the first launch picks Low or Medium once from the touch device.
- **Feel / skill / environment:** Feel: the same verbs by thumb. Skill: flick strength is throw strength. Environment: none.
- **Design call:** Rope button bottom-right (64 px), throw by flicking the held target (speed maps to force), telekinesis by two-finger drag box. The phone preset is chosen once at first launch by device memory and pixel ratio, never changed during play.
- **Build:** 1. Touch layout and gestures. 2. Preset detection gated to touch devices. 3. Test gesture mapping.
- **Files:** `src/ui/phoneLayout.js`, `src/ui/input.js`, `src/core/graphicsProfileBootstrap.js`, `test/gap-touch-verbs-and-phone-preset.test.mjs`. **Lane:** screens
- **Deletes:** Placeholder touch verbs.
- **Done means on:** Touch devices.
- **Check:** `node --test test/gap-touch-verbs-and-phone-preset.test.mjs`; `node scripts/ui-bench.mjs --phone --shot=flight`
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-feel-frame-25-touch-tap-select, fh2-engine-boot-save-input-40-first-run-graphics-preset, fh2-engine-boot-save-input-21-input-ring-pad-touch
- **Wave:** 4
