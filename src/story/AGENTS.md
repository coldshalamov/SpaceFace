# Story

`src/systems/story.js` presents the story. `src/systems/missions.js` owns beat progress,
branches and rewards.

- `campaign47a/storySpine.js` records choices separately from `recordBeatStep`.
  The reported verb is separate from the solution. `methodFromPayload` recognises methods authored for that beat and branch.
  `buildMissionBoardContract` needs `options.state` to reflect a missed opportunity.
- `endings/` contains endings A–E and sandbox. `campaignData.ENDINGS` describes them.
  Story applies the resolution through reputation, heat and credit events.
- `storyFacts.js` retains the newest 64 facts. Repeated IDs keep the original `atS`
  except for explicit declined-career replacement. Receipt IDs use `hash32` and simulation time.
