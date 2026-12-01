# CX-022: Every destination build is reachable in one Swarm run, and feels like its sentence

Chunk: C/F · Wave 4 · Owners: the pilot tree (`06_PROGRESSION_AND_ECONOMY.md` §2), level-up cards (`src/ui/swarmTeaching.js`,
the pilot cards), the Crate and the Forge (CX-023), and the weapon and power data

## The builds (01 §4). Each is a sentence a player can say out loud
| Build | The sentence | Parts |
|---|---|---|
| The Hummingbird | "I orbit the big ones and pour fire." | Hitch · Hose · Rigger |
| The Wrecking Train | "I drag three fighters through the rocks." | Atlas · Chain head · twin line |
| The Avalanche | "I plough the field into the carrier." | any hull · Rig:Plough · Shove:Avalanche |
| The Pool Shark | "I bank rocks into packs." | Hornet · Concussion · Bruiser |
| The Black Hole | "One press and they fall into each other." | Singularity Mortar · Pull:Implode · Bomb:Sinker |
| The Bolas | "I tie two together and leave." | Wasp hull · Coupler head |
| The Snowplough | "I don't dodge. I'm the obstacle." | Ironback · ram plate · Juggernaut |
| The Undertaker | "They never saw which way it came from." | Ghost · Tumbler (CX-013) · a gravity well (CX-014) |

Law 7: specialise or stay ordinary. A spread build is competent; a poured build breaks the rules.

## Build
1. **A reachability audit:** for each build, list every part, where it comes from in Swarm (card, Crate, Forge) and
   the earliest round it can appear. Missing parts are built: the Tumbler (CX-013), the Coupler head, the Singularity
   Mortar. Each new gun goes through CX-011's law test.
2. **Offers that lean:** level-up cards weight offers toward the branch the player has invested in (more than 2 points
   in a branch: at least one of the 3 cards from that branch), so specialising is possible without luck.
3. **The capstones break a rule** (law 7), one per style:
   - Gunner: the Hose's heat never locks while you fire at a target you are orbiting;
   - Bruiser: cue kills chain once;
   - Rigger: a second Line;
   - Conjurer: powers cost no cooldown on room kills;
   - Juggernaut: collision immunity under a speed;
   - Ghost: shots from out of sight crit.
4. **The proof:** a CX-007 persona per build that steers its picks toward its sentence.

## Targets
| Target | Measure |
|---|---|
| Each of the 8 builds is assembled by round 15 in ≥ 4 of 5 seeded runs by its persona | `bot-run` |
| Each build's signature metric is achieved (e.g. Avalanche: ≥ 20 rocks ploughed into one target; Bolas: 2 enemies tied and killed by each other) | a per-build check in `metrics.json` |
| A spread build (2 points everywhere) clears round 15 less than half as often as a poured build | the bot |

## Don'ts
- No loot rarity tiers (a refusal). No random-only access to a build's core part.
