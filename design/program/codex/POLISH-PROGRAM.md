# THE POLISH PROGRAM: twelve workflows that make the SAME game feel like a 2026 A-list release (run before new features)

**The owner, 2026-12-01:** "this game isn't nearly as polished as a game on steam would be... It's more than making
extra features... there's quite a bit of technical magic that has to happen to produce the experience." And, on what
Codex needs from the lead: "it's the creativity and general direction of ideas that codex is missing as long as you can
describe what we want."

So every workflow below has two layers:
- **What we want:** the experience, decided by the lead. Where a choice is made here, it is made: do not reopen it,
  and do not invent past it. If a measurement proves a decision impossible at a preset's budget, keep the soul list
  (P11), choose whatever keeps the polished minute true, and log why (TASTE-RULES settles the rest).
- **The loop:** measure → find the worst offender → fix it the way shipped engines do → gate it so it never comes back.
  This is your part: find the files, run your checks, pick the implementation.

This program runs **first** (PRIORITIES row 1.5). New-feature plans wait until P1-P8 are green.

## The target in one sentence
**Polished SpaceFace is a heavy, calm machine room lit by its own lamps: every body has weight, every motion is
continuous, every line of light is crisp, every hit lands in the body and the speakers, and the camera never flinches.**

## The polished minute (compare every build against this, in the player's senses)
- **The first 2 s:** the window opens on the Foundry hall already lit: no black screen, no bar. Work lamps pool warm
  light on the steel deck, the machines idle with a low hum, and the title sits over the live room.
- **The first input:** the ship answers on the next frame. Thrusters flare on the press, speed builds after; the hull
  leans into the turn and settles. The HUD powers on plate by plate in under a quarter of a second.
- **The first shot:** the muzzle flashes on the frame the button goes down, the hull nudges back and recovers, and the
  round lands with a spark and a dry metallic tick. A heavy hit flashes the struck panel white-hot, the hull gives under
  it and carries the push, and a low thud lands in the speakers. The camera does not move.
- **The first throw:** the Line latches with a magnetic clunk and snaps taut; the reel ratchets; the release whooshes
  and the line goes slack in a smooth arc. The rock tumbles end over end like a bowling ball, scrapes sparks across the
  deck and bowls a hostile over, which tumbles into the next.
- **The busy moment:** forty bodies in the air and nothing steps, stutters, pops, freezes or flickers; the frame-time
  trace is flat. The sound is full but never mush: your gun and your Line on top, distant fights a murmur.
- **The end of a run:** the world eases out (no hard cut), the summary plates slide in, the numbers roll up like an
  odometer, and `Again` is already focused.

Any moment of a real build that differs from this in a way you can name is a polish defect: log it (P12) and fix it.

## Start from what exists (never build a second one)
The engine already has much of what these workflows name. Find the owner and extend it; a second implementation is a
defect (P10, CX-081). The lead found these on 2026-12-01 (verify them; the tree moves):
- **One world clock and render interpolation:** `src/render/snapshotFence.js` (the playout buffer and the game's one
  extrapolation owner) and `src/core/presentationRunner.js` (the interpolation alpha). `npm run check:one-clock`
  guards it.
- **Shader warm-up:** `src/render/precompile.js` (the precompile salvo). The title already compiles the Foundry hall
  against the flight light rig (LOAD-2).
- **The audio master chain:** `src/audio/audioSystem.js` builds master → limiter → SFX and music buses. The "limiter"
  is a DynamicsCompressor (threshold −6, ratio 12), so it is really a compressor. Ducking lives there and in
  `cuePriorityBus.js`; doppler is a parameter.
- **Ambient occlusion:** GTAO exists in the render-graph route (`src/render/post/spaceRenderGraph.js`, used when
  `video.renderGraph` is on). The default present route is the bloom composite (`src/render/presentPath.js`).
- **Anti-aliasing:** `src/render/bloom.js` has MSAA plumbing that sanitises and proves a multisample target, but its
  balanced setting requests **0 samples**, and on the bloom route the canvas is created without antialias.
  **Measure what each preset draws today. If any preset draws with no anti-aliasing at all, that is the first
  image-quality fix in this program.**
- **Shadows:** the lead found shadow maps enabled only in the labs and the nocturne runtime, not in the main flight
  renderer.
- **Ship micro-motion:** `src/render/shipMicroMotion.js` is the likely owner of hull lean; check it before adding any.
- **Hit feel:** `src/render/feel.js` owns it today: recoil, crunch and impact-kick maths, plus a hit-stop ramp, camera
  trauma and an FOV punch. Make it the one owner of the impact punch (P4). Its freeze, trauma and FOV-on-hit outputs go
  to zero (R10, P4).
- **Quality presets:** `src/render/adaptiveQuality.js`. The owner's rule: chosen once at boot, never switched during
  play.
- **Measurement:** `perf:renderer-info`, `perf:spector`, `perf:memlab`, `check:sim`, `check:replay`, the backend
  check's frame-timing budgets, and the CX-007 bots. Use these before writing new tools.

## The motion vocabulary (decided: every animated value uses one of these)
| Name | For | Curve |
|---|---|---|
| **settle** | anything physical or instrument-like: ship lean, gauge needles, the camera's lead and zoom | a critically damped spring, never overshooting: 90-160 ms for needles and lean, 250-400 ms for the camera |
| **machine** | UI plates and panels, lights powering on, screen transitions | cubic ease-out, 180-240 ms in, 120-160 ms out |
| **drain** | a bar losing value | the bar drops at once; a pale chip of the lost amount holds 250 ms, then drains over 300 ms |
| **roll** | counting numbers (scrap, credits, tonnes, score) | an odometer roll over 300-600 ms, ease-out, tabular figures |

**Never:** bounce, elastic or overshoot easings (they read as cartoon; this game is machinery), and never a linear fade
on a light. A hit flash is the one instant change allowed. Markers glued to bodies (P1) do not ease at all: they sit
exactly on the drawn pose.

## P1. Frame pacing: smooth beats fast
**What we want:** the world is one continuous film.
- In the busiest fight, every ship, rock, spark, trail and the Line moves in one rhythm. So does every HUD marker glued
  to a body, and none is a frame behind its owner. A tag that trails its ship by a frame is the most visible "web game"
  tell.
- The owner's #1 complaint (2026-11-29) was things moving at different speeds and frame rates, freezing while others
  move, then "blipping". His worst bug ever was a 3-8 s world freeze. **Any freeze, blip or stepped layer outranks
  everything else in this program.**
- **No stepped motion:** nothing on screen updates on every 2nd, 3rd or 4th frame. Trails, cosmetics and bands once
  did, and the owner saw effects "pump like a lower framerate".
- When the machine is stressed, nothing on screen gets worse during play (no runtime adaptive quality). The
  architecture holds the frame instead: time-slice off-screen work, never on-screen motion.

**The loop:**
- Find anything that reads a raw latest pose, or its own clock, instead of the one presented clock. It judders at 30
  and 60 fps. Extend `check:one-clock` to catch each kind you fix.
- **Frame-time consistency:** measure the variance, not the mean.
  - p99 frame time ≤ 1.25× the median.
  - No frame over 2× the target in a 10-minute bot run.
  - Present intervals land on vsync: no alternating 16/33 ms at 60.
- **Zero-allocation frame:** render, HUD and audio allocate nothing per frame (pooled vectors, scratch arrays,
  preallocated strings). Gate: heap growth per frame = 0 over a 60 s steady scene, measured with the sampling heap
  profiler.
- **No first-use stutter:** extend the precompile salvo until 0 programs compile after the first control, over 30 min of
  mixed bot play.

## P2. Motion quality: nothing jitters, snaps or pops
**What we want:** heavy and responsive, never floaty, never twitchy.
- **The ship:** the sim answers input on the next tick. The visual hull leans into turns, up to about 15° of roll toward
  the turn (settle). Thrusters flare on the press and speed builds after. Stopping, it settles; it never stops dead.
- **The camera (R10, R11):** calm. A slight lead in the direction of travel. Zoom changes take 250-400 ms (settle). No
  shake, ever: weight is told by the body, light and sound (P4).
- **Nothing appears from nothing, and nothing vanishes into nothing.**
  - Hostiles arrive through a gate or power on.
  - Pickups are ejected from what dropped them, with momentum.
  - Wrecks stay, cool and settle.
  - Effects end by fading or cooling, never by deletion on a frame.
  - A body is never gameplay-live before it is drawable.
- **When the ship is still, the image is still:** no camera drift, no shimmer, no crawling edges.

**The loop:**
- **Camera:** springs (CX-019). Pixel-snap the final camera position only if the camera is orthographic. With a
  perspective camera, fix shimmer with anti-aliasing and mips (P3).
- **Easing:** every visible change uses the motion vocabulary.
- **Blending:** ship state changes (boost, thruster sets, recovery from a tumble) blend over 100-200 ms.
- **LOD and residency:** use dithered crossfades (screen-door, about 250 ms), never a mesh swap. With CX-004, nothing
  pops.

## P3. Image quality: the techniques that separate "web game" from "game"
**What we want:** the Neon Industrial look at its cleanest:
- dark matte machined steel;
- crisp lit identity trims;
- warm pools of work-lamp light on the deck;
- tight clean glow around light sources.

The image reads **sharp and clean, like a well-shot product render**: never soft, smeared, muddy or noisy. Thin lines of
light (hull trims, the Line, trails, HUD hairlines) are the look's signature. Protect them above everything.

**Decided:**
- **Anti-aliasing:**
  - MSAA through the existing bloom plumbing: 4× wherever the preset holds its budget, 2× otherwise.
  - A single SMAA-class post pass only where MSAA can't be had.
  - **No TAA:** it ghosts thin, bright, moving lines, and those are our signature.
- **Glow belongs to light sources, not to the air.** Bloom stays tight around emissive lines and lamps. It never hazes
  the frame or lifts the blacks.
- **Contact:**
  - In the Foundry, every ship and loose body casts a soft shadow on the deck: one instanced projected decal for all of
    them, tighter and darker as the body nears the deck. It is also how a player reads height.
  - A body resting on the deck gets contact darkening (AO, or the decal at rest).
  - In open space there is no surface, so rim light does the depth work.
- **Black is black.** The deck stays dark between lamp pools, and the UI never washes it out.

**The loop:**
- Apply the decided AA.
- **Texture audit:**
  - every texture has mips;
  - anisotropic filtering is 8-16× on the deck and hulls (several places use 4 today);
  - colour spaces are correct: sRGB for albedo, linear for normal and ORM.
- **Particles:** soft (depth-faded) where they meet the deck or hulls, correctly sorted, premultiplied alpha.
- **Tonemapping:** one tonemapper (CX-118) and a fixed exposure per scene.
- **Z-fighting:** audit coplanar surfaces in every arena; decals use polygon offset.
- **AO:** per preset (P11).
- **Shadow maps:** wherever one is used, snap its texels so it doesn't swim, and tune slope bias per material.
- **Gate:** no stair-steps on hull edges, trims or the Line in 1:1 crops at every preset.

## P4. Game feel: the craft of a hit
**What we want:** every hit lands like steel on steel, and the camera never moves (R10). Weight comes from four things
only:
- the body: momentum, give, the tumble;
- light: flash, sparks;
- sound: layered, with low end;
- consequence: what the hit bowls over.

**Decided:**
- **No freeze of any kind:** not the world, and not one body. Things that freeze while others move and then blip were
  the owner's #1 complaint. This overrides every hit-stop line in the library (CX-011, CX-018 and CX-135 are amended).
- **The camera stays out of it:** no shake, no trauma and no FOV punch on hits. The only zoom is P2's settle zoom.
- **The hit hierarchy:**
  - **Light hit:** a spark and a dry metallic tick.
  - **Heavy hit (the impact punch):**
    - the struck panel flashes white-hot for 2 frames;
    - the hull compresses about 3% along the hit direction and recovers (settle, about 100 ms);
    - the body visibly carries the push;
    - sparks, and a low thud.
  - **Kill:**
    - a 3-frame bright core flash;
    - the hull breaks into wreck pieces that keep the hit's momentum;
    - embers cool over about 1.5 s;
    - the wreck stays and settles.
- **The tumble (the owner's image):** a knocked hostile tumbles end over end like a bowling ball. It is visibly heavy:
  about 1-2 turns a second, never a blur. While it skids on the deck it scrapes sparks and grinds, and it bowls over
  whatever it hits.
- **The gun:** the muzzle flashes on the press frame. The hull takes a visual-only recoil nudge of about 1-2 WU and
  settles back in 120 ms. This is presentation only, never the sim.
- **The Line:**
  - **latch:** a magnetic clunk, and the line snaps taut in 1 frame;
  - **reel:** a ratchet whose pitch rises with tension;
  - **throw:** a whoosh, and the line goes slack in a smooth arc. It never vanishes.
- **Powers:** each winds up over 2-4 frames (a light gathers from the first frame) and leaves a residue (dust settles,
  sparks cool).
- **Layered impacts:** each impact sound is a transient, a body and a tail, from different samples (CX-066).

**The loop:**
- **Gate:** the frame-diff test (a visible change within 1 frame of every input).
- **Gate:** CX-007's "danger reads" metric.
- **Gate:** the impact punch never touches the sim: `check:sim` is unchanged with it on or off.

## P5. Audio polish: the mix of a shipped game
**What we want:** the sound of a heavy machine room. Full but never mush, and never tiring over a 20-minute run.

**Decided:**
- **Priority:**
  - your gun, your Line and hits on your hull are always on top;
  - hostiles near you come next;
  - distant fights are a murmur.
- **The room:**
  - The Foundry is an enclosed steel hall. It gets a short reverb (about 1 s) with metallic early reflections, so
    impacts ring in the room.
  - Open space is drier, with a long soft tail only on the biggest blasts.
- **Low end:** impacts own the sub-bass. Everything else is high-passed at about 80-100 Hz to leave them room.
- **No repetition fatigue:** every frequent sound has 3 or more variations, chosen round-robin with ±1-2 semitones of
  pitch and ±1.5 dB of gain.
- **The master chain:**
  - keep the existing chain;
  - its last stage becomes a true lookahead limiter (AudioWorklet, ceiling −1 dBTP);
  - the current compressor stays as the gentle glue it effectively is.

**The loop:**
- Check what exists first, then complete each of these:
  - ducking (music under combat at the existing −3.1 dB, SFX under radio lines);
  - panning by screen position;
  - distance attenuation;
  - doppler on fast fly-bys;
  - priority voice stealing that never drops the player's own sounds (AUDIO-AUDIT-1's caps).
- Every start and stop gets a 5-10 ms fade, and loops are seamless (CX-065).
- **Gate:** an offline render of a busy 60 s Swarm bounce, checked for:
  - true peak ≤ −1 dBTP;
  - no clicks (a sample-discontinuity scan);
  - loudness within targets.

## P6. Interface polish: the invisible professionalism
**What we want:** the same deckplate HUD and screens, made sleek. The owner asked for "more complex, less lopsided, more
intentional… bevel, borders, outdent… microinteractions". These are machined instrument panels, not web pages.

**Decided:**
- **Four states on every control:**
  - **rest;**
  - **focus or hover:** the plate's edge light comes up (machine, 120 ms);
  - **press:** the plate insets 1 px and darkens;
  - **disabled:** dim, with no edge light.

  Focus is shown by the edge light, never the browser's outline.
- **Power-on:** a screen's plates slide 12-16 px into place, and their edge lights sweep on left to right in under
  240 ms. Closing reverses in about 140 ms. No fades through black and no white flashes.
- **No plain circles or rings as decoration** (the owner's note on the HUD). Anything round gets a machined treatment:
  a bevelled bezel, tick marks, a lit segment.
- **Calm when calm:**
  - secondary readouts rest at about 75% brightness and come up to full when they matter (heat while firing, hull when
    hit), with machine easing;
  - primary readouts (hull, the current objective) always stay at full brightness.
- **Numbers never jitter:** tabular figures everywhere, and changing values roll.

**The loop:**
- **No layout shift:** reserved space for changing text, tabular figures, fixed-width numeric boxes.
- **Focus management:** focus is never lost and never on a hidden element. When a modal closes, it returns to the
  control that opened it.
- **Input glyphs** switch instantly between keyboard, pad and touch (CX-072).
- **Every size:** 720p, 1080p, 1440p, 4K (UI scale), ultrawide (21:9 safe areas), phone.
- **Gate:** the bench at every size shows no clipped text, overlaps or offscreen controls. Walk every control
  (`--walk`).

## P7. Stability: it never breaks
**What we want:** the player can never lose a run or a save to the game itself, and never sees a raw error.

**Decided:** a recoverable fault keeps the world running and says one calm line at most:
- **Lost GPU context:** the view restores within about 1 s behind the plate `Restoring the view…`.
- **Missing asset:** the body draws in its authored flat colour, silently. Log it for yourself.
- **Damaged save:** load the last good backup automatically, and say `Your last save was damaged. Loaded the one before
  it.`

Add both lines to COPY.md in its format.

**The loop:**
- **Chaos soak:** an 8-hour run of CX-007 bots with randomised inputs across both modes, with random alt-tab, resize,
  pause, save/load and quit/continue. Gate: 0 crashes, 0 unhandled errors, 0 stuck states (CX-008, CX-009).
- **Edge cases:** a display change mid-game, context loss, low memory (apply pressure on purpose), a slow disk, a
  missing asset, a corrupt save.
- **Determinism:** the same seed run twice gives the same state hashes.
- **Error budget 0:** any console error in a bot run is a bug, with an owner and a fix.

## P8. Loading and boot: never a black screen
**What we want:** the game opens like a curtain on a lit room.
- The first image is the world, lit and alive, within 2 s. The title sits over it.
- Everything else streams behind it while the player can already act on the title.
- No bars over black. If something must visibly load, it is the game's own machine (the loading terminal art), never a
  web spinner.
- **Never trade play smoothness for boot speed (R27):** a shortcut that makes the title faster but costs a hitch later
  is refused.

**The loop:**
- CX-002's targets.
- Progressive streaming by distance and visibility, with prefetch along the route (CX-004).
- **Gate:** a nightly cold-boot trace, with time to title and time to first control on the scoreboard (CX-080).

## P9. Perceptual regression testing: the A-list QA backbone
**What we want (the eye for a diff):** judge at play size, not in a zoomed crop.
- A change is a **regression** if the frame reads softer, muddier, noisier, darker in the wrong places, or less readable
  at a glance.
- It is an **improvement** only if it reads better at play size.

**The loop:**
- **Goldens:** capture the 24 fixed moments (CX-080) nightly at fixed seeds. Compare each with its last approved image
  by SSIM or FLIP, and flag differences with side-by-side crops. You accept or reject each one with vision; accepted
  ones become the new goldens.
- **Performance CI:** every merge records frame-time percentiles, sim ms per tick, memory and load times on the fixed
  scenarios. A regression of more than 5% blocks the merge.

## P10. Engineering professionalism: the codebase behaves like a studio's
- **One system per idea** (CX-081), with clear owners (MODULE_MAP).
- **Data-driven tuning:** numbers live in data files (the decided sheets), not as literals in gameplay code.
- **Types at the boundaries:** `tsc --checkJs` on the sim, its messages and the save schema.
- **Lint the refusals** (CX-139).
- **Named timing scopes** on every owner (CX-082's overlay): available in dev builds, free in show builds.
- **Reproducible release candidates only** (CX-104).

## P11. Hardware coverage: it runs well where players are
**What we want:** Low on the owner's laptop is the reference. It must look **intentional, not broken**: a deliberately
simpler image that keeps the soul.

**Decided, every preset keeps:**
- crisp lit trims, the Line, and tight glow on light sources;
- contact shadows under bodies on the deck;
- the full simulation and physics (R14: faster, never dumber);
- readable hits;
- the HUD;
- the frame-rate target.

**Low may drop:**
- the AO pass;
- MSAA samples (falling back to the cheaper AA);
- particle *count*, never particle presence;
- distant detail and far decoration.

**The loop:**
- **The matrix:**
  - the owner's laptop (Intel integrated, Low, the reference);
  - a mid discrete GPU (High);
  - a 4-core low-end machine (Low);
  - Chrome, Edge and Firefox;
  - a mid-range phone (CX-071).
- The boot probe picks the preset once (the owner's rule).
- **Gate:** each row holds its target, or is refused with the plain message (CX-070). Use documented emulation until
  the hardware exists.

## P12. The finishing loop, and the eye (last, and forever)
Every week:
1. Play the polished minute (the top of this page), the 24 fixed moments, and the first ten minutes of both doors, with
   vision, frame by frame.
2. List the 20 smallest things that look or feel off.
3. Fix all 20. Shipped games get their polish from hundreds of tiny fixes, not from features.
4. Log them in `.devshots/codex/POLISH-LOG.md`, with before and after crops.

**The eye, what to look for:**
1. Things that touch look like they touch: nothing floats above the deck, sinks into it, or passes through another body.
2. Every glow has a source you can point to: a lamp, an engine, a trim, a blast.
3. Everything that moves has weight. It speeds up and slows down; nothing starts or stops dead except at a hit.
4. Every sound has a cause on screen, and every big thing on screen has a sound.
5. The thing that matters is never the same brightness as what's behind it: hostiles, the Line's target and pickups all
   read against the deck.
6. One focal point per moment. If three things flash at once, the player's own action wins and the rest are quieter.
7. Edges line up. HUD plates share a grid, nothing is 1-2 px off its neighbour, and spacing repeats.
8. Text never sits over the centre of the action, and is never clipped or jittering.
9. Each colour means one thing (OWNER-IMAGES, GOLDEN-FRAMES): a colour that means "hostile" is never decoration.
10. Nothing visibly repeats. Tiled textures don't show their grid, debris doesn't come in identical clumps, and
    identical sounds don't machine-gun.
11. Stillness is allowed: calm moments are calm (R11).
12. The first frame and the last frame of anything (a spawn, a screen, an effect; a death, a close, a fade) both look
    intended.

## Order and gates (add each gate to CX-006 as it turns green)
P1 → P7 → P2 → P3 → P4 → P5 → P6 → P8 → P9 → P10 → P11 → P12 (continuous).

**The bar:** a stranger who plays it next to a polished Steam game of the same genre cannot point to a technical seam:
no judder, hitch, freeze, pop, clip, shimmer, click, dead frame or black screen.
