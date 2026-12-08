# fh2-feel-verbs-boss-kill-moment: The boss going down is the biggest beat of the first hour

- **Player gets:** When the first boss dies the fight stops for a heartbeat, time drags for half a second, a huge stencilled "<NAME> DOWN" slams onto the screen and a low horn rolls under a wallop. It is clearly bigger than any heavy kill.
- **Feel / skill / environment:** Feel: the climax of minute 10 to 15, a fighting-game K.O. Skill: the word names what you beat and how (thrown mass, plough, gun), so a master sees their own authorship. Environment: the room you used to win is still on screen, held in the slow.
- **Design call:** The first-hour board's headline is a screen of power against crazy bosses; `bossBreak` is one of four hero stops, so the boss gets MORE on top, not a different system. On `swarm:bossDown` (swarmJuice.js:782, payload `{ name, wave }`): (1) the normal hero stop (60 ms, from `hero:beat`); (2) the `boss` row in `timeBeats.js`: scale 0.35, hold 600 ms wall, ease out 150 ms, full-effects only; (3) a stencilled word "<NAME> DOWN" 1.6 s, twice the size of kill words, through the stencil word renderer from `impact-chain-table`, second line the cause ("THROWN MASS", "PLOUGHED", "GUNS") when the killing blow's cause is known, else none; (4) `sfx_boss_down` (wallop layered with a descending four-note horn, 900 ms, from `hero-sound-recipes`), music ducks 4 dB for 600 ms through the existing duck contribution. No camera zoom (field-of-view beats stay reserved for the player's own acts, HARMONY-FIX 5). Bosses are from `fh2-feel-swarm-curve-24-space-boss-hulls`; this job reads only the event.
- **Build:**
  1. Add the `boss` row to `src/render/timeBeats.js` and a `swarm:bossDown` subscriber (gated by `beatEffectsAllowed`).
  2. Add the word call in the swarm juice HUD word path and the sound row in the feel cues (event to `sfx_boss_down`).
  3. Test `test/boss-kill-moment.test.mjs`: one beat per boss, word text, no request in reduced effects.
- **Files:** src/render/timeBeats.js, src/ui/swarmJuiceHud.js, src/audio/feelVerbCues.js, test/boss-kill-moment.test.mjs (new). **Lane:** screens (the render file touched is only a three-line table row and subscriber in timeBeats.js)
- **Deletes:** Nothing.
- **Done means on:** Kill the first boss in Swarm. Lands switched on, no flag.
- **Check:** node --test test/boss-kill-moment.test.mjs; node scripts/ui-bench.mjs --shot=swarm-juice (open the PNG)
- **Budget:** 50
- **Seat:** lane
- **Depends on:** fh2-feel-verbs-time-beats-presentation, fh2-feel-verbs-impact-chain-table, fh2-feel-verbs-hero-sound-recipes, fh2-feel-verbs-death-beat
- **Wave:** 6
