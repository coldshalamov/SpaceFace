# PRIORITIES: the one order of work (lead, 2026-12-04)

The owner's bar: the first hour, the Swarm route through the Iron Maw and the Adventure opening, finished, smooth
and professional. This file is the order. The 12-02 version (Track A/B, "the line", three-capture proofs) is in git
history; its proof rules are void under AGENTS.md "Iterate fast; never spin".

How every row is judged: engine rows by a headless number before and after; look rows by opening the before and
after frame; feel rows by the lead's design call stated in the row, a deterministic test of the rule, and one play.
No row is judged by a bot's kill share or a hit rate.

## Engine (local build workflows, one writer per area)

| Row | What a player gets | Owner | Status |
|---|---|---|---|
| E1 lean frame | the gameplay frame rebuilt: sim→render table with no ACK, every dynamic body on the instance layer, static room merged with stored light, the 4-light pool, change-only HUD, pooled effects; behind `SF_RENDER_PATH`, old path deleted per track | workflow lean-gameplay-frame (`src/render/**`, `src/ui/hud.js`, `simLaneMain.js`, `presentationRunner.js`) | building |
| E2 lean sim step | AI thinks on a staggered schedule over one perception grid; story-system scans become queries | workflow lean-sim-step (`aiPorts.js` and the AI / perception / scan files) | building |
| E3 lean physics | Rapier fed and read in bulk, collider diet, the core owns transforms, owned sleep for resting bodies (with save migration) | workflow lean-physics (`physics*.js`, `sg02DynamicBodyOwner.js`, `projectileFlight.js`, crowd core) | building |
| E0 bullets out of Rapier | bullets fly in the crowd core | c807c30c8c8 | ✅ |

## The first hour's feel (local workflow first-hour-feel; each gameplay change behind a key in `src/core/feelKeys.js` until it lands)

| Row | The design call | Status |
|---|---|---|
| G1 R13-1 bowling kills | a hull whipped on the Line into a hull hits it the way a thrown rock does (one crumple law, not a multiplier); the club survives to hit the next | open |
| G1 R13-2 ammo you can see | six round-1 rocks flank the start-to-door lane, 85–100 WU from the start or the calm pack | open |
| G1 R13-3 Easy means Easy | Swarm Exhibition uses the Line's Easy help; an Easy press waits up to 1.2 s for the next release window; a second press throws now | open |
| G1 R13-6 the press is a trap | the start press trips on a hostile or a player-thrown body entering its bed at ≥ 30 WU/s: 0.35 s tell, 0.6 s surge, never trips on the pilot | open |
| G1 LOOK-6 the press is heard | hiss on the warning, clang and thump on the drop (audio events only) | open |
| G2 Maw credit | the Maw pays full for what the player fed it, 0.35 for what was shot in, 0.12 for drift | open |
| G2 Maw aim | a release within 14° (Easy 20°) of the open jaw, from any input, bends into it | open |
| G2 boss rout | when a Swarm boss dies, owed arrivals cancel and the pack flees; the round clears in seconds | open |
| G2 Run Over boss line | dying to a boss shows how much it had left and Kiln says "One more bite" when it was close | open |
| G3 Adventure text and warm | the Wasp hull is warm before the first haul; the guide never tells a new pilot to shoot the lawful cutter; the first-haul hint is one short line and its receipt tells the truth; the first Helios job has a one-line title and its limit has a unit | open |

## Screens and light (local)

| Row | What a player gets | Status |
|---|---|---|
| S1 launch picture | a launch shows the lit Foundry / harbour picture (08_INTERFACE §2, reversing e02ee47's film); a stalled percent turns into a moving bar; The Line is the first, largest control row | ✅ #1285 |
| S2 brief card vs threat marker | the round brief card no longer hides the left-edge attacker chevron | VM lane 1, L1-14 |
| S3 Again lifts its veil at once | a resident Again reveals as soon as its picture is up, not after a fixed 0.6–0.7 s | open |
| S4 the Foundry light bake always lands | the hall's light is shipped prebaked; no cold launch plays in an unlit room | VM lane 2, L2-11 |

## Cloud machines

Two cloud lanes ([`../VM_LANES.md`](../VM_LANES.md)): lane 1 loading, restart and the route's flow; lane 2 how it
looks on a GPU. Their 12-04 row list (`design/program/fleet/VM-QUEUE.md`, rows L1-n / L2-n) was retired on 12-07
and is in git history.

## Foundation rebuild (next, after E1–E3: [REBUILD.md](REBUILD.md))

The game runs on seven structures no studio would ship. They are the cause of the freezes, the pop-in, the
random blow-ups and the badly filled levels. [REBUILD.md](REBUILD.md) replaces them with the standard structure:
- one render table and one clock;
- one entity store with unique ids and a static level layer;
- one contact stage and one damage entry;
- one brain per hull;
- cooked looks compiled at load on stock three.js;
- level assets with round playlists;
- full-snapshot saves;
- one green gate.

Its last waves are what lets new levels be made as data files.

| Wave | What it ends | Jobs (SIM / RENDER / ASSETS / CONTENT / VM) |
|---|---|---|
| W0 | scratch files, feel keys, CRLF churn | 3 (1/0/0/2/0) |
| W1 | the freeze and the blip; duplicate engines | 12 (7/1/2/2/0) |
| W2 | many lanes, holds and clocks; recycled ids; five body stores | 15 (9/2/1/3/0) |
| W3 | per-step allocation; walls as mortal entities | 15 (5/3/1/6/0) |
| W4 | the Adventure spikes (world scans, unsliced passes) | 19 (10/2/4/3/0) |
| W5 | the second brain; the frame renderer's load path | 18 (7/5/1/3/2) |
| W6 | blow-ups I (exact loads, spawn grace, one damage entry) | 20 (13/4/0/2/1) |
| W7 | blow-ups II (deferred deaths, one blast queue); Swarm rounds finished | 18 (6/4/0/7/1) |
| W8 | hand-placed spawns; AI specialists; physics at the game's scale | 18 (10/3/0/5/0) |
| W9 | Swarm and Adventure cut over; the population director | 17 (5/3/0/8/1) |
| W10 | Adventure cutover; scenes, triggers, episodes | 11 (1/0/0/9/1) |
| W11 | the legacy renderer and the forked engine deleted; the level kit finished | 20 (8/2/2/8/0) |
| W12 | render thread, live level editing, asset packs by id | 5 (0/0/3/0/2) |

Lead calls that bind it (2026-12-05):
- **W1 continues E1–E3; it adds no second writer.** HAND-1/2/3 are E1's transport finish, AI-0 and AI-1 are
  E2's, and PHYS-1 is E3's. The workflow that owns each area builds these as its next rows. A rebuild lane
  starts in an area only when that area's E row is ✅.
- **DRAW-1 extends the lean path. It does not add a renderer.** The frame renderer is the
  `SF_RENDER_PATH=lean` path moved onto npm three r186, under the same switch value. There is never a third
  render path. Deletions of anything the old path reads land only in DRAW-SWARM-CUT, DRAW-15a, DRAW-16 and
  DRAW-17.
- **HAND-5 (worker plus SharedArrayBuffer required) lands together with the page gate refusing a
  non-isolated browser in plain text.** Since 12-05 iPhones are isolated (COEP `require-corp`), so the gate
  turns away only genuinely old browsers. No browser meets a broken boot.
- **W0 HEALTH-3 (LF everywhere) runs at a lane handover with nothing else in flight**, never during E1–E3.
- **ASSETS starts after the asset pass in flight lands.**
- **Every job ends in a landed commit or a revert with two lines on why** (AGENTS.md, the 90-minute rule).
  Engine jobs check headless. GPU jobs (`needsGpuBoot`) go to the two cloud lanes ([`../VM_LANES.md`](../VM_LANES.md)).

## Later (good plans, not this week)

The rest of the thirty rounds and the bosses (CX-114, CX-113's later sheets, CX-020, CX-123); the other arenas (CX-012,
CX-136, CX-159, CX-026); powers and builds (CX-154, CX-052, CX-022, CX-045, CX-116); CX-016 towable hazards; teaching
and replay (CX-057, CX-175, CX-025); phones and controllers (CX-070, CX-071, CX-140, CX-072); the long game (CX-031 on).
A plan written before 2026-12-02 may describe as "to build" something that already ships: read the owner files and
build only the difference.
