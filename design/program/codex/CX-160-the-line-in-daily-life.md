# CX-160: The Line in daily life. Hitch a ride, rescue the pods, anchor to the world: the hero verb beyond combat

Chunk: B/D · Wave 5 (after CX-010, CX-029, CX-097) · Owners: the Line systems, the travel lanes, the kill/eject events,
and the station economy

## The creative call (the protocol)
1. **Contextualize.** The Line is the game's identity (01 §1). In Adventure it mostly fights and tows jobs. Players
   should reach for it in ordinary flight, the way Spider-Man swings to get groceries.
2. **Diverge.**
   - (A) hitch a ride on a passing hauler;
   - (B) escape pods to rescue or ransom;
   - (C) anchor to a station to slingshot out of the dock;
   - (D) fishing for drifting salvage;
   - (E) a rope bridge between rocks for the rover.
3. **Cross-pollinate.**
   - A+C: the lanes become places you swing through, from hauler to hauler to the station's struts.
   - B+D: the debris after every fight holds things worth catching.
4. **Amplify.** **Every fight leaves people behind.** Destroyed crewed ships eject one escape pod, a small body. Tow it
   to any station for a rescue bonus and standing with its faction, or to a Red Wake port for a ransom (more credits,
   less Concord standing). The choice is physical, with no dialogue: where you tow it decides.
5. **Anchor.** Sea of Thieves (towing and floating loot), Red Dead's bounty choice (alive or dead, by where you deliver),
   and Spider-Man's traversal-as-play.

## Build
1. **Hitch:**
   - latch a hauler in a lane (CX-097) and the Line holds a towing constraint;
   - you ride at its speed with your engines off, and fuel use stops;
   - the hauler's crew reacts per its faction voice (COPY.md §CX-063: the Guild tolerates, Red Wake shoots);
   - release with a Sling (CX-107) for a speed burst.
2. **Escape pods:**
   - a crewed ship's death ejects 1 pod (a 0.3 t body, a small light);
   - pods drift for 5 in-game minutes, then are picked up by traffic;
   - delivery is by tow into a dock's mouth:
     - a lawful station: bonus 200-800 cr by hull class, and +3 standing with the pod's faction;
     - a Red Wake port: 2× credits, and -5 Concord standing;
   - kill-feed lines: `{pilot} · rescued` and `{pilot} · sold` (add these two to COPY.md).
3. **Dock slingshot:** latch a station strut while undocking. A Sling around it launches you along the departure lane
   at +20%.
4. **Salvage fishing:** drifting cargo from fights (CX-049) can be caught with the Magnet head (CX-029) from 1.5× range.

## Targets
| Target | Measure |
|---|---|
| A hitch-ride covers a lane leg with ≥ 90% less fuel | a sim test |
| A pod delivered to each station type gives the table's outcome | tests |
| The route bot uses a hitch or a pod at least once per hour of free roam (the verbs are discoverable) | the bot |

## Don'ts
- No dialogue for pods. The choice is where you tow them.
- Pods never spawn from uncrewed drones.
