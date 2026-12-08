# fh2-gap-music-director: The score follows the fight: title, Foundry, round, boss and Run Over each have a bed, and hero beats duck it

- **Player gets:** The title has a theme, the Foundry has a low industrial bed, each round lifts it, the boss swaps it for its own, and Run Over drops to a held chord. Hero beats (hand deal, boss down, god-mode tip) briefly pull the bed down so they land.
- **Feel / skill / environment:** Feel: the music is the fight breathing. Skill: intensity climbs with the combo and rank, so playing well is audible. Environment: the Foundry bed carries furnace and press tone from the room, not a loop laid on top.
- **Design call:** One state map owned by `scoreDirector.js`: title -> foundry_idle -> round (intensity 0..3 from rank band) -> boss -> run_over -> again. Crossfade 1.2 s on state change, 0.4 s into boss, 2.5 s out of death. Ducking: any cue tagged `hero` pulls music -9 dB for 0.6 s, release 0.8 s, via the existing cue priority bus. Music sits well under hero cues. Uses the beds already in `sectorScoreBeds.js` and `themeCompose.js`; no new sample files.
- **Build:** 1. Add the state map and intensity input to `scoreDirector.js`, fed by round, boss and run-over events. 2. Add `duck(tag)` to the cue priority bus and tag hand_deal, rare_card, boss kill, champion_call as hero. 3. Crossfade timings as above; resume on tab refocus. 4. Test: each event transitions to the named state, ducks and releases.
- **Files:** `src/audio/scoreDirector.js`, `src/audio/cuePriorityBus.js`, `src/audio/sectorScoreBeds.js`, `src/audio/audioSystem.js`, `test/gap-music-director.test.mjs`. **Lane:** sim
- **Deletes:** The separate per-screen bed starts in `audioSystem.js` that the director now owns.
- **Done means on:** Every title, round, boss and death plays through the one director on the default launch.
- **Check:** `node --test test/gap-music-director.test.mjs`
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-converge-audio-legacy-beds-delete, fh2-content-first-hour-first-minute-sounds, fh2-feel-verbs-hero-sound-recipes
- **Wave:** 2
