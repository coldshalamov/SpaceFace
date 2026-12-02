# CX-136: Arena layouts, decided. Floor, gates, machines, cover and rock spawns for the five arenas (implements CX-026)

**Director's note · 2026-12-02:** the Foundry rows of this plan are superseded by CX-181 and CX-182. For every other arena, do step 1 as an inventory first: read the arena’s set and plan files, write what exists into the receipt, and build only the difference.

Chunk: C/H · Wave 4 · Owners: `src/render/arenaSets/**` (keep the Foundry's existing layout where it matches; FOUNDRY-PROPS-1
cleared its start pocket and the boss lane on 2026-12-01) and the arena data

**Coordinates** are WU from the arena centre: +x east, +y north. The floor is 2,400 × 1,600 unless stated. The
player's start pocket is at (0, -260) in every arena, kept clear by the widest hull's radius plus 40 WU (FOUNDRY-PROPS-1's
rule).

| Arena | Gates (enemy entry) | Machines (CX-012) | Cover | Rock spawns | Twist hooks |
|---|---|---|---|---|---|
| **Foundry** | E (1100, 0), W (-1100, 0), N mouth (0, 760) for bosses | crusher pair at (-700, 300) and (-700, -300); furnace mouth at (0, 700); pour channel across y = 420 | gantry legs and container racks (FOUNDRY-PROPS-1) | clusters of 4-6 at (±400, 0), (±250, -500) | the crushers for `crusher-wake`; the channel for `low-gravity-floor` (R26) |
| **Breaker Yard** | E, W, the S dock (0, -760) | saw line along x = 600; shredder conveyor along y = -300; airlock at (-900, 500) | hull sections being cut | scrap piles of 6 at (-300, 200) and (300, 200) | the conveyor for `convoy`; the floor split for `mind-the-gap` at y = 0 |
| **Ice Quarry** | N, S, E | ice-cutter laser sweeping x from -800 to 800 at y = 500; thermal lance at (600, -400); collapse zone (-600, -300) | ice pillars (8, the trial pillars) | ice boulders at (0, 200), (±500, -100) | dark for `lights-out`; the rock stream for `rock-rain` |
| **Signal Spire** | a ring of 4 gates on the service ring (r = 900) | pylon arcs at 4 pylons (r = 600); the dish focus at the centre (0, 0), on a 6 s cycle | antenna struts | debris at mid-ring | lightning for `magnet-storm`; the drifting well for `well-tide` |
| **Drydock 9** | E, W, the N bay doors | gantry clamps (3 along y = 400); the welding rig (moves along x); ballast drop at (0, -500) | the half-built carrier's ribs | crates of 4 at (±600, 0) | the alarm for `only-room-pays`; the bomb for `hot-potato` |

## Rules
- The playable floor is enclosed by walls or the arena's structure. No open edge into space in bounded places, which
  have gravity (R26).
- Every machine performs its ambient cycle on junk (CX-012). Every gate is lit at its mouth (a source you can point
  at, CX-050).
- Rotation: rounds 1-5 Foundry, 6-10 Breaker Yard, 11-15 Ice Quarry, 16-20 Signal Spire, 21-25 Drydock 9, 26-30 Foundry
  (the Forge). The Daily seed shuffles 6-25 (CX-025).

## Targets
CX-026's targets, plus a layout test per arena (gates, machines and the start pocket at the listed coordinates,
±50 WU).
