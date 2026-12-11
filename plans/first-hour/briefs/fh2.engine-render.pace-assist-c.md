# fh2-engine-render-pace-assist-c: The silent debt-shedding slowdown is replaced by a bounded, announced one

- **Player gets:** When the machine truly cannot keep 60 Hz the world never silently runs slow with a lurch: catch-up is bounded, and any dropped time is announced through the same pace cue as the deliberate 0.88 ease.
- **Design call (decided):** In `FixedStepClock.takeSteps` (src/core/clock.js) replace the three-tick debt shed: allow up to 4 steps per frame, carry at most 250 ms of debt, drop the rest and emit one pace-shed event per episode that the pace-assist cue (pacePresentation.js from pace-assist-b) shows as the same edge pulse. No second clock, no new setting. Both clock hosts (worker and fallback) use the same function.
- **Files:** src/core/clock.js (FixedStepClock.takeSteps lives there), test/pace-assist-c.test.mjs. **Lane:** sim
- **Done means on:** Any heavy fight on a slow machine.
- **Budget:** 60 minutes. **Depends on:** fh2-engine-render-pace-assist-b (landed partial: cue only; this deletes the old path)
