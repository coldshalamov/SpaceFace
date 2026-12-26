# 07 — Look and light: every glow has a source, and every light lands

**Current flight direction.** Start with the [December 26 art direction](../bible/areas/art-direction.md)
and [effects](../bible/areas/vfx.md). Use the techniques below where they serve the shot.

### Derelict lighting in flight

A work lamp has a fixture, a surface it hits and something between them that can block it.
In Cryo, the failing tube dims and its reflection leaves the floor. Move under a working one
and your ship interrupts the light on the deck and in the dust. Sweep your headlights over the
living breach. Its pupils close first and a pulse follows through the fronds. The broken shell on
the opposite side stays dead. In Ceres, repair the emergency relay clock. The red evacuation
strips go into standby, a white beat runs around the blue clock and the far hangar lights up.
Daylight falls through the break in the ship. Keep these cues clear with haze turned off.

Set the emitting positions and circuits in [wreckLightLayout](../../src/render/nocturne/wreckLightLayout.js).
When the roof, deck or lamps move, rebuild the affected room with
`node tools/art/bake-wreck-light.mjs infirmary` or `node tools/art/bake-wreck-light.mjs vigilant`.
The bake traces against the hull. The scene samples white, failing green, alarm red and daylight
separately. The bow lamp uses the same optics on a hull and in the intervening air. Its optional
depth map refreshes at the chosen quality. With the map off, nearby obstructions can still
interrupt the shaft in the existing depth buffer. The baked shadows and the hull shadow under
the tubes also survive. Keep the overhead lane open and clear of foreground fog. Check a turn from both ends of the passage.

### Keeping the detail

The camera, pointer and HUD share the viewport. The world can use a smaller render target.
Fresh desktop profiles start at 900p on a capable integrated GPU and 1080p on High.
Respect saved resolutions. In a hot scene compare cost at the same camera pose before cutting
resolution. If the bottleneck is submission, reducing the pixel count can just lose detail.

Keep the centre sample of thin highlights. Resolve silhouettes along their tangent before
reconstruction. Reserve the broad glow for the energy that spills onto nearby surfaces.
For the harbour, bake the breaks in the metal, the rolled edges and the paint response
with `node tools/art/bake-breakwater-skin.mjs`, then run `node scripts/encode-world-ktx2.mjs`.
When changing the market, tally wheel or key direction, rerun `node tools/art/bake-harbour-light.mjs`.
The depth image follows the station's approach bearing. Clearances in the service bays and
warm light from the windows are stored separately, so a headlight still reaches into shade.

## 1. The three references, in words

The owner's frames (kept local at `.devshots/director/references/`; third-party, never committed):

1. **Fable — blue braziers on a stone stair in the rain.** Six small flames, each with a tight bright
   core and a modest halo. Their light pools on the wet stone steps around them and catches the rain
   streaks; everything beyond the pools falls into cool blue-black. *Lesson: a glow is a small hot
   source plus the light it throws onto real surfaces nearby.*
2. **Freelancer — a station before an emerald nebula.** A saturated green-teal sky with a blazing sun;
   a hard-surfaced grey station with bays painted 1 2 3 4; a freighter with orange-yellow cargo pods.
   Sunlit faces, shadowed faces, crisp silhouettes. *Lesson: a sky with colour and a sun gives every
   object a lit side, a shadow side and a place; bold paint makes function readable.*
3. **Dead Space (remake) — a hospital corridor.** A shaft of cold light through a window, cut into
   bands by the corridor's ribs, visible in the dust and landing on the wheelchairs and floor grating;
   a cyan health spine on the suit. *Lesson: volumetric light is real when it is shaped by geometry and
   lands somewhere; a small diegetic light (the spine) reads instantly.*

**What none of them do:** a glow without a source, a fog blob in clear air, a halo with nothing lit
under it, a sprite standing in for an effect, a dark frame with no light anywhere.

## 2. The light recipe (technique, lineage, cost gate)

Every item reports its frame cost on the owner's laptop at preset low before it lands (`10` §4).

1. **One sun per place, with a real shadow.** A directional key from the sector's star (or the arena's
   shop lamp) with **one shadow map fitted to the visible play area** — a single cascade, texel-snapped
   so it does not shimmer, 2048 px on desktop and 1024 on integrated, updated every frame for moving
   bodies (the standard fitted-cascade technique). Today Nocturne runs one shadow light at 256 px and
   10 Hz on integrated (`src/render/nocturne/runtime.js` `NOCTURNE_QUALITY`) — too coarse and too slow
   for hard sun shadows. Hulls and rocks cast shadows onto each other and onto the surfaces below the
   fight (§4).
2. **Local lights that land.** Engines, muzzle flashes, explosions, furnaces, dock floodlights and
   hull lamps light the hulls, rock faces and decks near them through Nocturne's pooled point lights
   (exists). One light per *source*, never per particle. The station floodlight fix (7ee4360bc4) and the
   headlight pool (e161b2bb9b) are this rule; extend it to every hot source.
3. **Tight emissive cores, honest bloom.** Hot things are small and bright (HDR values well above 1 on
   small areas); the existing mip-chain bloom (dc79142a) spreads only those, at the bible's low mix. No
   flat radial halo sprite anywhere — they read as "cheap web game" (the owner's words).
4. **Tone mapping:** finish the bible's A/B (AgX vs Khronos Neutral vs today's ACES blend) on the
   golden frames; pick the one that keeps saturated emissives and lifts the toe.
5. **Air only where there is matter, and shaped by what blocks the light.** Participating media exist
   inside dust fields, nebula pockets, gas vents, hangars and docks — and the shadow map cuts them into
   shafts (Dead Space). **In clear space there is no medium at all.** Far depth cues (the bible's
   parallax haze layers) stay as distance colour, never as a local blob.
6. **A sky that lights the place.** Each region gets a painted HDR panorama (generated with Codex
   image generation, delivered as KTX2) whose colours drive the fill and the reflection environment, so
   metal reflects the sky it is under (`src/render/spaceBackground.js`,
   `spaceReflectionEnvironment.js` are the owners). Recognisable from one screenshot, like Freelancer's
   emerald field.
7. **Materials that take light:** metal reads by reflection and rim; paint, decals and wear on every
   hull; rocks keep the triplanar surfacing (d01d4b44) and get their real big-rock bodies.

## 3. Remove — cheap techniques on screen at HEAD

| What | Where seen | Replace with |
|---|---|---|
| Brown fog cone in front of every ship | `02` B3; `LOOK_HEADLIGHT.beam` (`src/data/lookMoods.js:143`, density 0.0005) | **Beam medium off in clear space.** The headlight spot stays and lands on what it hits; the beam is visible only inside dust or gas, where the shadow map shapes it. |
| White smear for Pull, orange crescents for Shove | `02` B5, B6 | Force + light + matter (§7, `03` §4) |
| A permanent halo on every enemy | `02` B19 | Silhouette and paint identify threats. Only the actual lock gets the swarm's seal. |
| Flat blue "paper cut-out" ships behind the player | `02` C1 | Real distant hulls at LOD with the sector's light, or nothing |
| 2D threat plates over 3D enemies (Swarm `syncSwarmThreatPlate`, `src/render/visualFactory.js`) | reported by the previous agent; verify | Hulls that read on their own (§6) |
| A blown-out white boulder | `02` B20 (LOOK-03, on hold) | Find and fix at its owner when it recurs |
| Near-black boot film frame; murky title with a placeholder rock | `02` A1, A3 | `08` §2; §5 here |

## 4. Give the light something to land on

Fighting over empty black space is why light has nowhere to go and why the picture reads flat even
with a 60° camera (`src/render/camera.js`). **Every place where fights happen gets surfaces below and
around the play plane**, 40–120 WU down, as scenery (no collision unless the design says so):

| Place | Surface |
|---|---|
| **Swarm arenas** | The arena set: the Foundry's deck, conveyors, furnace, trusses and banks (`04` §6.2) — the PLAY-screen render is the target. Each arena its own (doc 15). |
| **Helios harbour** | Station decks and gantries the approach passes over; dock aprons lit by floodlights; a ring segment below the lane. |
| **Asteroid fields** | A floor of big, slow, sunlit rocks below the play plane: parallax, shadows from the rocks you fight among, the sense of flying *through* a field rather than over a void. |
| **Planets and stars** | A planet's limb below the fight with its terminator and city lights; a star's corona at the edge of a sector. |
| **Wrecks** | The hull of a dead capital ship as the ground of a salvage site. |
| **The asteroid interior** | The rock itself, lit by the rover's lamp (`05` §3.1). |

Parallax of these layers gives speed without speed lines. Shadows of the fight fall on them. Every
explosion and lamp lights them.

## 5. Places that read in one frame

- **Helios — the busy harbour at golden hour** (README ruling 2). Concept A
  (`design/game/look/concepts/A-golden-harbour.png`) sets the grade: warm key, deep blue shadow, warm
  rock. It does not set the composition — it is still a void with rocks. The composition target is the
  Freelancer frame: big readable architecture, painted bay numbers, colourful cargo, a coloured sky and
  a sun.
- **Big readable markings on geometry:** bay numbers, hazard stripes, company paint on containers,
  lit signs at docks. Function readable before any label (VISION "everything important should have a
  silhouette").
- **The title** is one of these places at its best moment (`08` §2).

## 6. Readable at any density

The bible's value table (§3 there) is law: background darkest, terrain mid, ships brighter than the
rocks they pass, gameplay lights brightest. Added:

- **The player's ship is the easiest thing to find:** the strongest rim, running lights, an outline
  nothing draws over (doc 19), at least 3 % of frame width in Swarm (`04` §6.3).
- **Enemies sort by silhouette and paint** (G08: the fifteen kinds were authored with their own
  colour, shape and size and drawn as one template — `design/game/09` §9).
- **Enemy fire is one colour family, yours another** (doc 19); telegraphs ≥ 0.6 s; danger draws above
  every effect.
- **Nothing important is dark-on-dark:** a dark boulder against space gets a cool limb light (ROCK-04
  9ff604082a claims this; verify).

## 7. Effects: force + light + matter

Every effect has three parts, and switching the effect off leaves the bodies' motion identical:

1. **A shape** that shows the force — cone, sheet, shockwave on a surface, arc, trail, spray (VISION
   "not glowing spheres").
2. **A light** that lands on what the force touches.
3. **Matter** that moves because of it — debris, sparks, dust shed from surfaces, the bodies themselves.

**December 26 update.** The living pointer makes the overhead selection. Red facets close
under a hostile, grey clasps grip an object and open blue crescents mark a friend. Keep the
interior clear and let the little engravings fall away at distance. In chase the pilot still
needs the lead sight. Annular engines, rolling plasma fronts and broken orbital structures
each mark a different physical event or place. Give each one a source, a scale and a lifetime.

Rebuild list (`03` §4, §6, §7 have the physics):

| Effect | The look |
|---|---|
| Pull | refracting lens, hot core light on the pulled hulls, inward streaks |
| Shove | refracting pressure front, dust shed from surfaces, accelerated bodies with streaks |
| Pin | landing flash, taut glowing cable to space, the victim's thrusters fighting |
| Bomb | blinking lamp lighting its hull; a room-lighting flash; a shockwave on the surfaces around it; debris |
| Rig (plough) | arcs from bow prongs to each captured rock; grinding sparks; refracting leading edge |
| The Rope | the rope as a diagram (doc 18 §2.3): thickness by class, colour by tension, taut or slack, a fray before a catastrophic break |
| Guns | Hose: instanced gold threads, one muzzle light per stream; Thump: a fat slug with a shockwave on what it lands on; Needle: a white line that lingers; Burn: metal goes orange then white |
| Hits | the target-local flash, spark spray and shield ripple of `03` §6.1 |
| Explosions | a fireball 2–4× the hull (VFX LOOK-05C) that **lights the room for a quarter second**, a shockwave on the surfaces below and around it, debris that keeps momentum, soot capped per VFX-02 |
| Engines | plumes that light the hull behind them and the surface below |
| Tumble | the corkscrew trail of `03` §7 |

## 8. The asteroid interior

The board (`05` §3) is the purest case of this page: darkness, a lamp, and materials that answer light
differently — wet-looking ore veins catch it, ice refracts it, gas pockets glint, basalt drinks it,
machines throw their own coloured light into the tunnels. Strata are drawn as geology (bands following
the rock's curve, branching veins), not a repeated photographic tile with grid seams (`02` C6).

## 8A. Director's pass · 20 December 2026: depth, motion and life

A review of the picture against this page. The light recipe is right. The picture is still flat,
still and empty, for three reasons that each have a fix. Jobs are in
[the work list](../../plans/first-hour/fh2-jobs.json), on the `art` board, built with the Forge kit
([visual assets](../../docs/visual-assets/README.md)).

### 8A.1 Depth is in the asset

Ships cast no real shadow on the default preset, and the game never lowers quality at run time, so a
hull has to read as solid by itself. One bake that every hull, rock and deck passes through at load:
a crease pass that darkens concave seams and joins; a cooler, darker underside; a thin lit line on the
upper silhouette in the faction's colour. One function, not per-ship art. (FX-HULL-DEPTH-BAKE)

### 8A.2 Things move like they have mass

| What | Motion | Job |
|---|---|---|
| Every ship | nose dips on a hard brake; recoil on heavy guns; a swing toward the anchor when the Rope bites; a flinch on the side that was hit | FX-SHIP-BODY-LANGUAGE |
| A struck body | holds 50 ms, snaps along the hit, eases back over 120 ms, flashes on the struck side | FX-HIT-WEIGHT |
| Speed | dust that streaks above cruise speed; two parallax layers of debris; plume length by thrust | FX-SPEED-READ |
| Damage | scorch at the real struck points; glowing seams; plates hanging open | FX-DAMAGE-SHOWS |
| Load | pod racks that fill in quarters; a loaded hull rolls slower into a turn and settles longer | FX-LOAD-SHOWS |
| A throw | a dotted path before; a tail in the pilot's colour after | FX-THROW-READS |

All of it is drawn pose and effects only. The simulation does not change. Motion has dwell: wind up,
act, settle. Reduced motion keeps the information and shrinks the movement.

### 8A.3 Places have something alive in them

- **The first frame of Adventure is a picture.** Helios is nearly black today. Compose the arrival at
  the spawn pose like a film frame: the station's sunward face in warm amber and its far side in cold
  fill; the giant behind it on the left third with banding that drifts; the Directorate Tower lit in rows
  like a ledger; a wrecked solar mirror far out sweeping a slow band of light across all of it.
  (FX-HELIOS-FIRST-FRAME)
- **Every sector has one wonder,** named in the canon
  ([sector wonders](../../docs/worldbuilding/sheets/worlds/sector-wonders.md)). Each is built to move,
  to be seen from the gate, to be flown to and touched, and to answer one verb. Ceres has the
  Cathedral, entered through the Mill: six rock halves on a slow shared orbit that grind sparks, with
  a gap a ship can thread once per turn. Vesta has the Furnace Crown and its Pour: a fall of glowing
  slag off the lip, dropping below the lane. (FX-SECTOR-WONDER)
- **Stations look inhabited from outside:** cargo sleds on apron paths that stop for the pilot's hull,
  one arm carrying a crate between two marks, a welder's intermittent spark, window rows that change.
  (FX-STATION-LIFE)
- **The claim is a place:** the drill turns, the smelter pulses, the winch reels, cable lanes are lit
  and a starved lane is dark. (FX-YARD-IS-A-PLACE)
- **The room watches:** gallery lamps, figures of light on the freight platform. (FX-ARENA-REACTS)
- **The lower deck looks like somebody worked there:** a dark floor under the cradle, lit rims on the
  hatch edges, a bright slot of lane light overhead, stencil numerals on the clamps, one sprayed
  handprint beside the handle, cold work lamps with one failing. (FX-UNDERDECK-LOOK)

### 8A.4 Travel is seen

A jump is ridden down a lane of ribs with the destination's sky growing ahead (FX-GATE-TRANSIT).
Docking is an approach with guide lamps and two clamps, and the station screen is composed over the
still-running bay with no black veil (FX-DOCK-APPROACH).

### 8A.5 Rules that hold for all of it

Protect aim and the horizon. Keep camera motion restrained. Budget the effect in a crowd
by sharing buffers and lights and dropping detail below the size of a pixel. Put riveted
plate, stencil and spray on working hardware. Let the swarm make the impossible shapes.

## 9. Who builds what

- **3D assets are Codex's lane** (owner's split, 2026-11-13/14): new or rebuilt models — arena sets, big
  rock bodies, station decks, enemy silhouettes — are requested through
  `design/program/fleet/drafts/asset-findings-for-codex.md`, one entry per need with the frame that
  shows the gap.
- Lighting, materials, VFX, sky and composition are this program's (Lane 1 direction, Sonnet/Devin
  packets), through the existing owners: `src/render/nocturne/`, `src/render/bloom.js`,
  `src/render/spaceBackground.js`, `src/data/lookMoods.js`, `src/render/vfx/`.

## 10. Done when

1. Golden frames (the bible's twelve, plus Swarm r1/r3/r10, Helios approach, the board) show light
   landing on surfaces in every frame, and no medium in clear space.
2. Each frame survives a side-by-side with the three references on the question "does every glow
   have a source and land somewhere?", judged by a fresh reviewer.
3. A stranger finds the player's ship in under a second in Swarm r10 and names five enemy kinds by
   sight.
4. Total look cost (shadow + bloom + media + light pools) ≤ 4 ms per frame on the owner's laptop at
   preset low, and 60 fps holds in Swarm r20.
5. The owner looks at the golden frames and says it looks like a real game.
