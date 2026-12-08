# fh2-content-first-hour-episode-board-card: The board shows an episode as a place, a cast and a plain answer

- **Player gets:** On the Helios board an episode reads as its own card: the place, who is there ("four rushers, a raider, a foreman"), the one-line answer to each, the pay and the item. The chart marks the ring. No teleport, no auto-route: you fly there.
- **Feel / skill / environment:** Feel: a fight you accept with open eyes. Skill: the card teaches the encounter grammar (what each kind is and what beats it). Environment: the card names what the place gives you (plate, current).
- **Design call:** R16 and advisor call 2: the player chooses to enter. The card is one more row kind in the existing contracts screen, not a new screen. Content from the episode record only: name, place name, `describeCast(plan)` for who, `castAnswer(plan)` for what answers them, `rewardCr`, the reward item's display name. The chart gets one ring marker at the site centre using the same marker path the current mission objective uses (read `src/ui/map/mapRouteRibbon.js` for the one objective-marker call; no new marker system). Cleared episodes show as a struck-through row with the date the save cleared it. No Enter or Travel button.
- **Build:**
  1. Row renderer for `kind: 'episode'` in `src/ui/station/screens/contracts.js`.
  2. Ring marker on the chart for any accepted, uncleared episode.
  3. Journal strip line while accepted: "Yard raid: Vesta Forge" (the strip already exists, `ui-screens.journal-strip`).
  4. Walk it with the ui bench at 1536x864, 1280x720 and phone.
- **Files:** `src/ui/station/screens/contracts.js`, `src/ui/map/mapRouteRibbon.js`, `scripts/lib/uiBenchCatalog.mjs`, `test/episode-board-card.test.mjs` (new). **Lane:** screens
- **Deletes:** none.
- **Done means on:** Helios board after the first ticket.
- **Check:** `node scripts/ui-bench.mjs --shot=station-contracts` (add the catalog id with an episode row in the fixture), open the PNG, then `--walk`; `node --test test/episode-board-card.test.mjs`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-yard-raid-round, fh2-content-first-hour-episode-frame-data
- **Wave:** 3
