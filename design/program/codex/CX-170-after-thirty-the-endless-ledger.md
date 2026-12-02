# CX-170: After thirty, the Endless Ledger. A post-game Pit where twists stack and the house keeps raising the stakes

Chunk: C · Wave 6 (after CX-114, CX-113, CX-166) · Owners: the round director, the twist library (CX-020), Kiln
(CX-068), and the best board (CX-025)

## The creative call (the protocol)
1. **Contextualize.** Round 30 is "winnable" (01 §2). Masters need somewhere to keep going that is not just bigger
   numbers (no HP scaling: CX-139).
2. **Diverge.**
   - (A) endless rounds;
   - (B) stacked twists;
   - (C) boss remixes;
   - (D) a daily endless seed;
   - (E) ascension levels.
3. **Cross-pollinate.**
   - A+B: endless rounds where each round stacks **two** twists from the library.
   - C+E: every 5th round brings back a boss with one twist applied (Iron Maw in `lights-out`).
4. **Amplify.** **The ledger writes itself.** Each Endless round's name is generated from the twists it combines,
   using fixed templates (no new words), e.g. `Lights Out, Rock Rain`. Your best run's rounds are listed on the Run
   Over screen like a receipt: the deadpan ledger as a scoreboard.
5. **Anchor.** Black Ops Zombies' endless rounds, Hades' Heat, and Crimsonland's survival mode (the owner's named
   influence).

## Rules
- **Unlocks** after winning round 30 once (Open mode). The door gains `Endless` (COPY: `Endless · the house keeps
  going`).
- **Rounds 31+:** composition at round 28's density (CX-114, Black Friday's kinds), never above 45 hostiles. Two twists
  per round, seeded, never repeating a pair consecutively. Every 5th round: a boss from CX-113 plus one twist.
- **Scaling:** only by composition and twist count (two twists from 31, three from 46), never HP or damage.
- **Endless wagers:** CX-166 wagers continue, at every 3rd round.
- **Run Over:**
  - `Endless round {n}` and the ledger list: the round number and its two twist names, at most 10 rows, scrolling;
  - the best Endless run is on the board (CX-025).

## Targets
- A sim test of the twist stacking (two modules active, no conflicts: CX-020's twist modules must declare
  compatibility, and incompatible pairs are skipped).
- An expert bot reaches round 40 in ≥ 2 of 10 runs.
- The frame budget holds at round 50 (CX-001).
