# CX-023: The Crate and the Forge. Spending scrap on the floor mid-round is fast, juicy and readable

Chunk: C · Wave 4 · Owners: Swarm's shop on the floor (grep `crate`, `forge`, `refit`, `crucible-refit`), scrap
(`src/systems/survival*`), and the UI (`src/ui/orrery/crucible*`)

## Creative call (made)
- **Contextualize:** Swarm's money is scrap, earned by kills and spent on the floor mid-round (01 §2). Shopping must
  never stop the fight for long, and must feel like part of the room.
- **Approaches considered:**
  - (A) a pause-menu shop;
  - (B) a physical crate you fly into, like a pickup;
  - (C) a vending machine in the arena;
  - (D) a drone that drops your purchase;
  - (E) the Forge, a furnace you feed scrap to and that forges a gun.
- **Chosen:** B+E.
  - **The Crate:** a physical crate drops between rounds (and once mid-round from round 6). Fly into it and it opens
    a 3-card offer. The world slows to 25% around you while the offer is up; the sim keeps running at that scale. At
    most 6 s, then it auto-picks the first card.
  - **The Forge** sits at the arena's edge. Feed it scrap by *throwing scrap-heavy wrecks into its mouth* (the room
    again, law 3), and when full it forges the gun on its plate. Your Line carries the gun to you.
- **Amplified:** the Forge's mouth is also a kill machine (CX-012). Throwing a live enemy in feeds it double.
- **Anchor:** Black Ops Zombies' Pack-a-Punch machine: a place in the map you go to, with a ritual and a reveal.

## Build
1. **The Crate:** physical, with an open animation, the 3-card offer UI (keep today's card UI, polished per
   SCREENS-POLISH-1), the 25% world-time scale applying to enemies only (the player's own inputs are still read) and
   the auto-pick at 6 s. **Check with the lead's ruling R14** (no slow-motion as feel). This is a *menu-time scale*,
   not a feel effect. If unsure, use 0% (a full pause) for the 6 s and say so in `## Open questions`.
2. **The Forge:** a fill meter on its body (lit segments on the furnace face, no HUD bar), forging at 100%, and the
   forged gun on a plate the Line can latch.
3. **Prices and pacing:** a scrap economy where a competent player sees a Crate every round and forges a gun every
   3-4 rounds (ECONOMY-TABLE-1's numbers if landed).

## Targets
| Target | Measure |
|---|---|
| The time from touching the Crate to back in the fight is ≤ 6 s, median ≤ 3 s for the bot | the bot |
| The ordinary bot forges ≥ 2 guns by round 10 | the bot |
| Filmstrip: a wreck thrown into the Forge, the fill, the forge, the gun carried by the Line | the frames |

## Don'ts
- No spreadsheet shop screen (a refusal). No rarity colours as the main information.
