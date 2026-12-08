# fh2-content-first-hour-first-purchase-line-head: A Line head you can afford at first dock

- **Player gets:** The Coupler Head is on Helios's shelf at 4,800 cr from first dock, beside rank 1 of a primitive; starting credits plus your first ticket buy it.
- **Feel / skill / environment:** Feel: a first big choice. Skill: none. Environment: Helios.
- **Design call:** Advisor call 2: a Line head at 5k or less by minute 20 with no Swarm gate. `head_coupler` is 14,000 today (`lineProgression.js:83`) with a `waves_cleared` gate (line 95). New price 4,800, stocked at Helios from first dock; Swarm progress may stock it earlier but is never required. Beside it, rank 1 of one primitive fitted at Shipworks (from `fh2-feel-swarm-curve-27-adventure-rigs`; until it lands, sold as a gear item).
- **Build:** 1. Price. 2. Stock rule, gate removed. 3. Test: a fresh profile can afford it at first dock and the Swarm gate is gone.
- **Files:** `src/data/lineProgression.js`, `src/systems/ships.js`, `test/line-head-first-purchase.test.mjs`. **Lane:** sim
- **Deletes:** the `waves_cleared` gate on the Coupler.
- **Done means on:** new Adventure save.
- **Check:** `node --test test/line-head-first-purchase.test.mjs`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-adventure-five-beats
- **Wave:** 2
