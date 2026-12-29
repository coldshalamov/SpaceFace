# 10 — Playable flight

This is the player-facing standard for Swarm and Adventure. The
[engine map](../program/engine/TARGET.md) describes the implementation,
[the invariants](../program/engine/INVARIANTS.md) identify the owners and
[the performance plan](../../plans/first-hour/PERFORMANCE-PLAN.md) holds budgets
and dated readings. Check [active assignments](../../build_map.md#work-in-progress) before taking a new [product job](../../plans/first-hour/fh2-jobs.json).

## The goal

A player can read a fight, decide, act and see the result in roughly half a second,
including their own response. In a busy room the ship steers and brakes on demand.
The Rope takes the body under the cursor. The pilot can reel it closer, swing around
a moving anchor and let go on the tangent. A charging ship hit by that body tumbles
on contact. The pilot sees the hit, hears it and gets credit once.

That sequence must survive another wave, Play Again after death, an Adventure save
and a sector crossing. Preserve the authored fights, body counts, physics, art,
controls and existing worlds on Electron and supported browsers.

| What the player needs | Acceptance on the reference route |
|---|---|
| Immediate control | At most **50 ms p95 and 75 ms p99** from physical input to the correct displayed result. A lost, replayed or misdirected action fails the route. |
| Continuous motion | At least **0.99× of requested world pace** over the worst rolling ten seconds of active play. Zero game-caused holds of **50 ms or more** on the player, Rope target or nearby moving threats. Count interruptions behind a recovery overlay. |
| Steady pictures | **60 fps at authored quality** through the busy fight, with zero game-caused frame gaps of **50 ms or more**. Record actual panel cadence and missed refreshes. |
| The whole fight | A visible body has its authored silhouette, fittings and required cues on the first eligible picture. Respect cloak and occlusion. Include close arrivals, births, refits and recovery. An invisible enemy that can hit the player fails. |
| Room for bursts | The complete authoritative step, including queries, contact consequences and publication, has an **8 ms p99** goal at reference load. A normal 60 Hz step has 16.67 ms of wall time. Track main-thread and GPU headroom separately. |
| Reliable entry | Cold launch and old saves reach real control with the required play space ready. On failure the player can recover without losing the previous save. |

### Reference workload

Use the retail build on the owner's Core Ultra 7 155U with Intel Graphics 0x7D45,
on AC power and foregrounded on the 1920×1080 nominal 60 Hz panel. Use Balanced,
VSync and a 60 fps ceiling. Check the 1280×720 world raster separately from the
display-size drawing buffer. Record both sizes and the backend. Native 1080 and
High are separate quality comparisons.

Use the Foundry ladder seed **73311** with the same hull, fit and input tape in
rounds 6 and 12. Keep a second seed and populated Helios Adventure (seed **4242**)
for checking that a change carries beyond one fight. Match the starting world,
legal births, contacts, shots, camera and settings. A prepared encounter isolates a
cost. The ordinary title doors, round transitions and Again establish playability.

## From a press to a visible result

| Action | End the latency measurement when… | Also check |
|---|---|---|
| Turn or brake | The ship visibly changes heading or motion. | A turning thrust arc stays aligned with the hull in Pilot. |
| Fire | The correct shot or beam appears. | The muzzle belongs to the pictured ship and the aim survives a moving camera. |
| Latch | The Rope connects to the intended body. | The contact point moves with the anchor. A recycled id cannot inherit the line. |
| Reel | The line first changes length. | Test both directions. Start timing a hold gesture at its authored threshold. |
| Release | The cable lets go and the body continues in free motion. | Verify the later third-body hit, damage, attribution and reward separately. |

### 1. Input and the authoritative step

F is the default Rope key. Press once to latch, again to release. Holding F adds
no action. Reeling uses its own bindings or the context wheel. Keep remaps,
controller and touch gestures reachable. The [Rope guide](../../docs/systems/massline.md)
covers the attachment and gesture rules. Right mouse controls telekinesis when owned.

A tap between two ticks still counts. Keep discrete presses and releases in order.
If the pilot presses on the indicated body, recheck that life, its range and the
obstruction at admission. If the cursor moved after the last picture, pick from the
new point. On a focus change, canceled screen or superseded run, clear old holds
without replaying them. Input through skipped display callbacks (target, TIME-27)
and binding aim to the displayed frame (target, TIME-28) protect those gestures.

The worker earns fixed 1/60-second steps independently of drawing. At most four
steps run in a turn. Three or more hostiles within 900 world units request **0.88×**
with a 440 ms ease in and out. Other explicit time effects can override it. Menus
and device timing stay on real time. Compare delivered game time to the requested
time over the same interval. Record time lost to stalls even during slow motion.

### 2. Active bodies, queries and consequences

Maintain the same pilot, anchor and projectile lifetimes from selection through
contact. An active body needs its collider, attachment and drawable when it can
first interact. Include approach speed, projectile crossing, tether reach and jump
arrivals in the activation distance. End collision participation at retirement.
A death effect may continue drawing after its source has gone.

A taut line pulls. A slack one cannot push. Forward thrust and turn around a
moving anchor must respect relative motion. On release the body keeps momentum.
Resolve the physical contact, damage, destruction, XP and durable rewards in the
deciding step and in deterministic order. Preserve the signed angular response
of a hit so a tumbling hull can still be caught, hit again or redirected.

Under a burst, preserve the useful mass and momentum in physical pieces and keep
fine spray cosmetic. Prioritize tethered bodies, cargo and mission targets.
Resting wrecks wake on force. A dense pile-up pays for its real contacts.
Adding distant dormant sectors to the same local fight should leave active work
unchanged. The activity journal and deadlines address that separation (target, SIM-9).

### 3. Publication, frame ownership and recovery

The simulation owns outcomes. The page may skip a superseded pose. An input
acknowledgement, inventory transaction or save result must survive that skip.
A keepalive, a completed solve and a displayed picture answer different questions.

- Bind the camera, hull, Rope sockets, incoming shots, shadows and targeting marks
  to one represented instant (target, TIME-9). Cut interpolation on teleport,
  occupant replacement or world change. Never draw through a missing interval
  by inventing a hit or an attachment.
- Keep the last complete sample during a torn read. A partial roster cannot retire
  a life by absence. Whole-group resynchronization covers overflow (target, LIFE-28).
  An ordered outcome must remain attributable even when a short-lived projectile
  appears and expires between two pictures.
- On a failed presentation, preserve the committed outcome. Retrying a picture
  cannot fire again or grant a second reward. On context loss, release controls,
  invalidate GPU resources for that context and rebuild a coherent picture before
  rearming. Include the interruption in the player's wait.

### 4. Content, asset readiness and GPU ownership

Prepare the actual hull, fitted children, damage variants, ammunition, boss escorts,
drops and tell effects that can appear before the next transition. In Adventure
include reachable traffic, work sites and the destination approach. A bare example
hull cannot cover a different fit. A shader shared by two hulls can finish linking
while one hull's buffers still need uploading.

The planned reveal joins the required assets and checks a hidden frame of the same
seat, device and admission generation for zero new links and first uploads
(target, LOAD-16). Test a close birth, a high-speed reversal and the first picture
after travel. A missing required asset needs a recoverable failure. A stale load
completion cannot mount an old mesh on a new ship.

### 5. Presentation and frame budget

Cull against the pose that will draw. Preserve joint motion, damage marks, shadows,
transparent order and the silhouette at normal zoom. Share compatible work across
passes without dropping a tell. Protect reticle position, Rope tension, incoming
fuses and exposed cores before decoration. Check the impact sound against the
contact on screen.

Separate CPU preparation, submission, GPU passes and HUD work. Count material
switches and uploaded bytes alongside draw calls. Frozen scenes isolate rendering
work. The moving route exposes late arrivals, storage delays, lost actions and
frame gaps. Never claim a faster fight after reducing its population or quality.

### 6. Run boundaries and persistence

Start a run with the chosen seed, hull and loadout (target, LIFE-43). Preserve the
defeat sequence and accept Again even while its worker starts (target, LIFE-W8).
Keep earned picks through the Swarm round break. The last fight must leave no held
input, sounds or stale draw bindings in the next one.

A save must preserve cargo, attachments, procedural state and ownership at one
boundary (target, LIFE-29). Validate and migrate old slots before changing the
live world. A failed F9 must return to the same fight (target, LIFE-45). A sector
jump remains in the current worker (target, LIFE-49). A canceled transition
leaves one playable owner. Preserve the previous good save if writing fails.

## Verify a playable result

1. Follow the ordinary Swarm opening, a round break, a dense wave, a late burst
   and Again. In Adventure, check a moving tow, a released-body impact, old-save
   Continue and sector return. Exercise pause, focus changes and graphics recovery
   on the affected route.
2. Follow a press through consumption, physical solve, publication and the actual
   displayed response. Aim for usable commit age within **33 ms p95 and 50 ms p99**.
   A fresh commit with a stale ship points to publication or binding. Fresh poses
   on late frames point to presentation, GPU or display work.
3. Distinguish physical input recorded with the screen on a common timeline from
   injected events timed to submission. Watch the player, Rope target and nearby
   threats together. Report the worst visible interruption, lost actions and any
   route left unverified alongside the frame and pace readings.

## Built the way a studio would build it (director, 20 December 2026)

The owner, 20 December: the repo holds tangled, oversized implementations that confuse the agents
working in it, and the game should be built the way a professional studio would build it. Measured
that day:

| What | Number |
|---|---|
| Source files | about 4,000, holding 1.7 million lines |
| Files over 3,000 lines | 63 |
| The largest | `renderer.js` 28,900 · `partsLibrary.js` 21,400 · `vfx.js` 17,700 · `residencyManager.js` 13,200 · `audioSystem.js` 10,600 · `chartScreen.js` 10,000 · `world.js` 9,700 |
| Test files | about 7,500; some 180 only pin the wording of documents |
| Scripts | about 1,700; 512 checks, 177 probes, 62 captures; 767 npm scripts |
| Markdown files | about 2,500; 1,200 under the first-hour plans |

Most of the giant files are one object or one factory function holding dozens of handlers. That shape
is why work queues: two builders may never write one file, so every job that touches `vfx.js` waits
behind every other. It is also why agents get lost: nobody can hold a 17,000-line object in mind.

### The rules

1. **One owner per idea.** Where two implementations of one idea exist, keep the better, move its
   callers and delete the other in the same change. Named cases: four collision laws
   (STRUCT-ONE-COLLISION-LAW), three spellings of a job's pay (STRUCT-ONE-PAY-FIELD), five tables for a
   sector (STRUCT-ONE-SECTOR-CARD), two ways ore is made (STRUCT-ONE-ORE-PATH), four names for the Rope
   (STRUCT-ONE-NAME), nine systems that can speak (STRUCT-ONE-VOICE).
2. **Everything belongs to a door.** A system or interface module declares Adventure, Swarm or both,
   and is never loaded for the wrong one and hidden. (STRUCT-DOOR-UI, SIM-DOOR-SYSTEMS)
3. **No door, no code.** A mode with no way in on the ordinary route is deleted, with its tests,
   scripts and documents: the Circuits board, the kinetic league, the orbital gallery, the Swarm
   Hangar, Fortify, the older Boss Circuit. (STRUCT-CUT-DOORLESS-MODES, STRUCT-SWARM-LEFTOVERS)
4. **A file is something a person can read.** A host keeps init, the per-frame or per-tick order,
   dispose and its public surface, top to bottom. Families of handlers live in modules beside it.
5. **A test can fail for a reason a player would care about.** Tests that pin a document's wording or
   exercise code no page reaches are deleted. (STRUCT-TEST-DIET)
6. **A script has a live caller,** or it is deleted. (STRUCT-SCRIPT-DIET)
7. **A document describes the game or is deleted.** Old orders to wait, hold or queue leave the repo;
   history keeps them. (STRUCT-DOCS-DIET)

### The file splits

Each split is a move with zero behaviour change, one family per commit, by the recipe in
[the build recipes](../../docs/BUILD_RECIPES.md#splitting-a-giant-file). The seams were measured, so a
builder does not have to find them.

| File | Lines | Cut along | Job |
|---|---|---|---|
| `src/render/vfx.js` | 17,700 | 67 event handlers by domain, 59 update passes by effect family, 31 builders | STRUCT-SPLIT-VFX |
| `src/audio/audioSystem.js` | 10,600 | 69 event handlers by domain | STRUCT-SPLIT-AUDIO |
| `src/save/saveSystem.js` | 6,400 | each serialize and restore pair into one module per saved area, walked from one ordered table | STRUCT-SPLIT-SAVE |
| `src/systems/world.js` | 9,700 | 30 spawners by kind; sector change and the jump; 32 event handlers; 15 tick passes | STRUCT-SPLIT-WORLD |
| `src/systems/lawSecurity.js` | 9,400 | witnesses and reports; scans and customs; pursuit and response | STRUCT-SPLIT-LAW |
| `src/systems/missions.js` | 6,700 | accept, settle and receipt; destination finding; restore | STRUCT-SPLIT-MISSIONS |
| `src/systems/economy.js` | 6,400 | freight comparers; market save and load; quotes and settlement | STRUCT-SPLIT-ECONOMY |
| `src/ui/chart/chartScreen.js` | 10,000 | 4,200 lines of model builders as pure functions; input handling; tracked work | STRUCT-SPLIT-CHART |
| `src/render/residencyManager.js` | 13,200 | its three factories | STRUCT-SPLIT-RESIDENCY |
| `src/systems/npcJobsRuntime.js` | 7,800 | one module per job kind (haul, mine, patrol, salvage, tug); place tables into data | STRUCT-SPLIT-NPCJOBS |
| `src/ui/asteroid/asteroidRenderer3d.js` | 9,400 | its 44 bannered sections | STRUCT-SPLIT-ROCKVIEW |
| `src/ui/station/screens/shipworks.js` | 6,600 | the exploded view and slot layout; row and card builders; stage dressing | STRUCT-SPLIT-SHIPWORKS |
| `renderer.js`, `partsLibrary.js`, `hud.js`, `crucible.js` | 28,900 · 21,400 · 8,000 · 6,000 | already planned | STRUCT-21, STRUCT-22, STRUCT-25, STRUCT-26 |

The three that unblock the most parallel work go first: the effects file, the audio file and the save
file. The architecture check already refuses growth in any file over 3,500 lines; each split lowers
that file's recorded count in the same commit.

### Why this is also the speed plan

A split is not a speed-up by itself. It is what makes the speed work in the sections above possible
to do in parallel and to review: a readiness owner, an instance table and a crowd core cannot be
built by several builders inside one 28,900-line file.
