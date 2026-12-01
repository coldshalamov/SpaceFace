# CX-038: The world remembers. Factions, named rivals, and places that change because of you

Chunk: E/G · Wave 5 · Owners: faction systems (grep `faction`, `reputation`, `standing`), the encounter system, and saves

## Creative call (made)
- **Contextualize:** 01 §2: "every hour adds to something that stays". Memory makes the world feel alive without
  dialogue trees.
- **Approaches considered:**
  - (A) reputation numbers;
  - (B) named rivals who return, Nemesis-style;
  - (C) places that change (a cleared pirate nest becomes a trading post);
  - (D) radio chatter that references your deeds;
  - (E) bounties on you.
- **Chosen:** B+C+D, with A underneath.
- **Amplified:** **the rival who survived.** When an enemy ace escapes you (flees at under 20% hull), it becomes a
  named rival:
  - a generated name from the faction's name list;
  - the scar you gave it, its hull bearing your weapon's damage decal;
  - it returns 1-3 encounters later, upgraded, and its radio line references the scar ("CX-056 table: `rival-return`").

  Kill it for a unique drop: its gun, which joins your catalogue (CX-036).
- **Anchor:** Shadow of Mordor's Nemesis system, at the scale of a few rivals, not an army.

## Build
1. **The world-memory owner:** one store, saved and migrated, of deeds: kills by faction, rivals, cleared sites, helped
   cast members (CX-031). No second store.
2. **Rivals:** at most 5 active at once; generation, return scheduling, upgrades and the unique drop.
3. **Places that change:** 3 sites on the first-hour map have before and after states (a pirate nest → a salvage
   market, a broken beacon → a lit beacon, a stranded tug → a tug station).
4. **Radio** references deeds through CX-061's bark director with deed-aware lines.

## Targets
| Target | Measure |
|---|---|
| A fled ace returns as a rival with a scar decal within 3 encounters in ≥ 80% of seeded runs | a sim test |
| The 3 site transformations persist across save and load | the migration test |
| No faction or reputation screen that is a spreadsheet (§7) | a look at the bench shots |

## Don'ts
- No dialogue-RPG conversion (a refusal). Rivals speak in one radio line per encounter.
