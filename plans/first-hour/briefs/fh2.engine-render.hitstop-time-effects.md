# fh2-engine-render-hitstop-time-effects: One entry point stops the world for a hit

- **Player gets:** A hero hit stops the world once, by one rule.
- **Feel / skill / environment:** Feel: the hit lands with one weighty beat, never two. Skill: a clean throw is the one that stops the world. Environment: none.
- **Design call:**
- Sim half of `one-hitstop-writer`: `timeEffects.js` exports one `requestHitStop(state, ticks, source)`; the longest request in a tick wins, requests never add, and no other function in the file writes the stop scale. Existing writers inside the file call it.
- **Build:**
1. Add `requestHitStop` and route the existing stop paths in `timeEffects.js` to it.
2. Test: three requests in one tick give the longest, not the sum.
- **Files:** src/core/timeEffects.js, test/hitstop-time-effects.test.mjs (new). **Lane:** sim
- **Deletes:** The parallel stop writers inside timeEffects.js.
- **Done means on:** Always.
- **Check:** `node --test test/hitstop-time-effects.test.mjs`; `npm run -s check:sim` (re-record the golden if the hash moves and say so).
- **Budget:** 30 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 1
