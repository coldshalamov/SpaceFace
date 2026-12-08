# fh2-feel-verbs-tk-cast-sound: The telekinesis throw is heard

- **Player gets:** Right mouse, box, catch and the release finally make sound: the throw has a heavy whoosh-snap and a ping per caught body.
- **Feel / skill / environment:** Feel: a held breath, then a snap. Skill: the throw sound is pitched by total caught mass, so a big clean haul sounds bigger than one drone. Environment: none; the sound confirms the room is about to move.
- **Design call:** `telekinesis:cast` (src/systems/telekinesis.js:327, payload `{ thrown, tick, dir }`) has no audio listener, and `telekinesis:enter/end/refused` have none either (dossier 06 weak 2). Advisor call 1: "telekinesis:cast is wired first". Existing recipes only, no new samples, so this is a pure subscriber with no sim touch: cast = `sfx_tether_twang` layered with `sfx_bomb_concussion_shove`, pitched down by rate = 2^(-n/12) where n = min(4, log2(total caught mass / first body mass)) semitones, applied through the cue rate argument the way `remoteEnginePlaybackRate` (`src/audio/hitVoice.js:86`) feeds a playback rate, mass from the same snapshot `massAwareSound.js` uses; catch ping = `sfx_tether_latch_lock` at -6 dB, one per caught body, max 6 per cast, 30 ms apart; refusal (recharging, payload `{ reason: 'recharging' }`, telekinesis.js:155) uses `REFUSAL_VOICE`; cancel = `telekinesis:end` with `reason === 'cancel'` (telekinesis.js:279, so confirm the string the Backspace path emits against the tk-sim seat's current stuck-freeze fix before pinning it) = `sfx_undock_release` at -9 dB. Visual twins already exist: the box, the brackets, the release collapse. A new audio subscriber carries no sim risk, so it stays in the first wave.
- **Build:**
  1. Add `src/audio/feelVerbCues.js`: a pure `registerFeelVerbCues(bus, host)` subscribing to `telekinesis:cast`, `telekinesis:refused`, `telekinesis:end`.
  2. Register it from the one place `combatVerbCues.js` binds its rows (line ~541) so there is one subscriber list; add the event names to `PLAYER_ACTION_CUES` so the "every emit names a recipe or SILENT" test stays green.
  3. Honour `VERB_CUE_OWNED_BY` (no second voice on the same emit) and the `hitVoice.js` rule of one layer per 40 ms.
  4. Test `test/feel-verb-cues-telekinesis.test.mjs`: fake bus, cast with 3 ids gives one cast voice plus three pings, pitch rate monotone in mass, refusal maps to the deny voice, cancel maps to the release voice.
- **Files:** src/audio/feelVerbCues.js (new), src/audio/combatVerbCues.js, test/feel-verb-cues-telekinesis.test.mjs (new). **Lane:** screens (audio presentation is filed under the screens lane)
- **Deletes:** Nothing; fills a silent verb.
- **Done means on:** Right mouse in Swarm round 1, drag a box, release: a throw sound plays. Lands switched on, no flag.
- **Check:** node --test test/feel-verb-cues-telekinesis.test.mjs
- **Budget:** 25
- **Seat:** lane
- **Depends on:** none
- **Wave:** 1
