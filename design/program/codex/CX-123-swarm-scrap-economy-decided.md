# CX-123: Swarm's scrap economy, decided. What kills pay, what the Crate and the Forge cost, and how a run ramps (implements CX-023)

Chunk: C · Wave 4 · Owners: survival scrap (`src/systems/survival*`), the Crate and the Forge (CX-023), and the level-up
cards

## Scrap per kill (base, Normal)
| Kind | Scrap |
|---|---:|
| Wasp | 4 |
| Raider | 8 |
| Mine-Layer | 10 |
| Lancer | 12 |
| Tender | 14 |
| Bruiser | 15 |
| Warden | 16 |
| Point-Defense | 16 |
| Customs Cutter | 20 |
| Bastion | 30 |
| Boss | 150 |

## Multipliers
- **Room kill** ×2 (CX-012); in `only-room-pays` ×3.
- **Cue kill** ×1.5.
- **Chain** (kills within 2 s): ×1.0, ×1.2, ×1.5, ×2.0 (capped). Shown only from ×2 on (SWARM-WORDS-1's rule).
- **Black Friday** (round 28) ×2.

## The Crate (between rounds, and once mid-round from round 6)
- **Offers:** 3 cards from the run's unlocked pool (CX-027), weighted to the invested branch (CX-022).
- **Prices:**

| Card | Scrap |
|---|---:|
| Gun tier 1 | 60 |
| Gun tier 2 | 140 |
| Power bend | 120 |
| Head (CX-029) | 100 |
| Hull swap (between rounds only) | 200 |
| Repair 50% | 40 |

- **A free pick:** each Crate's first card is free if you have not bought anything in the last 2 Crates. This keeps a
  broke player in the game.

## The Forge
- **Fill:** scrap value of the thrown body × 1.0 (wrecks), ×2 for live enemies thrown in (CX-023's amplified rule).
- **Forge cost:** 400 scrap-equivalent for the first gun, then +150 each.
- **Output:** a Forged variant of the run's most-used gun family (+1 tier, a visual trim), carried by the Line.

## Ramp check (ordinary bot, Normal)
| By the end of round | Typical scrap earned | Purchases |
|---:|---:|---|
| 5 | 600-900 | 3-4 Crate purchases |
| 10 | 1,800-2,500 | 2 Forged guns |
| 20 | 5,000-7,000 | a full build (CX-022) |

## Targets
The ramp table ±20% across 10 seeds. CX-023's timing targets. The free-pick rule tested.
