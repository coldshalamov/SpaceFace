# CX-045: The Pilot Tree. Six styles, capstones that break rules, and the math proves specialising wins

Chunk: F · Wave 4 · Owners: `06_PROGRESSION_AND_ECONOMY.md` §2 (the nodes), the pilot tree data and UI (bench:
`pilot-tree`, `pilot-tree-swarm`, `pilot-tree-run-over`), and the level-up cards

## The law
Law 7: specialise or stay ordinary. "you could spread all your points... but you'd be kind of weak, you'd have to
really find your niche and maximize it" (the owner). Swarm fills the tree in minutes and resets each run. Adventure
fills it over tens of hours and keeps it. Same branches and nodes in both (01 §5).

## Build
1. **An audit table** for each of the six branches (Gunner, Bruiser, Rigger, Conjurer, Juggernaut, Ghost), plus
   Industry in Adventure only. For each node: what it changes, in numbers, and which verb it serves. A node that
   changes nothing measurable gets reworked or deleted.
2. **Depth beats breadth, by construction:**
   - node values grow with depth in a branch (tier 1 +6%, tier 2 +10%, tier 3 +16%, the capstone a rule break,
     CX-022);
   - cross-branch synergies are limited to the 8 destination builds.
3. **The proof** with the CX-007 bots at equal points (Swarm round 15, 12 points):
   - each poured persona (all 12 points in its branch) against the spread persona (2 per branch);
   - poured must win on time-to-clear by ≥ 30% for its style's preferred round twists.
4. **The UI:**
   - the tree reads as six branches with the player's chosen style lit;
   - the next capstone shows what it breaks (its rule-break sentence: copy from `06_PROGRESSION_AND_ECONOMY.md` or
     `COPY-PENDING`);
   - it is fully controller- and touch-reachable.

## Targets
| Target | Measure |
|---|---|
| Every node has a measured effect in its test | a coverage test |
| Poured beats spread by ≥ 30% time-to-clear for 6 of 6 styles at 12 points | the bot sweep |
| The bench shots of the three pilot-tree screens pass, and the lead's look | the bench |

## Don'ts
- No +1% nodes. No node that only gates another node without its own effect.
