# fh2-content-first-hour-sound-beats: Every content moment has a sound

- **Player gets:** The first hand deal, the boss-down rare, a feat stamp, the champion call-out and an Adventure ticket accept each play a named cue.
- **Feel / skill / environment:** Feel: nothing silent. Skill: cues mark skill. Environment: Kiln's floor.
- **Design call:** Cues, each a synth recipe in `audioRecipes.js`: hand_deal (rising triple), rare_card (bell plus sub), feat_stamp (stencil thunk), champion_call (low horn), ticket_accept (two-note ledger tick). `hand_deal` moved to `first-minute-sounds` (wave 1); this job no longer builds it.
- **Build:** 1. Recipes. 2. Wire to events (hand dealt, bossDown hand, feat:earned, champion spawn, ticket accepted). 3. Test each event plays its recipe.
- **Files:** `src/data/audioRecipes.js`, `src/audio/audioSystem.js`, `test/content-sound-beats.test.mjs`. **Lane:** sim
- **Deletes:** none
- **Done means on:** all four moments.
- **Check:** `node --test test/content-sound-beats.test.mjs`.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-04, fh2-content-first-hour-mastery-feats, fh2-feel-verbs-hero-sound-recipes, fh2-feel-environment-environment-verb-sounds, fh2-content-first-hour-first-minute-sounds
- **Wave:** 3
