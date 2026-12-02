# CX-150: World progression, decided. Region unlocks, ore by region, the front's sectors and standing levels (implements CX-032/038/062/101/125)

Chunk: E/G · Wave 5 · Owners: the region and sector data, faction standing, the asteroid material tables, and the
campaign gates

## Region access (gated by the campaign, never by level; lanes open with a radio line)
| Region | Opens at | Opening line (radio, exact) |
|---|---|---|
| The Reach | the start | none |
| The Belt | Act I, after `The Ore Lane` | Mara: `Belt lanes are open to you. The rocks pay better out there.` |
| Ceres Deep | Act II, after the ticket is closed | Nessa: `Deep's open. Bring heat; it's cold enough to crack hulls.` |
| The Storm | Act III, `Three Yards` | Hale: `Storm sector clearance granted. Mind the lightning.` |
| Red Wake Waste | Act IV, `Salvage Rights` | the Quiet: `The graveyard is open. Walk softly.` |
| The Quiet | Act IV, after `The Avalanche` | the Quiet: `Come and see what they did with the dead.` |

## Ore by region (weights for the asteroid grid, CX-032; surface → core shifts toward the rarer columns)
| Region | Dirt | Iron | Copper | Silver | Ice | Gas | Crystal | Rare-core |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| The Reach | 40 | 35 | 15 | 5 | 0 | 5 | 0 | 0 |
| The Belt | 30 | 30 | 20 | 10 | 0 | 8 | 2 | 0 |
| Ceres Deep | 25 | 10 | 5 | 10 | 35 | 5 | 9 | 1 |
| The Storm | 25 | 15 | 20 | 15 | 0 | 15 | 8 | 2 |
| Red Wake Waste | 35 | 25 | 15 | 10 | 0 | 5 | 6 | 4 |
| The Quiet | 30 | 10 | 5 | 10 | 10 | 5 | 20 | 10 |

## The war front (CX-062): 8 sectors on the lanes between Red Wake Waste and the Reach
`Ironhold Approach`, `Seam Crossing`, `Tollgate Run`, `Cinder Narrows`, `Bone Lane`, `the Long Dark`, `Spire Shadow`,
`Last Toll`.
- Control starts at 60 Concord in the four nearest the Reach, and 40 in the others.
- Convoys shift ±5 per success.

## Faction standing (per faction, -100 to +100)
| Level | Range | Effect |
|---|---|---|
| Hostile | ≤ -60 | its ships attack on sight; its stations refuse docking |
| Wary | -59 to -20 | inspections and tolls ×1.5; no jobs from it |
| Neutral | -19 to +19 | normal (`rates you neutral`) |
| Trusted | +20 to +59 | prices -10%; better jobs (the Claim band) |
| Allied | ≥ +60 | prices -20%; its patrols help you in fights; the faction's hull trim purchasable |

**Moves:**
- a job for a faction: +3 to +8;
- killing its ships: -5 each;
- the endings (CX-142) set final standings.

## Targets
Tests for each table: region gates by act, ore weights within ±2 across 1,000 seeded rocks, sector control shifts, and
standing effects at each threshold.
