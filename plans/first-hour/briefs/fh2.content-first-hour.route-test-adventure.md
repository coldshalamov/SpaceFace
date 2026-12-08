# fh2-content-first-hour-route-test-adventure: One headless test walks the whole Adventure first hour in order

- **Player gets:** Nothing visible; a ticket that never offers, a ring that spawns early, an episode that never clears or a death that strands you goes red.
- **Feel / skill / environment:** Feel: the hour holds together. Skill: the episode item and the hard-version mark are asserted. Environment: Helios, Vesta Forge, the Cinder Sluice.
- **Design call:** Uses the helper from `route-test-swarm`. Asserts ORDER and state, no minute stamps. Route: new save, rope the loose rock, face the raider, dock at Helios and the berth stage is returned for Helios; the hull's ticket is on the table at first dock; the first board is three verb tickets from at most four factions; the Coupler Head is affordable beside rank 1 of one primitive; the board offers the yard raid and the GOAL marker names it; nothing spawns until the ring is crossed; clearing it pays 1,400 cr and the item; the sluice run unlocks only after the yard raid and holds the same rules; the 47-A sample weighs wrong on the rope and a black ship ropes it; death wakes you at the berth with a recovery job; a returning pilot skips lessons.
- **Build:**
  1. Write the Adventure route test over scripted objective events using the shared helper.
- **Files:** `test/first-hour-adventure-route.test.mjs`. **Lane:** sim
- **Deletes:** none.
- **Done means on:** CI on the ordinary route.
- **Check:** `node --test test/first-hour-adventure-route.test.mjs`.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-route-test-swarm, fh2-content-first-hour-adventure-five-beats, fh2-content-first-hour-helios-berth-window, fh2-content-first-hour-hull-first-chains, fh2-content-first-hour-hitch-iron-then-rope, fh2-content-first-hour-first-board-and-faction-cap, fh2-content-first-hour-first-purchase-line-head, fh2-content-first-hour-yard-raid-round, fh2-content-first-hour-episode-board-card, fh2-content-first-hour-episode-goal-marker, fh2-content-first-hour-sluice-run-episode, fh2-content-first-hour-god-build-bridge, fh2-content-first-hour-47a-towed-sample, fh2-content-first-hour-black-line-tug, fh2-content-first-hour-death-makes-a-job, fh2-content-first-hour-adventure-returning-pilot-skip, fh2-content-first-hour-adventure-skill-marks
- **Wave:** 4
