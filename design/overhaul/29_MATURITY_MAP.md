# 29 — Maturity map: which parts of the game are behind the rest, and where the return is highest

Owner, 2026-11-30 ~19:50: "part of your job is identifying which parts of the game are immature and weak compared to
others, and which areas are just more interesting and higher ROI improvements to make." He named the ship roster, ship
handling, customisation and weapons as "set for a long time and not by a particularly smart agent".

**How this was measured (first pass, lead, 2026-11-30 19:55).** Three sources:
- how much work each area got in the last 30 days (`git log --since=2026-10-31`);
- what the lead saw on the real screens (ui-bench shots: `swarm-play`, `crucible-refit-swarm`, `new-game`);
- the owner's own observations.

Activity is not quality. High activity can mean bug-fixing, so the fresh-eyes playthrough (plan 25 J2) must confirm
every row. Rows marked "verify" are guesses until someone plays them.

## Behind the rest (ranked by return for a player's first hour)
| # | Area | Evidence | Plan |
|---|---|---|---|
| 1 | **Ship roster identity and per-hull handling** | `src/data/ships.js`: 3 commits in 30 days, none a tuning pass. The three starters have no clear point; the owner says one is "basically shit" and the Wasp "turns way too fast and is hard to control". 15 hulls carry role words (`fighter`, `tug`, …) with no designed difference in feel. | **NOW** SHIP-TRIAD-1 (devin3): Balanced / Light / Juggernaut, controllability targets, a Swarm power profile. After the show: the other 12 hulls get the same treatment. |
| 2 | **Customisation you can understand** | The Swarm door is an arrow carousel over all 14 hulls with no stats. The Swarm refit never shows what gear does to the ship. A good one-stat model already exists (`src/ui/ship/shipStats.js`, six 1–10 bars) and the New Game ring the owner liked uses it; Swarm never got either. | **NOW** TRAITS-UI-1 (deepseek): the ring and bars at the Swarm door; gear previews its delta on the bars; trait tags on gear. |
| 3 | **Weapon identity and variety** | `gunFamilies.js` + `arsenalIdentity.js`: 6 commits; `modules.js`: 5; `bombs.js`: 1. No fire, no damage over time. The owner asked for a flamethrower / fire AoE and weapon-type variety. HIT-FEEL-1 gave impacts a material/force grammar today; the guns themselves were not revisited. | After the show: WEAPONS-1, a per-family feel pass on the hit-feel grammar (each family a distinct verb: kick, pierce, burn, chain, pull), fire + burning first. |
| 4 | **Status effects (debuffs)** | `src/combat/statuses.js` (300 lines): 1 commit in 30 days. Burning, shock and radiation, and the towable hazards' effects, all need a real status layer: stacking, ticks, a readable on-body look. | After the show, with WEAPONS-1 and the hazard follow-ups (ledger rows 19, 28). |
| 5 | **The other Swarm arenas** | Cinder Sluice, Cryo Drift, Storm Lattice and Asteroid Mill together got 3 commits in 30 days. The Foundry got a 5x enclosed hall, machines and (switched-off) gravity today. The others have not been hill-climbed to what they are (ruling R26: inside-with-gravity or open-space-with-an-edge). | After the show (00_RULINGS owner directions, 11-30). |
| 6 | **Bosses** (verify) | No dedicated boss director/data file by name. The round-5 boss exists (FOUNDRY-HALL-1 seated it), but per-arena boss identity is unplanned. | After the show: per-arena round-5 bosses (plan 25 K). |

## Ahead of the rest (heavily worked; confirm by playing, not by commit count)
- Swarm screens and flow: `crucible.js` (45 commits / 30 days).
- Station screens: shipworks (39).
- Missions and contracts (45).
- Economy (28).
- Tether gameplay (25).
- Flight kernel `flightV3.js` (25).
- AI (60).
- Audio (54).
- Pilot tree (19).
- Built today:
  - the one world clock;
  - render hitches;
  - hit feel, tumble and vanquish;
  - the Foundry hall;
  - the title attract;
  - the first-run Swarm flow.

## Highest-return threads (the game's identity: everything has mass)
These three multiply each other. A Juggernaut that rams and tows, a Coil that turns a tow into a weapon, and debris that
falls and piles are the same idea seen three ways:
- **Towable hazards** (HAZARD-TOW-1; ledger 25–28): the tether turns from a utility into the weapon; the environment
  becomes the arsenal.
- **Mass as the ship identity** (SHIP-TRIAD-1's Juggernaut): ram, bowl and tow anything.
- **Bounded places with gravity** (FLOOR-GRAVITY-1): blasted things fall and pile.

Put polish there before breadth.

## Keep this honest
Re-run the activity numbers after the show. The J2 fresh-eyes playthrough adds or removes rows from what a player
actually feels. Each "NOW" row is closed only when the owner has seen it on a real frame.
