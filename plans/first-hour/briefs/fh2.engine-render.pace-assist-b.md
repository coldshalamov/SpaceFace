# fh2-engine-render-pace-assist-b: Pace assist is heard and seen, and the silent worker slowdown is deleted

- **Player gets:** When the world eases down in a heavy fight (pace assist from fh2-engine-render-pace-assist), a short visible cue and a low audible cue mark it; the old silent worker slowdown path is gone.
- **Design call (lead-delegated, decided):** Build as the parent brief says: floor 0.88, trigger is three or more hostile hulls within 900 WU. The owner-call note in the parent brief is settled for 0.88 (the 0.99x release number is dropped; the proof row reports requested versus achieved pace separately). Cue: a slim edge vignette pulse and one soft low tone on entering and leaving, once per transition, never repeating while held. Delete the worker step loop's silent debt-shedding slowdown only when both clock hosts (worker and fallback) read the one `state.paceAssist` scale; keep a bounded catch-up cap so a stall cannot spiral.
- **Files:** src/core/clock.js, src/render/pacePresentation.js (new), src/audio/audioSystem.js, test/pace-assist-b.test.mjs. **Lane:** sim
- **Done means on:** Any Swarm or Adventure fight with 3+ hostiles near the player.
- **Budget:** 70 minutes. **Depends on:** fh2-engine-render-pace-assist
