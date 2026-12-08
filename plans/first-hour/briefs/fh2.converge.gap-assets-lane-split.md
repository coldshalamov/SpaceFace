# fh2-gap-assets-lane-split: The asset long poles are split into ordered one-sitting jobs the assets lane can finish

- **Player gets:** Totem models, the billet prop, the cargo pod livery and the civil paint each land as their own job in a fixed order, so art lands steadily.
- **Feel / skill / environment:** Feel: steady art. Skill: none. Environment: totems and billets are the props machines act on.
- **Design call:** Order: 1 cargo pod livery (smallest), 2 civil paint, 3 billet prop, 4 totem set (Arc Coil first). Each is at most 90 minutes with one GLB and one manifest entry; the assets lane runs one at a time. This job writes the split into the schedule and does not touch art.
- **Build:** 1. List the four asset jobs with their briefs and dependencies in order. 2. Mark each wave.
- **Files:** `plans/first-hour/schedule-v2.md`. **Lane:** assets
- **Deletes:** none
- **Done means on:** Schedule only.
- **Check:** `node --test test/no-new-off-switches.test.mjs`
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** none
- **Wave:** 2
