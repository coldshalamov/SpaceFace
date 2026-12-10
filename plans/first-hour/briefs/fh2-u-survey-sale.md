# fh2-u-survey-sale: Sell your contamination surveys to the factions that want them

- **Player gets:** A survey you flew out and recorded is a thing you can sell: a faction that cares about a sector pays for the note, once, and then knows what you knew.
- **Design call:** Survey knowledge becomes a sellable output next to cargo. The economy already buys survey packets and fixes bearings, but has no sale sink for contamination rows. One sale per sector per faction; the price follows how heavy the contamination is and how stale the note is; selling does not erase your own copy. It is a station trade line, not a new screen.
- **Build:**
  1. In src/systems/economy.js add a sell-survey path: it takes a saved sector note, pays by band and age, and marks that faction as informed.
  2. Surface it as one extra line on the station trade screen where survey packets are already handled; no new screen.
  3. Add test/u-survey-sale.test.mjs: selling pays once, a second sale of the same note to the same faction pays nothing, the player keeps the note.
- **Files:** src/systems/economy.js, src/data/alienEcology.js, test/u-survey-sale.test.mjs. **Lane:** sim.
- **Done means on:** A surveyed sector note can be sold once at a station that wants it, and the credits land. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-survey-sale.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 60 minutes.
- **Depends on:** none
