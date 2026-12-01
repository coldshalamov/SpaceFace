# CX-037: An economy that adds up. Labour, then capital, then the monster ship, on a curve that feels earned

Chunk: F · Wave 4 · Owners: `06_PROGRESSION_AND_ECONOMY.md`, ECONOMY-TABLE-1's receipt (2026-12-01: the table of
prices, earn rates and sinks), the market and price data, and skill `economy-progression-designer`

## Targets of the curve (the lead's call)
| Phase | Hours of play | Typical income | What the player buys |
|---|---|---|---|
| Labour | 0-3 | 2-5k credits/h (jobs, hauls, laser mining) | repairs, the first gun upgrade, the rover |
| Claim | 3-8 | 6-12k/h (rover mining, the first yard) | the first yard buildings, a medium hull |
| Capital | 8-20 | 15-40k/h (yards running themselves) | heavy hulls, Forged guns, drones |
| Monster | 20-40 | 50k+/h | capstone gear, the ship from Swarm's dreams |

**Principles:**
- the doubling time of wealth stays roughly constant (about 3-5 h per doubling), so progress is felt evenly;
- every phase adds a sink: repairs, then yard upkeep, then raid repairs, then capstone prices;
- no inflation runaway: prices of key items scale with the phase gates, not with the player's wealth.

## Build
1. **An economy simulator:** `scripts/economy-sim.mjs` runs a CX-007 route bot's earn and spend decisions over 40 h of
   sim time in fast mode (sim only), and outputs a wealth curve, a purchase timeline and the sink share.
2. **Tune data,** never code, to hit the table: phase entry hours ±20%, and wealth doubling 3-5 h throughout.
3. **Market events** (Market Watch on Helios exists, e.g. "Iron Ore is up 129%"): events move prices within ±150% and
   decay over 2-6 in-game hours, and a trader persona can profit 20-40% over a non-trader.
4. **Sinks are fair:** a sink never removes more than 15% of the player's wealth per hour of ordinary play.

## Targets
| Target | Measure |
|---|---|
| Phase entry hours within ±20% of the table for the ordinary persona | `economy-sim` |
| The wealth doubling time stays in 3-5 h across 0-40 h | `economy-sim` |
| The trader persona's profit is +20-40% over a non-trader | `economy-sim` |

## Don'ts
- No spreadsheet screen (§7). No grind timers. No pay-to-skip.
