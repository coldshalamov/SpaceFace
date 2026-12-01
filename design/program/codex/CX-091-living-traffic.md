# CX-091: Living traffic. Helios and the lanes are busy with ships doing visible work, calm until you touch them

Chunk: E · Wave 4 · Owners: the traffic and NPC activity systems (memories `npc-activity-pack`, `npc-work-signatures`,
`microevent-library`), and the "Traffic · 37 m" minimap entries

## Rules
Law 4, "calm until you touch it": the world's own actors fly competently, and loose matter rests. The owner's old
complaint: NPCs that "didn't really know how to control the flight physics so they're constantly crashing into each
other".

## The lead's call: traffic with jobs
At Helios and on the first-hour lanes, every NPC ship is doing a visible job:
- tugs towing freight on Lines;
- haulers in lanes with running lights;
- a fuel tender docking;
- a Concord patrol in formation;
- welding drones on a hull, with sparks;
- a lander descending to the berth.

Each is a "work signature" you can read at a glance.

## Build
1. **Traffic AI:** lane-following with separation (no NPC-NPC collisions), docking choreography and work loops,
   deterministic and cheap. Cap it by the CX-001 budget (e.g. 20 active NPCs near Helios at Low).
2. **Interaction:** touching traffic (a bump, a latch, a shot) wakes it: tugs complain on radio, the Concord responds,
   freight drifts free (towable, CX-049).
3. **Density:** near Helios, at least 6 visible work signatures on screen at once in the approach.

## Targets
| Target | Measure |
|---|---|
| 0 NPC-NPC collisions in 30 min of Helios traffic | the bot plus the sim log |
| ≥ 6 distinct work signatures visible in the approach filmstrip | the frames |
| Traffic costs ≤ 1 ms sim and ≤ 1.5 ms render at Low | the probe |

## Don'ts
- No chain reactions from traffic the player did not start.
