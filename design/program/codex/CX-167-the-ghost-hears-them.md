# CX-167: The Ghost hears them. Running cold near enemies picks up their comms, which reveal ambushes, convoys and stashes

Chunk: B/D · Wave 6 (after CX-039, CX-061) · Owners: the stealth perception (CX-039), the radio and bark system (CX-061),
and the encounter scheduler

## The creative call (the protocol)
1. **Contextualize.** Stealth needs a reward that is not just damage. Information is the classic one, and in this game
   information should lead to a physical opportunity.
2. **Diverge.**
   - (A) intercepted comms;
   - (B) scanning cargo;
   - (C) tailing a ship to its base;
   - (D) planting trackers;
   - (E) hacking.
3. **Cross-pollinate.** A+C: an intercepted line names a place and a time, and the chart marks it. Get there first,
   and the situation is yours.
4. **Amplify.** **You can answer them.** After an intercept, the comms radial (CX-044) offers `Spoof`: send a fake
   order in their faction's voice. The pack you overheard turns toward the decoy point, and that point can be a rock
   stream (CX-161), a crusher, or your yard's turrets (CX-098).
5. **Anchor.** Metal Gear's radio frequencies and Hitman's overheard conversations, played physically.

## Rules
- **Intercepting:** while cold (CX-039) within 600 WU of an enemy group for 4 s, you hear one line in their faction
  voice. The line names a target and a time, and the chart gets a marker (CX-133).
- **Intercept lines** (exact, by type; add them to COPY.md):
  - convoy: `Convoy leaves {place} at {time}. Light escort.`
  - ambush: `We hit the lane at {place}. Wait for the hauler.`
  - stash: `Drop's at {place}. Nobody's watching it.`
- **Spoof:** available for 60 s after an intercept. The faction's pack re-routes to a point you pick on the chart, up to
  2,000 WU away. Cooldown: 10 in-game min.
- **Calm:** intercepts never trigger combat. They only reveal and reroute.

## Targets
Tests:
- an intercept after 4 s cold within range;
- the chart marker;
- a spoof reroute to the picked point;
- the cooldown.

The Ghost persona (CX-007) uses a spoof to lead a pack into a room machine in ≥ 1 of 5 runs.
