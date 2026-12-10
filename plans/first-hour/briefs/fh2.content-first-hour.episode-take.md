# fh2-content-first-hour-episode-take: Taking an episode puts it in YOURS, so the goal, gate and ring markers light

- **Player gets:** You take the yard raid from the Helios board with one key; it sits in YOURS, and from that moment the flight HUD's GOAL names the ring with distance and time, says which jump gate to take first, and the chart marks the ring.
- **Feel / skill / environment:** Feel: you are sent, not left guessing. Skill: none gated. Environment: The Forge is a place you can find.
- **Design call:** Three landed pieces (the GOAL source, the chart's ring marker, the cross-sector gate label) read an accepted episode from `missions.active`, and all three are dead at HEAD: nothing ever writes one. The episode dossier replaced the ticket dossier and renders no accept key ("Fly there yourself"), while the marker job's own brief starts from "the yard raid accepted". One model: an episode is taken like a ticket, through the ordinary hold-and-commit path, and carries no objective op. No second marker producer.
- **Build:**
  1. The episode dossier gets the ticket's accept key, on the ordinary hold-and-commit path.
  2. Accepting adds an episode job to `missions.active` (`params.episodeId`); `episode:cleared` ends it.
  3. Rewrite the two tests to take the episode through the live accept path instead of building `missions.active` by hand.
- **Files:** `src/ui/station/screens/contracts.js`, `src/systems/missions.js`, `src/systems/adventureEpisodes.js`, `test/episode-board-card.test.mjs`, `test/episode-goal-marker.test.mjs`. **Lane:** screens
- **Deletes:** The hand-built `missions.active` rows in the two tests.
- **Done means on:** Adventure after the first settled ticket: take the yard raid, undock, read GOAL.
- **Check:** own-tree `node --test test/episode-board-card.test.mjs test/episode-goal-marker.test.mjs`; `npm run -s check:sim` (this writes `missions.active`, which saves).
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-episode-goal-marker, fh2-content-first-hour-episode-board-card
- **Wave:** 4
