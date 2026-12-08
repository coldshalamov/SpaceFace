# fh2-content-first-hour-black-line-presentation: A black ship shadows the sample, so the hour ends on a hook

- **Player gets:** After you tow the 47-A sample, a black-hulled ship appears at the edge of the claim and escorts you to Helios, then leaves. No fight.
- **Feel / skill / environment:** Feel: mystery. Skill: none. Environment: the claim edge.
- **Design call:** Dossier option C, the floor: presentation only, ships in wave 3 so the hour-end hook exists even if the full tug slips. The black hull is an existing NPC hull on `escort` behaviour with no weapons, spawned by a `missionStoryOps` op on 47-A completion.
- **Build:** 1. Op `story_spawn_escort`. 2. Tracker text. 3. Test.
- **Files:** `src/systems/missionStoryOps.js`, `test/black-line-presentation.test.mjs`. **Lane:** sim
- **Deletes:** none.
- **Done means on:** completing the 47-A tow.
- **Check:** `node --test test/black-line-presentation.test.mjs`.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-content-first-hour-47a-towed-sample
- **Wave:** 3
