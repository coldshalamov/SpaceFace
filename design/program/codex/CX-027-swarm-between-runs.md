# CX-027: Between Swarm runs. What carries over (a little), what resets (almost everything), and why you queue again

Chunk: C/F · Wave 4 · Owners: Swarm meta progression (grep `swarmCrossover`, `lineClass`, `unlock`), the Run Over
screen (CX-024), and the save

## The rule (01 §2)
Swarm's Pilot Tree "filled in minutes; resets each run". Replay comes from different builds, not from grinding power.
What carries over must widen choice, never raise power.

## The lead's call
**Carries over:**
- **unlocks** (a gun, head, bend or hull seen once becomes offerable in future runs' Crates and cards: a wider pool,
  never stronger);
- **Line Class** (shared with Adventure, CX-046);
- **the best board** (CX-025);
- **the catalogue** (CX-036).

**Never carries over:** stats, points, scrap.

## Build
1. **An unlock ledger:** the first time a run *uses* an item (fires it, casts it, flies it) it unlocks for future
   offers. The Run Over screen lists `New for next time: …` (CX-056 table, `COPY-PENDING` if absent).
2. **A starting pool:** a new player's first run offers only the base forms of every verb (law 6). Unlocks add
   variants.
3. **Choice at start:** from the third run, the Swarm door offers a choice of 3 starting hulls from the unlocked set.
4. **The pity rule:** an item unlocked but never offered in 3 runs gets a guaranteed offer in run 4.

## Targets
| Target | Measure |
|---|---|
| The bot's run-10 win rate is not more than 15 points above its run-1 win rate (choice, not power) | a bot series |
| Unlock ledger and migration tests pass | `node --test` |

## Don'ts
- No permanent stat upgrades in Swarm. No currency that buys power between runs.
