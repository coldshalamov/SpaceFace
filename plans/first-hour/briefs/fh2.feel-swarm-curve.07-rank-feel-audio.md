# fh2-feel-swarm-curve-07: A sound beat for every pick and a rising volley voice

- **Rebased on b5d7be239e3:** Cues listen to run:primitiveRanked (job 01 emits it from runSession) and projectile:bounced (job 01b); the volley layer count follows +1 Shot ranks, now at most 2 extra bolts (SWARM_RANK_SHOT_MAX), so the layer cap of 4 is a ceiling for job 26b. GOD_RANK_TOTAL comes from src/data/swarmRanks.js.
- **Player gets:** Choosing a card sounds like gaining power, and the gun gets thicker with ranks.
- **Feel / skill / environment:** Feel: the pick chime rises with total ranks; volley layers add per +1 Shot. Skill: you hear your build. Environment: bounce and pierce each have their own tick off the surface or body.
- **Design call:**
  - Lane: audio is presentation (docs/MODULE_MAP.md, src/audio/AGENTS.md), neither sim nor a screen; it is filed under the render lane so one writer owns presentation.
  - Use the synth pipeline. Cues: pick:rank (pitch by totalRanks), volley:layer (one per +1 Shot rank, cap 4 layers), bolt:bounce (on projectile:bounced), bolt:pierce, god:stinger when totalRanks first reaches GOD_RANK_TOTAL, imported from src/data/swarmRanks.js (never a literal 12). No silent verb.
  - The cue-table test asserts every cue has a recipe or an explicit SILENT, and the existing cue-priority test stays green. A test cannot hear: the lead listens once per landed batch.
- **Build:**
1. Add the cues to combatVerbCues.js and cuePriorityBus.js; emit from run:primitiveRanked and projectile:bounced.
2. Duck by priority; cap layers at 4; honour hitVoice one layer per target per 40 ms.
3. Test: test/audio-rank-cues.test.mjs.
- **Files:** src/audio/combatVerbCues.js, src/audio/cuePriorityBus.js, src/audio/synth.js, test/audio-rank-cues.test.mjs. **Lane:** render
- **Deletes:** Nothing; fills silent verbs.
- **Done means on:** Heard on the first pick. No flag; wired into the ordinary route.
- **Check:** node --test test/audio-rank-cues.test.mjs plus the existing cue-priority test (git ls-files test | grep -i cue)
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-01b, fh2-feel-swarm-curve-05, fh2-feel-verbs-tk-cast-sound
- **Wave:** 3
