# fh2-feel-swarm-curve-27b: Hour one of Adventure sells you your first primitive

- **Rebased on b5d7be239e3:** Corrected: +1 Shot in Adventure is the Twin Mount trait (Adventure copy now goes to rank 3, so the 1,200 cr offer is rank 1 of Twin Mount); Bounce is Bank Shot; Plating and Long Reel do not exist as Adventure fittings yet (the ranked cards are Swarm-only), so stock only the ones job 27 makes fittable.
- **Player gets:** By about minute 20 of Adventure you can buy a Line head for 5,000 credits or less, and rank 1 of one primitive beside it at the Shipworks.
- **Feel / skill / environment:** Feel: your first real upgrade as a hired hand. Skill: the purchase unlocks a play (a bounce shot off a claim wall, a Line that reaches the boulder). Environment: the Hitch first ticket (laser-cut the iron, rope a pinned boulder) is where the Line head pays.
- **Design call:**
  - Advisor call 2: "The hour-one purchase: a Line head at 5k or less by minute 20 with no Swarm gate, plus rank 1 of one primitive beside it."
  - Every item has an Adventure-only path (credits, no Swarm gate). Rank-1 offers in hour one: +1 Shot (1,200 cr), Bounce (1,500 cr), Plating (1,000 cr), Long Reel (1,800 cr); one is stocked at the Shipworks tab in Helios, price in credits, the rest unlock after the first ticket. Swarm progress only stocks them earlier (job 29).
  - Adventure-only items: Line head, rank 1 of each primitive, and the fit slot itself; nothing is Swarm-locked.
- **Build:**
1. Shipworks stock list in the shop DATA only (find via git grep for the shipworks stock source; the screen needs no edit because it already lists stock).
2. Test: a fresh Adventure save can afford the Line head and rank 1 by the first-ticket payout.
- **Files:** src/data/pilotAdventure.js, test/adventure-hour-one-purchase.test.mjs. **Lane:** sim
- **Deletes:** Nothing.
- **Done means on:** Fresh Adventure save, Helios Shipworks. No flag.
- **Check:** node --test test/adventure-hour-one-purchase.test.mjs
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-27
- **Wave:** 3
