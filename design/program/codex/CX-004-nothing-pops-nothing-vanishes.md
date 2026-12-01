# CX-004: Nothing pops in, nothing vanishes, and nothing moves at a different speed than the world

Chunk: A · Wave 2 · Conflicts: CX-001/002 on `src/render/residencyManager.js` and the warm path. Sequence after
VANISH-1 lands (check `git log --grep VANISH-1`).

## The truth
The owner's three complaints, in his words:
- "the ship I'm attacking keeps disappearing, especially when it uses some kind of vfx", and "it will be loaded and
  then disappear and reappear" (2026-12-01);
- objects that arrive late;
- "different speeds / frame rates / pop-in". Memory `jarring-feel-one-world-clock`: several clocks drive motion.

The residency manager refuses draws for unready resources and can hold a whole root. VANISH-1 (DeepSeek, 2026-12-01)
targets the hold-the-whole-root case. Read its receipt `.devshots/director/marathon/VANISH-1.RECEIPT.md` and
`design/overhaul/18_ZERO_POPIN_ASSET_RESIDENCY_PLAN.md`.

## Build
1. **One world clock.** Every animated thing advances from the presentation's interpolated sim time:
   - ships, debris, effects, UI tweens tied to world events, shaders' `uTime`, particles and thrusters;
   - not `performance.now()` per system, not per-system dt accumulators.

   Grep every `performance.now`, `Date.now`, `clock.getDelta` and `requestAnimationFrame` timestamp in `src/render`
   and `src/ui`. Route each world-tied one through one `WorldClock` read. Hitch-stop and slow-motion, if any, scale
   that one clock.
2. **Zero presented-hidden episodes.** A body that has been on screen is never hidden again because a child became
   unready. That is VANISH-1's rule; extend it to every root kind: ships, stations, props, effects, wrecks.
3. **Zero late arrivals on the show route.** Everything a spawn table can produce in Swarm rounds 1-30 and Adventure's
   first hour is resident before it can enter the camera's view plus a 2-second margin. Predict from the spawn tables
   and the route, not from the camera.
4. **Gates in `design/overhaul/backend-budgets.json`, with `scripts/check-backend.mjs` enforcing them, each budget
   exactly 0:**
   - `presentedHiddenAgain`;
   - `texturesLate` on the show route;
   - `worldClockSources` greater than 1. That last one is a static check: grep in a test.

## Targets
| Target | Measure |
|---|---|
| 0 presented-hidden episodes in Swarm rounds 1-10 and the Adventure first hour | the probe's residency counters (`--presented-hold=report`) |
| 0 late textures and 0 placeholder draws | the same |
| One world clock: the static test lists exactly one time source for world motion | `node --test test/world-clock.test.mjs` |
| A 6-frame filmstrip of a ship firing a heavy effect while hit shows the ship in every frame | the frames |

## Don'ts
- Never show a half-built body. A never-presented body may still wait (today's rule).
- Never make loading slower to hide pop-in (R27). Warm earlier instead.
