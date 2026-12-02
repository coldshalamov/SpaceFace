# CX-166: Kiln's wagers. Before some rounds, Kiln offers a bet: a self-imposed rule for a bigger payout, accepted with one key

Chunk: C · Wave 5 (after CX-020, CX-068, CX-123) · Owners: the round flow (between rounds), Kiln's voice (CX-068), the
scrap economy (CX-123), and the moment recogniser (CX-105)

## The creative call (the protocol)
1. **Contextualize.** Swarm replay value comes from builds (law 7). Players who have mastered a build need a reason to
   play differently, and the Pit is a betting house (CX-108).
2. **Diverge.**
   - (A) optional challenges per round;
   - (B) modifiers you choose at the door;
   - (C) a gamble for an item;
   - (D) a sponsor system;
   - (E) a "hard mode" toggle.
3. **Cross-pollinate.** A+C: Kiln, in character, offers one bet before a round. Accepting is one key, the reward is
   real, and failing costs only the bet.
4. **Amplify.** **The crowd bets against you.** The gallery windows (CX-159) dim to watch. Win the wager and the flash
   ripple runs the whole arena, whatever the moment's size.
5. **Anchor.** Hades' Pact of Punishment (opt-in difficulty for reward), Slay the Spire's events, and Black Ops Zombies'
   Gobblegums: small optional twists that keep runs fresh.

## The wagers (offered before rounds 3, 7, 12, 17, 22 and 27; one of these, seeded; accept with `{key} · Accept`, or ignore for 4 s)
| Wager (Kiln's line, exact) | Rule this round | Win → reward | Lose → cost |
|---|---|---|---|
| `Room kills only. Bullets are for amateurs.` | gun damage 0 | ×3 scrap this round + a free Crate card | 50% of the round's scrap |
| `No Line. Let's see your hands.` | the Line is disabled | a capstone-progress point (+1 branch point) | 50% scrap |
| `Untouched. Not a scratch.` | none, but the hull must stay at 100% | a Forge fill of 200 | none (only the reward is lost) |
| `Faster. Clear it in sixty.` | a 60 s clear target (shown as a thin bar) | ×2 scrap | 50% scrap |
| `Powers only.` | guns disabled; powers have half cooldown | a free power bend | 50% scrap |
| `One gun. My choice.` | Kiln picks one of your guns; the others are locked | a Forged version of that gun next Crate | 50% scrap |

## Rules
- At most one wager per round. Never in boss rounds. Never in the first 2 rounds or in the Daily (it stays comparable).
- The wager shows as Kiln's line plus a small chip `{key} · Accept` (the CX-121 primary style), for 4 s, in the round
  start's calm. Ignoring it declines.
- The win or loss is announced by Kiln's deed line (CX-068: `Wager won. The house is annoyed.` /
  `Wager lost. The house thanks you.`, exact; add to COPY.md).

## Targets
- A test per wager (the rule enforced, the reward and the cost).
- The bot accepts and wins each wager type at least once in 50 runs.
- The time added to a round is ≤ 4 s.
