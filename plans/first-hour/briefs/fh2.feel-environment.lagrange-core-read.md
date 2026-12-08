# fh2-feel-environment-lagrange-core-read: You can see the core eat, and its light lands on the hulls near it

- **Player gets:** The collapsed core is a bright, hungry thing: an accretion glow that lights the nearby hulls and plate edges, light that bends toward it, and a swallowed body that stretches toward the throat and flares out. You can tell from one frame where the danger is and that it is still hungry.
- **Feel / skill / environment:** Feel: awe with a little fear; every glow has a source you can point at (house rule). Skill: the stretch-and-flare is the reward for a good throw and the warning for a bad approach. Environment: the visible pull follows the same falloff the physics uses, so what you read is what you get.
- **Design call:**
  - Judge the room by its own identity: open space, one landmark. Dossier 03 says its Lagrange frames predate the 12-04 rework of `spaceArenaKit.js`; reshoot first and keep what is good.
  - Hard rule from `spaceArenaKit.js`: presentation only, no collisions, no runtime THREE.PointLight mutation, no `RingGeometry` or `TorusGeometry` (the audit reads `stageGeometryKinds()`). The glow is the existing vortex material plus an additive core sprite and a light-direction uniform the lit hull materials already read (the way the Foundry stored light does), not a new dynamic light.
  - Swallow read: on `lagrange:swallowed` (from the sim job) play a 0.4 s stretch (non-uniform scale toward the core ending in one bright flash, bloom capped) on a cloned ghost of the hull; the real entity is already gone. The camera does not shake.
  - The visible pull: instanced inward dust streaks (200 max) falling along the same falloff as the well, brighter within 750 WU.
- **Build:**
  1. Reshoot Lagrange stills from the real set (`scripts/engine/world-stills.mjs`); open them and list what is good and weak in the report before changing anything.
  2. Add the accretion light direction and core glow to `mountSingularityVortex` in `spaceArenaKit.js`; precompile any new material variant in `createSpaceArenaPrecompileGroup()` so no compile lands in flight (R27).
  3. Add the swallow ghost and the inward dust streaks, honouring motionReduce and flashReduce.
  4. Shoot before and after stills at the start ridge and at the throat; open both.
- **Files:** `src/render/arenaSets/spaceArenaKit.js`, `src/render/arenaSets/lagrangeSet.js`, `src/render/arenaSets/spaceStageSet.js`. Read only: `src/data/lagrangeLevel.js`, `.devshots/dossiers/03-swarm.md`. **Lane:** render
- **Deletes:** Any triangle-spiral or cone-plume greybox the reshoot shows still drawn, and the old vortex shard layers it replaces (named in the report).
- **Done means on:** Every Lagrange Swarm run draws the lit, hungry core and the swallow read on the ordinary route. No flag, no default-off switch (`test/no-new-off-switches.test.mjs`).
- **Check:** world-stills Lagrange (before and after), open and judge; node --test on the space arena kit (git grep -l spaceArenaKit -- test). Never a game boot.
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-feel-environment-lagrange-throat-swallows
- **Wave:** 2
