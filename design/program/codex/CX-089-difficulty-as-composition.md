# CX-089: Difficulty as composition. Easy, Normal and Hard change who shows up and how they fight, never their hit points

Chunk: C · Wave 4 · Owners: the Swarm round director, the AI doctrines, the settings, and the craft floor "never scale
hit points"

## The lead's call
| Lever | Easy | Normal | Hard |
|---|---|---|---|
| Hostiles per wave | ×0.7 | ×1 | ×1.25 |
| Kinds per round | at most 2 | 2-3 | 3-4 |
| Attack telegraph time | +40% | base | -15% |
| Enemy aim error | +6° | base | -2° |
| Flank behaviour | off | on | on, coordinated |
| The player's Line pick radius | +30% | base | base |
| Scrap | ×1.2 | ×1 | ×1 (Hard pays in Line Class: +25% tonnes) |

**Never:** enemy HP, damage multipliers on the player, or speed buffs.

## Build
1. The levers as data, read by the round director and the doctrines, with a test per lever.
2. **The choice** on the Swarm door (`Easy`, `Normal`, `Hard`), remembered. The Daily seed (CX-025) is always Normal.
3. **Validation with the CX-007 bots:**
   - a novice clears round 5 on Easy ≥ 80% of the time;
   - an ordinary clears round 10 on Normal ≥ 60%;
   - an expert clears round 20 on Hard ≥ 40%.

## Targets
| Target | Measure |
|---|---|
| The bot win rates above, ±10 points | the bot series |
| A static test: no HP or damage multiplier anywhere in the difficulty data | the test |

## Don'ts
- Never scale hit points. Never cheat the AI with perfect information on Hard.
