# CX-086: Ships move like machines. Thrusters fire where the physics says, hulls bank, and engines show effort

Chunk: H/B · Wave 4 · Owners: the thruster rendering (memory `kestrel-production-thruster`, `src/render/thruster/**`),
the ship presentation, and the flight model's outputs

## The lead's call
Every visible motion of a ship is explained by a thruster:
- turning fires the RCS quads on the correct corners;
- braking fires the bow thrusters;
- boost lights the main engine with a longer, hotter plume;
- a ship fighting a pull (a well, a tow, Pin) shows all engines at maximum, angled against the force.

The ship's thrusters drive this: "the ship's own struggling engine" was #1138's Pin read, so make it universal.

## Build
1. **Thruster mapping per hull:** the thruster positions and directions from the hull GLB (empties or a data table).
   The presentation reads the flight model's commanded force and torque each frame and lights the thrusters that
   produce them (a least-squares allocation, presentation only).
2. **Banking:** hulls roll into turns by up to 25° (presentation only), which the top-down camera reads as a turn.
3. **The look:** plumes are CX-051 cones with heat-coloured cores, lighting the deck under the ship when low (CX-050).
   The boost trail is about the ship's length (COMBAT-READ-1's rule: your ship stays the clearest thing).
4. **Enemies too:** the same system for every hull, so enemy intent reads (CX-015): a Lancer's bow thrusters fire as it
   lines up.

## Targets
| Target | Measure |
|---|---|
| For 20 scripted manoeuvres, the lit thrusters' net force direction is within 20° of the commanded force | a presentation test |
| `check:sim` unchanged (presentation only) | sha256 |
| Filmstrips: a turn, a brake, a boost, and a ship fighting a well | the frames |

## Don'ts
- No thruster light without force. No trail longer than 1.5× the hull.
