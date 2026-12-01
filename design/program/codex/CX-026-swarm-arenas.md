# CX-026: Five Swarm arenas, each a lit industrial room with its own machines and a sky you'd recognise

Chunk: C/H · Wave 4 · Owners: `src/render/arenaSets/**` (the Foundry is the reference: `foundrySet.js`), the arena
data, and the Forge kit (`docs/visual-assets/README.md`, skill `forge-graphics`)

## The truth
The Foundry is the show arena. The owner wants it "an enclosed hall, not a deck into space" (memory
`owner-hill-climb-each-place-to-its-experience`), and FOUNDRY-PROPS-1 (2026-12-01) is clearing stray cubes and keeping
normal and AO maps on integrated GPUs. The owner's look: "industrial machinery pushed to arcade energy, lit like a real
place" (01 §6).

## The five rooms (the creative call: each is a place, a palette, a machine set and a twist bias)
| Arena | Place | Palette | Kill machines (CX-012) | Twist bias (CX-020) |
|---|---|---|---|---|
| **Foundry** (exists) | an enclosed smelting hall, crane gantries, pour channels | molten orange key, deep blue shadow | crusher, furnace mouth, pour channel | crusher-wake, totem-drop |
| **Breaker Yard** | a ship-breaking dock where hulls are cut | sodium amber and cutting-torch white | saw line, shredder conveyor, airlock | mind-the-gap, convoy |
| **Ice Quarry** | a mined comet interior, cut faces of blue ice | cold cyan rim and warm work-lights | ice-cutter laser, thermal lance, cavern collapse | rock-rain, lights-out |
| **Signal Spire** | a relay tower's open service ring around a gas giant | storm violet sky, white beacons | pylon arcs, the antenna dish focus | magnet-storm, well-tide |
| **Drydock 9** | a pressurised drydock with a half-built carrier | clinical white floods, red alarms | gantry clamps, the hull-welding rig, a ballast drop | only-room-pays, hot-potato |

## Build (one arena per slice, Foundry polish first)
1. **The Foundry to the bar:**
   - enclosed walls and ceiling with gravity (R26);
   - every prop standing on geometry (no floating);
   - light from the furnace mouths and pour channels landing on the deck;
   - its three machines working on ambient junk.
2. **The other four,** each with:
   - layout geometry (a 2400×1600 WU playable floor, walls, gates for enemy entry);
   - one sky and backdrop;
   - lights with sources;
   - three machines;
   - kit-built props (no new art pipeline);
   - a residency reserve (CX-004).
3. **Rotation:** arenas rotate every 5 rounds (rounds 1-5 Foundry, 6-10 Breaker Yard, …), and the Daily seed (CX-025)
   picks the order.

## Targets
| Target | Measure |
|---|---|
| Each arena holds the CX-001 frame budget at round 20 density | the probe per arena |
| 0 floating props: every prop's bounding box touches geometry or a mount | `test/arena-layout-clearance.test.mjs`, extending FOUNDRY-PROPS-1's |
| A 6-frame filmstrip per arena (wide, mid, a machine kill) reads as a lit place | the frames |

## Don'ts
- No deck floating in open space for an enclosed place. No bloom blobs standing in for light.
