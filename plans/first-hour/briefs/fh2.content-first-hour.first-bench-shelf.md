# fh2-content-first-hour-first-bench-shelf: Round 10's first Bench has three things worth buying

- **Player gets:** At the round-10 Bench you hold about 900 scrap and a shelf of three gear items you can afford at least one of.
- **Feel / skill / environment:** Feel: a first spend. Skill: you chose what to carry. Environment: the Bench is the one menu every tenth round.
- **Design call:** After `feel-swarm-curve.09` makes the Bench gear-only, nothing specifies the shelf. Scrap income: 70 scrap per cleared round plus 2 per room-kill, so about 900 by round 10 (assert 800-1000 from the wave plan). Shelf at the first visit: Hull Patch 300, Extra Reel Spool 500, Spare Sigil 700.
- **Build:** 1. Scrap constants in `swarmMode.js`. 2. First-visit shelf data. 3. Test income range and that one item is always affordable.
- **Files:** `src/data/swarmMode.js`, `src/data/swarmDraft.js`, `test/swarm-first-bench.test.mjs`. **Lane:** sim
- **Deletes:** none
- **Done means on:** Swarm round 10.
- **Check:** `node --test test/swarm-first-bench.test.mjs`.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-09
- **Wave:** 3
