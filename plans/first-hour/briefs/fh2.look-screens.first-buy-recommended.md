# fh2-look-screens-first-buy-recommended: The first purchase at Helios is easy to find

- **Player gets:** On your first visit to Shipworks one row wears a "Start here" tag: the Line head you can afford, beside rank 1 of a power.
- **Feel / skill / environment:** Feel: your first spend is obvious. Skill: none. Environment: Helios stays itself.
- **Design call:** The hour-one affordable items are set by `fh2-content-first-hour-first-purchase-line-head` and `fh2-feel-swarm-curve-27b`. The tag reuses the offer-chip mechanism `fitOfferChipHtml` in `shipworks.js` (line 192). It shows on exactly one row (the cheapest affordable Line head) only while the pilot owns no Line head and no power rank (read from the ownership the Shipworks rows already use), and disappears the first time anything is bought. A 12 px chip, no animation.
- **Build:**
1. Add the single-row selector and chip in `shipworks.js` using `fitOfferChipHtml`.
2. Style the chip in `station-shipworksLayouts.js`.
3. Test: tag on the right row with 5,000 credits and no owned head; none after owning one.
4. Shoot `station-shipworks` and open it.
- **Files:** `src/ui/station/screens/shipworks.js`, `src/ui/orrery/station-shipworksLayouts.js`, `test/first-buy-tag.test.mjs`. **Lane:** screens
- **Deletes:** Nothing.
- **Done means on:** First Shipworks visit in Adventure.
- **Check:** `node --test test/first-buy-tag.test.mjs`; `node scripts/ui-bench.mjs --shot=station-shipworks`.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-first-purchase-line-head, fh2-feel-swarm-curve-27b
- **Wave:** 3
