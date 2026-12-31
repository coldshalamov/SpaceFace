# Engine target

**Design reference from 22 December 2026.** Follow [active assignments](../../build_map.md#work-in-progress) for implementation order. Use [Codex E–G](../../plans/first-hour/CODEX_FLIGHT.md) for rendering decisions on the joined game.

Two independent designs and two cross-examinations were merged into this one decision. No game, test or benchmark
was run for it. Numbers marked *proposed* are design targets nobody has measured. Until the code read reconciles this
page, [TARGET](../program/engine/TARGET.md) describes the running engine and the
[performance plan](../../plans/first-hour/PERFORMANCE-PLAN.md) holds the pass lines.

## 1. The decision

The proposals below reflect the costs we saw in December. What would we choose with today's workload? A replacement can be worth trying even when it cuts across several old jobs. The useful comparison is the same player action, including the work needed to get the result back on screen.

1. **Keep WebGL2 working.** Evaluate a bounded WebGPU alternative against the actual bottleneck (section 3).
2. **Start from the working game.** The 60 Hz simulation worker, Rapier 3D, shared-memory snapshots, save format,
   Web Audio and HTML menus are the comparison. Existing saves and replay evidence matter across a change.
3. **Look for work we can drop.** Which solid objects could draw together? Which hot objects benefit from casting
   light? What gets prepared twice?
4. **Find where a decision belongs.** A shared parts table or loading list might remove duplicate work. If an old
   boundary makes a simple move hard to build, try moving it. For example, could a crowd fighter and a full ship
   leave equally usable wreckage without paying the full ship cost for every fighter?
5. **Measure the current bottleneck.** Trial 1 on 23 December found no gain from discarding draw calls in its scene.
   Recheck the limiting stage when the scene, combat engine or hardware changes.

What it is for: a haul with weight, a crowd that parts, and a release the player sees on the picture where it happens.

## 2. The target, layer by layer

### Budgets

Reference: packaged build, Core Ultra 7 155U, AC power, Balanced, 720p world on a 1080p 60 Hz screen, moving fight.
The adopted figures come from the performance plan. Where that plan gives two garbage figures, this page picks 150 KiB
over "near zero".

| What | Adopted |
|---|---|
| Picture | 60 fps, no game-caused gap of 50 ms or more |
| Press to visible result | 50 ms p95, 75 ms p99 |
| World pace | at least 0.99 of the requested speed over the worst ten seconds |
| Page, per frame | prepare 1.5 ms, submit 5 ms, HUD 1.5 ms |
| Graphics chip, per frame | 12 ms working budget; 11 ms before native 1080 becomes the default |
| Simulation step, p99 at swarm12 | pass line 16 ms, working budget 12, goal 8 |
| Garbage per simulation step | 150 KiB, then stop. Chasing zero buys nothing a player can feel |
| Launch | title 10 s, new run 5 s, Again under 3 s; nothing links or uploads for the first time after control |
| Shaders and materials in a room | 16 programs in the world pass, 24 in all, 24 material changes. This protects launch time. It is not a frame-rate plan |

The press budget is already spent today. On 21 December the picture was 36 and 39 ms old at the median, and 85 and 101 ms
at p95, when it was handed over for display (Swarm and Adventure). No graphics API fixes that.

| What | Proposed |
|---|---|
| Processor time per typical frame, all three heavy threads together | 14 ms: page 6, simulation 5, graphics process 3. Record watts beside it |
| Graphics chip split | shadow 0.6, light map 0.4, backdrop 1.0, solids 3.0, effects 2.2, bloom 0.8, final image and HUD 1.5; total 9.5 ms |
| Solid shader | a full 720p screen of floor in 3 ms. A feature that breaks this is removed |
| Solid draws | about 90. A guide: never drop a silhouette to meet it |

### Graphics API

WebGL2 through the pinned Electron shell and the browser. One three.js revision everywhere: the vendored copy says r184
and the package file says 0.186.1, so one of them goes. three.js stays as the loader, maths and WebGL state layer.

No portable "device layer" is built in advance. A small shader set and a fixed row layout are what would make a later
port small, and both are worth having anyway.

### Solid things

- **One table of parts.** A hull base, a gun, a pod and a torn plate are each a row that lives as long as the body it
  belongs to. A fit is several rows. A wreck keeps its rows and loses some. There is no cooked shader or mesh per fit,
  because fits multiply. Crowd ships, the
  player's hull and rocks are partly there already. The work is to finish it, not to start it.
- A row holds pose, paint, wear, heat, flash, damage and material number. Only changed rows are sent. Today a
  single-shape fitted row is 144 bytes. Shrink it only if upload shows up in a measurement.
- Nothing walks a scene at draw time. Nothing checks readiness per draw.
- A wreck joining or leaving a haul changes owner, not picture: same rows, new source of pose, on the committed tick.
- Exact direct draws stay legal for a body the table cannot hold yet. An invisible or stand-in body is never legal.

### Shaders

*Proposed* end state: **11 shaders and at most 3 guests.** Solid, solid depth, glass and shields, sky, glow (sparks,
beams, trails, rings), smoke, light splash, bloom down, bloom up, final, marks. A material is a row of numbers: roughness,
metal, edge paint, grime, glow. If the look trial misses more than three finishes, use four solid shaders instead of one.

### Light

- **One light map on the play plane, in every place.** It follows the camera. The Foundry has it today: 96 by 78,
  8 world units a dot, up to 48 lights, with walls that block. It is not a new invention. It is one room's feature that
  the whole game should have.
- **Hulls get a lit side.** The deck and wall shaders already read the slope of the map to find the way to the light. Hulls take
  one flat sample.
- Shots, engines, blasts, slag, machines and signs write to it. The pooled point lights stay until every cue that needs
  one reads clearly without it.
- One hard key light per place, a cool fill, and one shadow map for the pilot, the haul and large bodies.

### Effects and final image

- One particle system: a birth record from the page, motion computed in the shader from age. That pool exists. Older
  emitters move into it and are deleted.
- Limit overlap, not count. Protect the hit core, the Rope and incoming threats first.
- Resolve at 720p, then sharpen to the screen. Fold every other full-screen step into the resolve. Folding the resolve
  into the 1080p step as well would run its samples on 2.25 times the pixels, so that split stays unless a measurement
  says otherwise.
- World resolution is chosen once per preset and never changes during play. HUD and text draw at full resolution.

### Loading

- **One list and one promise.** The list holds the shaders, parts and textures a place needs. The title compiles it. The
  loading screen waits for files, uploads, shaders and one hidden frame that links and uploads nothing new.
- **Reserve seats, not only shapes.** For each round, count the peak of living, scheduled, possible reinforcements and
  wrecks left behind, including a carried haul. A reservation reports seats required, drawable now, staged and drawn directly.
- Graphics readiness never changes what spawns.

### Simulation, time and response

- Fixed 60 Hz worker, one writer per fact, seeded, saves unchanged. Rapier 3D stays: its solve was 0.94 of 20.09 ms in the
  19 December Adventure profile. The cost is the code around it.
- One spatial index with separate queries for movers, shots and cover. Share crowd questions between pilots and keep each
  pilot's own decision. Warnings, cuts and contacts never wait for a slower thinking turn.
- Spread out only cosmetic work when many ships die at once. Damage, credit and custody settle on the deciding tick.
- **One presented instant.** Camera, hulls, Rope ends, sound and flash show the same moment. The Rope never parts on screen
  ahead of the simulation. If release feels late, shorten the delay for everything (trial 3).

### Screens, sound, saves, language

HTML for menus, shops and text. In flight, marks that move with the world are drawn, and the page is not measured.
Web Audio, the authored cues and the save format stay. Type-check only the shared row, event and save shapes. No Rust or
TypeScript conversion.

### Look

The engine's job is contrast and cause: **the brightest thing in the room is the thing the player just did.** The light map
allows a floor that stays dark until violence lights it. Whether to use it that way is the owner's choice, made from
pictures in trial 4. The [hit-game sheet](../../plans/first-hour/briefs/dir.hit-game.md) already settles these:

- The pilot is the one pale, cool ship. Enemies are dark bodies with hot lights and rims.
- A dead ship keeps its paint and loses its lights. A haul is lit by what it passes and hits, not by its own lamps.
- The Rope is a thin blue line that reddens with stress. Light on the floor may never make it read as a beam.
- Shrunk to 320 pixels wide, any fight frame still shows the pilot, the Rope and the nearest threat.
- Neon clockwork: gear teeth, stencil, riveted plate and spray paint.

## 3. WebGPU

Keep the current renderer as the default while testing whether WebGPU helps the measured cost of the current game. The observations below predate the combined Blood build.

### Evidence

| Over budget | Reading | Would WebGPU help? |
|---|---|---|
| Simulation | step p99 49.0 ms Swarm, 37.6 ms Adventure | No. It is a graphics API |
| Preparation and HUD | prepare 6.5 and 5.7 ms, UI 1.7 and 1.4 ms, medians | No. That is our own code |
| Drawing on the page | 13.5 and 13.1 ms medians | Unknown. Swarm made 75 solid draws and 56 material changes, Adventure 140 and 112, in almost the same time |
| Launch | 35.1 s Swarm, 30.1 s Adventure | Unproven. It compiles without blocking, but the shaders still have to be compiled |
| Graphics chip | frozen 720p Foundry about 13 ms median on 10 December | Never measured on this laptop. It does not make the same pixels free |

The first four rows are one source flight on 21 December (`e22cc5d1d3`, Intel graphics, 720p, 20 seconds a door). The rooms
differ, so equal draw time is a warning against blaming draw count, not proof of another cause.

Outside results are mixed and none used this chip. One [Apple M4 scene](https://csarko.sh/research/webgpu-vs-webgl2) went
from 24.2 to 22.7 ms, and from 55.1 to 45.2 ms at four times the pixels. A
[three.js test](https://discourse.threejs.org/t/91904) with 4,000 separate objects went the other way. Neither predicts this game.

### What it would cost

- 89 custom shader constructions in 47 files and 123 shader-hook references in 42 files. None of that code runs on three.js's
  WebGPU renderer. The post chain, upload control, device recovery and diagnostics are replaced too.
- three.js's own WebGPU renderer is not a shortcut. Its [manual](https://threejs.org/manual/pages/webgpurenderer.html) still calls it
  experimental, and it does not accept our custom shaders.
- The free browser link would lose players. [One survey](https://web3dsurvey.com/webgpu) puts WebGPU at 83% of devices. The
  game we sell ships its own Chromium, so browser reach is no argument there.
- The Steam overlay path has never been tried with it. Indirect draws are ruled out because Intel lists a
  [driver hang](https://www.intel.com/content/www/us/en/support/articles/000102979/graphics.html) on related chips. The 155U
  is not named.

### What we give up by waiting

Complete pipeline state known up front, cheaper state changes, and smoke and grit that a passing haul really pushes aside in
thousands of pieces. That last one is a picture no player has seen here, and it is the best reason to come back.

### What earns a wider trial

Replay equivalent content through one expensive pass. A repeatable saving after transfers and integration, with matching visuals, opens an opt-in joined slice. Check ordinary flight, crowd load, recovery and WebGL fallback before considering any default change. A benchmark does not authorize deleting WebGL2.

<a id="4-trials-before-this-is-final"></a>
## 4. Earlier trial designs

These are optional diagnostics. Choose the one that answers the open question. Reuse the existing instrumentation and reserve a quiet, plugged-in hardware session under game-lock for a performance claim. Follow the [fast loop](../../docs/AGENT_FAST_LOOP.md#land-a-change) for normal development.

### Trial 1. What does the frame wait for? Run first

One Foundry fight in eight-second blocks: **A** ordinary; **B** draw calls swallowed; **C** world at 640 by 360; **D** ordinary
plus a spare thread burning 5 ms every 1/60 s. Read page draw time, page total, step time, graphics time and watts.

| Result | Build first |
|---|---|
| B and C both cut draw time by 30% or more: pixels | solid shader, light map, final image |
| B cuts it by 30%, C does not: number of calls | table of parts. Trial 5 opens |
| B cuts it by less than 20%: our own code | table of parts and the end of scene walks |
| D raises it by 20% or more: threads fight for the chip | simulation cost, then consider moving drawing to its own thread |

If two are true, take the larger. **Default: pixels**, because that work also improves the picture.

**Result, 23 December: our own code.** Foundry round 12, about 20 ships in view, in a headless browser and not the desktop
window, with other work on the machine. Three rounds, averages:

| | Frames a second | Page draw | Whole page | Graphics chip | Draws |
|---|---|---|---|---|---|
| A ordinary | 26.7 | 23.7 ms | 31.1 ms | 21.0 ms | 145 |
| B draws swallowed | 27.3 | 23.4 ms | 30.6 ms | 4.2 ms | 155 |
| C world at 360 lines | 29.1 | 20.7 ms | 27.6 ms | 13.6 ms | 133 |

The page alone fills two display frames. The chip is over one frame too, so pixels are the second job, not no job. D and
watts were not run. A third of the draws (46 of 145) were unbatched stand-in hulls for two ship types.

**What our own code spends it on, same day.** Ending the scene walks alone wins nothing you can measure: a picture lists about
930 nodes and poses about 770, some 5 ms of a 35 ms page. The largest share is the draw pass (12 ms, half of it setting up
materials), then ship sync and effects (6 to 7 ms each). So the order is: fewer draws with their own material (engine jets were 13
of 99, now one), then fewer numbers set per draw. Page time moves four-fold with other work on this machine, so compare old and
new in turns in one run.

### Trial 2. What does the launch wait for?

**A** cold start with a new profile. **B** the same with the profile kept. **C** a blank page that compiles and draws only the
shaders A needed. Count real link calls, and seats requested against seats drawable, at the first reinforcement.

| Result | Build first |
|---|---|
| C at or under 4 s | the one list. Our own queue is the wait |
| C at or over 10 s | fewer, shorter shaders. Tidying the queue cannot reach 5 s |
| C between | both, list first |
| B at or under half of A | work on the first launch only, and compile during the title |
| B close to A | find out why the kept cache does not help, before anything else |

**Default: the one list.**

### Trial 3. Where does the release lose a picture?

Two matched 15-second crowded clips with repeated latches and cuts, drawing 1.5 steps behind (today) and 1.0. Follow each cut
from press, to step, to the first submitted picture that shows it, to the display.

| Result | Decides |
|---|---|
| Step p99 over 12 ms, or pace under 0.99 | fix the largest stall in the simulation turn first. Leave the delay alone |
| Healthy, and 1.0 shows the cut a refresh sooner on most cuts with no holds, aim jumps or loose Rope ends | draw 1.0 behind |
| Submitted early, displayed late | fix the frame queue |

**Default: keep 1.5.** A short clip can veto a change. It cannot certify the 50 and 75 ms goals.

### Trial 4. Does the new look work, and what does it cost?

One standalone WebGL2 page outside `src`, made from shipped meshes: floor, two machines, 40 hulls, 20 rocks, a haul on the Rope,
2,000 sparks. It uses only the solid, glow, light, bloom and final shaders. Open it in the packaged window with and without the
Steam overlay switches, at three light map sizes and at three times the glow. Show the owner a side-by-side with today's
picture and a ten-second loop.

| Result | Decides |
|---|---|
| Owner prefers it | solid shader and light map go in everywhere, at the smallest map that looks the same |
| Up to three finishes missed | they become guest shaders |
| More than three missed | four solid shaders |
| Graphics 9 ms p95 or less, page 3 ms or less | the proposed budgets stand |
| Graphics over 11 ms | cut the solid shader and bloom before building anything |

**Default: keep today's materials and extend only the light map.**

### Trial 5. Is there a prize in WebGPU? Gated

Use [Codex G1–G4](../../plans/first-hour/CODEX_FLIGHT.md) for the experiment and decision. Require the real adapter and actual backend. When testing the packaged Steam experience, verify overlay behavior there. Preserve the WebGL2 fallback.

## 5. What replaces what

These are possible replacements. A small trial can start on one route. Following the last caller through both doors tells us when the old part can go.

| Today | Becomes |
|---|---|
| Solid bodies still drawn as private direct meshes | rows in `src/render/instanceLayer/`, which already carries the fitted player, traffic and rocks |
| 89 shader constructions and 123 hook references | the small shader set plus numbers in rows |
| Waits and guards spread over `pipelineReadiness.js` (4,924 lines) and `residencyManager.js` (13,183 lines) | the one list in `src/core/loadSession.js`. Device loss, recovery and upload pacing are kept |
| Reinforcement seats shared out by roster weight in `load/warmPaths.js` | the peak count per round. The simulation already works out its next grant in `readNextSwarmReinforcementStock`, and no other code in `src` calls it |
| A hull reservation that says "ready" after a rejected admission or a short reserve (`instanceLayer/bodyArchetypes.js`) | one that reports real seats. Ships still appear today, but may cost a private draw each just as the crowd arrives. **No trial needed: fix now** |
| `arenaSets/foundryEventLight.js`, one room | the shared light map |
| Two pooled point lights | the light map, once no cue depends on them |
| Older particle emitters, including the `three.quarks` flow in `vfx/forceParticleFlow.js` | `vfx/gpuParticlePool.js` |
| Separate full-screen passes | one 720p resolve and one sharpening upscale |
| Page measurements in flight, about 36 a frame in a headless HUD tape | drawn marks. Text sizes are measured only on resize |

`renderer.js` is about 28,000 lines. It gains nothing new and loses code with each row above. No line-count target is set for the game.

**Order:** the reservation fix, then trials 1 to 4, then the step trial 1 names, the light map everywhere, the one list, and the rest
of the table and shaders. Simulation work already on the board carries on throughout, because no trial can make it wrong.

**Refused:** a second renderer, compute culling, indirect draws, meshlets, tiled lights, a custom physics solver, a Rust or
TypeScript rewrite, a new save format, a new sound mixer, a shader or mesh per fit, a 900p default and resolution that changes during play.

## 6. Still unproven

- **Why drawing takes about 13 ms.** Waiting on the graphics process, threads sharing two fast cores, and our own code are all live.
- **The age of the picture.** How much of the 85 to 101 ms is the chosen 1.5-step delay, how much is late steps and how much is slow
  drawing. Nothing measures the last leg to the screen.
- **Any packaged reading of the current build.** The 21 December flight ran from source in an automated browser, on a machine whose load
  was not recorded. The Steam build draws through a different path that has never been measured.
- **WebGPU on this laptop.** No reading exists.
- **The light map's price.** Overlapping splashes and full-size readers cost more than the map's size suggests. The 0.4 ms is a guess.
- **Two opposite lights.** A summed map can cancel their directions and mix their colours, so a hull between red and blue may look flat
  purple. Trial 4 must include that case. Struck hulls keep their own flash.
- **Eleven shaders** covering every authored finish, and one solid shader staying cheap enough.
- **How much the table of parts saves.** It is worth having for launch and for crowds. Its frame-rate gain is not known.
- **The 14 ms total and the graphics split.** These are arithmetic, not a prototype.
- **The haul.** Nobody has flown one. Feel can still change what the engine has to carry.

**For the code read to settle:** TARGET still describes `src/core/spatialHash.js` and `DisplayClock`. Neither is in `src` any more, so the
one grid and one clock it lists as targets may already be done. One preset still turns on resolution that changes during play. The two three.js versions need one answer. Every owner named in section 5 needs its callers listed.
