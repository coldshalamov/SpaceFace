# fh2-feel-verbs-silent-verbs-wiring: Every verb has its own voice: rope throw, release, hero hits, tumble, split, champion, round clear, death

- **Player gets:** No silent kill, tumble, throw or round change: the first hour has a sound on every beat that matters, and a razor release does not sound like a cannon.
- **Feel / skill / environment:** Feel: sound punctuates the fight instead of washing over it. Skill: heavier throws sound heavier, a razor release has its own crack. Environment: Foundry rings, space is dry.
- **Design call:** Advisor call 1: "Add a sound-only beat on the wreck split ... Sound: fill the silent verbs in the synth pipeline now." This job is audio only: it CONSUMES events and emits none (the events belong to `hero-beat-world-stop` for `hero:beat`, `wreck-split-chunks` for `wreck:split`). Per-cause voice table for `hero:beat`: `razorRelease` to `sfx_rope_release_snap` (no wallop: a release is a rope, not a cannon); `throwKillHeavy` to `sfx_hero_wallop` plus `sfx_throw_impact_light/medium/heavy` by `massClass`; `ploughKill` to `sfx_hero_wallop` plus `sfx_throw_impact_heavy`; `bossBreak` stays SILENT here with the reason "owned by boss-kill-moment (`sfx_boss_down`)". Other rows: `massline:throw` to `sfx_rope_throw_whoosh`; `combat:tumbled` to `sfx_tumble_whoosh` once per tumble per body, at most 3 per 200 ms; `wreck:split` to `sfx_wreck_split`; `swarm:roundClear` to `sfx_round_clear`; champion and boss entrance (`swarm:bossIntro`, swarmJuice.js:405/463, the event both use) to `sfx_champion_arrive`; the player's own `entity:killed` to `sfx_death_sting`. Round start already has a line: no second voice. Music ducks 4 dB for 250 ms under the wallop through the existing duck contribution, not a new one. Priority class `hero` (cuePriorityBus.js) for wallop, snap and death so the kill-confirm layer never squelches them.
- **Build:**
  1. Extend `src/audio/feelVerbCues.js` (created by `tk-cast-sound`) with the rows above; every row names its recipe, or SILENT with a reason.
  2. Register the added events in the same one subscriber list in `combatVerbCues.js`.
  3. Test `test/feel-verb-cues-silent-fill.test.mjs`: each event maps to exactly one voice per cause, a razor beat never plays the wallop, nothing double-fires with `sfx.killConfirmed`.
- **Files:** src/audio/feelVerbCues.js, src/audio/combatVerbCues.js, test/feel-verb-cues-silent-fill.test.mjs (new). **Lane:** screens (audio presentation is filed under the screens lane; no sim file is touched)
- **Deletes:** Nothing; priority routing is owned by audio-save.aud-cue-table.
- **Done means on:** Play any Swarm round: kills, splits, tumbles, throws, round clear and death all sound. Lands switched on, no flag.
- **Check:** node --test test/feel-verb-cues-silent-fill.test.mjs test/combat-verb-cues*.test.mjs
- **Budget:** 55
- **Seat:** lane
- **Depends on:** fh2-feel-verbs-hero-sound-recipes, fh2-feel-verbs-tk-cast-sound, fh2-feel-verbs-hero-beat-world-stop, fh2-feel-verbs-wreck-split-chunks, fh2-feel-swarm-curve-07
- **Wave:** 4
