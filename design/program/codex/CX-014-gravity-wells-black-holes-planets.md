# CX-014: Gravity wells, black holes and planets are stage weapons you can see and use

**Director's note · 2026-12-02:** the `LEAD-QUESTION`s in this plan are settled in `LEAD-ANSWERS.md`. Where an answer changes a target or a table here, the answer wins.

Chunk: B/E · Wave 3 · Owners: fields (`src/systems/fields.js`, `src/core/fields/**`), the world sectors, and the look
(`07_LOOK_AND_LIGHT.md`)

## Why
The owner's examples, again and again: "punt an enemy into a black hole from across the screen", "you know that
there's a big black hole or a planet or something nearby them". Law 3 names gravity wells and planets as room weapons.

## Creative call (made)
- **Contextualize:** a well must read as dangerous at a distance, pull visibly, and kill spectacularly without
  becoming a ring or a blur blob.
- **Approaches considered:**
  - (A) a lensing shader that bends the starfield behind it;
  - (B) an accretion disc of junk visibly spiralling in;
  - (C) a debris ring. Rejected: it is a ring;
  - (D) light bending, so nearby bodies are lit from one side by the disc;
  - (E) audio infrasound rising as you near it.
- **Chosen:** A+B+D, with E from CX-066.
- **Amplified:** **spaghettification.** A body crossing the event radius stretches along the radial axis over 0.4 s,
  sheds sparks, and is gone with a short white tick of light, one frame on the body only. Ships fighting the pull show
  thrusters at 100% burn, angled away.
- **Anchor:** Interstellar's Gargantua (lensing plus a lit disc), at the game's scale and in its palette.

## Build
1. **One well entity type** (sim), with a mass, an event radius and a falloff (using `fieldKernel`). Calm (R11): it
   pulls only loose bodies already moving, or bodies the player threw or tumbled; resting junk orbits stably.
2. **The look:**
   - the lensing pass (a screen-space distortion masked to the well, one pass, half-res is fine);
   - an instanced accretion of junk;
   - a disc light that lands on nearby hulls.
3. **Placement:**
   - one Swarm arena variant gets a well at a side (a round twist, CX-020);
   - two Adventure locations on the first-hour map get a dormant well or a planet edge;
   - planets kill by atmosphere: a burn-up streak plus the hull glowing.
4. **Credit:** a well kill is a room kill (CX-012).

## Targets
| Target | Measure |
|---|---|
| A thrown Wasp crossing the event radius is destroyed within 0.6 s, and the kill is credited as a room kill | a sim test |
| Resting junk near a well is still orbiting after 10 min (calm) | a sim test |
| The lensing pass costs ≤ 0.6 ms GPU at preset Low on the owner's laptop | GPU timer |
| Filmstrip: a Tumbler shot (CX-013) sends a Wasp into the well | the frames |

## Don'ts
- No ring, no blur halo, no full-screen distortion.
- Never pull the player's ship stronger than full thrust can escape, unless they are inside the event radius.

## Grounding (DeepSeek, 2026-12-01 night)

**Owners, exact**
- The field kernel is `src/core/fields/fieldKernel.js`: `normalizeField()` `:56`, `fieldFalloff()` `:139`, `couplingScale()` `:165`, `fieldAffectsBody()` `:195`, `fieldContainsPoint()` `:220`, `fieldRawAcceleration()` `:292` (WELL is the radial + velocity term), `sampleFieldAcceleration()` `:595`, `wellUsesVelocityTerm()` `:674`, `createFieldKernel()` `:769`. Data is `src/data/fields.js` (`FIELD_KINDS` `:16`, `FIELD_DEFS.well` `:196-221`, `FIELD_VOLUMES` `:28`, the "never a sphere" rule at `:25`).
- The player power is `src/systems/fields.js:20-44` (deploy/lifecycle/forces), registered in `src/runtime/authoritativeSystemManifest.js:37` and `src/runtime/nodeSystemFactoryTable.js` (fields entry).
- The existing room-scale killers are `src/data/stageKillers.js` (`STAGE_KILLERS` `:15-70`) and `src/systems/stageKillers.js` — `tickSinkhole()` `:156-181`, `tickPlanetLimb()` `:183-211`, `tickStarCorona()` `:213-245`, dispatch `:247-251`; wired from `src/systems/environmentalMachinery.js:70 updateStageKillers()`. `killWithRoom()` is the credit path (called in all three ticks); 2.5× bounty in `src/data/stageKillers.js:11 STAGE_KILLER_BOUNTY_MULT`.
- Planet-as-well: `src/data/planets.js:41 PLANET_SITE` (The Anvil: visual radius 700, body 470, bands 800/880/1040/1450/2600, field `innerRadius` 900, `innerSoft` 250, `strength` 240, `falloff` 1.4); runtime `src/systems/planetRuntime.js:196`, registered `src/runtime/authoritativeSystemManifest.js:989`; visual `src/render/planetFactory.js:1` and `src/render/planetSiteVisual.js`.
- Lensing hook: `src/render/bloom.js` already has a distortion buffer producer/consume path — `distortionProducers` `:2810`, `attachDistortionProducers()` `:2824`, `attachDistortionField()` `:2838`, draw `:2846-2870`, GLSL sample `:1437-1473`, export `:4140`; `src/render/post/spaceRenderGraph.js:576-640` forwards it. Weapon VFX spawn into it at `src/render/vfx.js:11227-11228`.
- Accretion look already exists for bombs: `src/render/bombPresentation.js:627-657 accretionVertex()` and `src/render/forceLanguage/sweptSurfaceBatch.js:115` (accretion channel). GPU timer: `src/render/gpuTimers.js`.
- Kill feed words: `src/ui/killFeed.js:84 sinkhole: 'Rock slam'`; cause phrases and the room-kill multiplier live in `src/data/swarmJuice.js` (`SWARM_ROOM_KILL_MULTIPLIER`), read by `src/ui/survivalHud.js:1525`.

**What already exists**
- A room-scale black hole with exactly the plan's "pull visibly, kill spectacularly" shape already ships as the Orcus Sinkhole: exponential inward pull + tangential swirl (`src/data/stageKillers.js:16-31`, `src/systems/stageKillers.js:156-181`) with a kill radius, a room-kill credit, a dry line and 2.5× bounty. A planet that kills by atmosphere also ships (Pallas limb: drag, reentry heat, burn streak at `heatStreakAt`, burn band at speed) and a star corona with a 14 s flare.
- A gravity well as a player power ships (`src/data/fields.js:196`): radius 190 WU, strength 240, damping 5.3333, 9 s duration, 7 s cooldown, 42 hull, deploy range 520. It is a device, not a place.
- The Anvil is a real planet rendered at 700 WU with an annular well through the same kernel; `src/data/planets.js` explicitly says there is no bespoke planet gravity path.
- Screen-space distortion is already produced and consumed by the bloom graph, so a masked half-res lens pass has a home rather than needing a new post chain.
- Tests: `test/ovh-14-stage-killers-and-tumbler-heist.test.mjs`, `test/depth-program-w1-planet-states.test.mjs`, `test/planet-runtime-anvil-orchard-route.test.mjs`, `test/planet-band-first-voices.test.mjs`.

**Current numbers**
- Sinkhole: outer radius 460, kill radius 85, pull 26 WU/s² at the rim, spin 18 WU/s², player crush 26 dps. Planet limb: outer 420, kill 115, drag 0.55/s, heat 34/s, streak at 30, burn speed 55 WU/s, burn band ×1.6, player heat 22 dps. Corona: outer 480, kill 120, flare every 14 s (`src/data/stageKillers.js:16-70`).
- The field well's 190 WU radius is smaller than the player ship's engagement range and 24× smaller than the Anvil's 2,600 WU influence.
- `stageKillers.js` applies the sinkhole pull to every dynamic body with a velocity, including one at rest (`:158-174`); there is no calm gate. The plan's "resting junk orbits after 10 min" would change this behaviour.
- No "black hole" entity type exists in `src/`; the strings are plan text, a pilot evolution (`src/data/pilotTree.js:184 evolution_black_hole`), a hull burst effect and a mod name. The nearest runtime object is the sinkhole.
- The stage killers are Adventure-only and sector-matched (`stageKillers.js:1-12`): Orcus, Pallas and Vesta. The first-hour map is Helios; none of the three sits in the first hour.

**Contradictions**
- LEAD-QUESTION: "One well entity type (sim)" would be a fourth implementation beside the kernel well (`src/data/fields.js`), the stage killers (`src/systems/stageKillers.js`) and the planet runtime (`src/systems/planetRuntime.js`). Should the plan extend the stage-killer table with a well record and reuse its kill/credit path, or replace the stage killers with one entity type? The former is far smaller and keeps the 2.5× bounty/doc lines.
- LEAD-QUESTION: the calm rule (R11) contradicts the shipped sinkhole, which pulls resting bodies too. Decide whether the new well is calm-gated (only bodies above a speed, or recently thrown) and whether the sinkhole should adopt that rule.
- "Two Adventure locations on the first-hour map get a dormant well or a planet edge": the shipped planet/well locations are Orcus, Pallas and Vesta, not Helios. Either the first-hour map gains one (content work, CX-030/031 collision) or the plan should name the existing sectors. State which.
- "The lensing pass costs ≤ 0.6 ms at preset Low": no GPU timer covers the distortion pass today; `src/render/gpuTimers.js` exists but the bloom distortion has no pass-timing label. The target needs a new timer before it can be measured.
- "Never pull the player's ship stronger than full thrust can escape": stage killers do not know the player's thrust. The sinkhole's exponential pull at the rim is 26 WU/s² and rises inward; a check must compare against the player's authored thrust, not add a new constant.

**Risks and order**
- `src/render/bloom.js` and `src/render/post/spaceRenderGraph.js` are shared with CX-050 (lights) and CX-001 (frame budget); a new lens producer must attach through `attachDistortionProducers`, not fork the graph.
- `src/systems/stageKillers.js` is Adventure-only and sector-gated so `check:sim` is untouched (its header states this); adding a Swarm arena well must not register a stage killer on the 47a route.
- `src/data/planets.js` and `src/systems/planetRuntime.js` are already in flight under the depth program; do not add a second planet gravity path.
- Order: extend the data/kill path first (stage killer record + calm gate + credit), then the visual producer, then place it in a Swarm arena variant and measure the GPU timer.
