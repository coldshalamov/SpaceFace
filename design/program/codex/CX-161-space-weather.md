# CX-161: Space weather. Four roaming physical events that reroute your day, announced, calm until you fly into them

Chunk: E · Wave 6 · Owners: the region and lane systems, CX-014's field kernel, CX-017's statuses, CX-118's lights, and the
radio

## The creative call (the protocol)
1. **Contextualize.** Adventure's lanes risk feeling static. Weather gives each trip a reason to choose a route, with
   physics the player already understands.
2. **Diverge.**
   - (A) ion storms;
   - (B) rock streams;
   - (C) solar flares;
   - (D) gravity tides;
   - (E) dust fogs.
3. **Cross-pollinate.**
   - A+B: a storm that drags a rock stream across a lane.
   - C+E: a flare lighting the dust into god-rays: beautiful and blinding to sensors.
4. **Amplify.** **Weather is a weapon too.** Lure pirates into a rock stream, fight inside an ion storm where shock
   arcs between every metal hull (CX-017), or ride a gravity tide to cross a region without fuel. Law 3, the room is a
   weapon, at the scale of space.
5. **Anchor.** Elite Dangerous's and Sea of Thieves's storms: visible from afar, avoidable, and better used.

## The four events (one active per region at a time; seeded; each announced by radio 2 in-game hours ahead, CX-145's clock)
| Event | Regions | Physics | Look | Duration | Radio (exact) |
|---|---|---|---|---|---|
| Ion storm | The Storm, The Reach | shock arcs between metal bodies within 150 WU every 2 s (CX-017's shock); shields drain 2%/s | violet lightning as real lights (CX-118); cloud volume | 20 in-game min | Mara: `Ion front moving through. Keep your distance from anything metal.` |
| Rock stream | The Belt, Red Wake Waste | a moving band of 60-120 rocks crossing a lane at 80-160 WU/s | the stream visible at 3,000 WU | 15 min | Mara: `Rock stream crossing the lane. Go around, or use it.` |
| Solar flare | The Reach, Ceres Deep | the minimap and contacts blank for the duration, and the sun's key light is ×2 | god-rays through the dust; the sky brightens | 8 min | Hale: `Flare warning. Sensors will be blind. Fly by eye.` |
| Gravity tide | Ceres Deep, The Quiet | a slow field pushing all bodies along a direction at 40 WU/s² (fieldKernel) | infalling dust streaks (CX-051 trails) | 25 min | the Quiet: `The tide is in. Let it carry you, or fight it.` |

## Rules
- **Calm until touched:** weather never spawns on the player. Fronts move in from the region's edge, visibly.
- The chart shows the event as an area shade with a direction tick (CX-133), never a ring.
- **Credit:** kills by weather count as room kills (CX-012). The kill feed uses `room-` style lines (CX-056); add the
  lines `{target} · lost to the storm` and `{target} · lost to the stream` to COPY.md.

## Targets
Each event as a sim test (its physics within the stated values). Calm-check: no event damages anything outside its
area. A filmstrip per event.
