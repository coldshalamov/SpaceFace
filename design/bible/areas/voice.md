# Voices and words

### VOX-01 Who speaks in the Pit?

**Decision.** The freight stays silent. The ordinary round title gives one tactic. At contact Kiln can make one short remark, then leave room for the fight. A warning takes priority. The first lesson and the boss have their own introductions. When the player turns arcade effects off, the radio carries the tactic in place of the remark.

**Why.** A game that never stops talking is muted by run three.

**Check.** Play five runs with words on. You did not turn them off.

**Now.** The [voice arbiter](../../../src/ui/voiceArbiter.js) settles priority. Check [the title and the radio](../../../test/round-voice.test.mjs) together. On a cleared floor the pilot can read the next champion's tell three rounds ahead, while a quiet Kiln keeps her promise. The five-run listening check is still a player decision.

**Picture.** No

### VOX-02 What does Kiln sound like?

**Decision.** A woman of about sixty, low, unhurried, amused, always counting something. "Darling" once a run. Never raises her voice, never explains, never cheers. Until a person records her she is text with a microphone click. One session, about 150 lines.

**Why.** She is the landlord, not the coach.

**Check.** Read her lines in a flat voice. They still work.

**Now.** The [line bank](../../../src/data/kilnLines.js) and [round remarks](../../../src/data/swarmJuice.js) are text. Recording remains a separate decision.

**Picture.** Yes: P15

### VOX-03 How does the freight react?

**Decision.** The pilots on a haul are silent. No speech strip, complaint timer or radio squawk. A thruster sputters uselessly against the pull. A running light swings past upside down and comes round again. Keep any joke behind the trajectory and the warning.

**Why.** The owner dropped the talking freight on 22 December. The funny part is recognising the ship you were fighting a moment ago.

**Check.** Mute the game. Can you follow one recognizable hull into the haul and back out of the burst? Unmute. The warning and the line taking weight should still be clear.

**Now.** Names and existing identity art can stay. They do not require a chatter system.

**Picture.** Yes, P2.

### VOX-04 What may never be said?

**Decision.** Nothing about winning. Nothing about keys. Nothing stronger than "bloody". No joke about real groups or a real death. Nobody begs. Nobody praises you.

**Why.** Tone breaks faster than code.

**Check.** One person reads the whole bank aloud before sale.

**Now.** Partly — word rules are in `build_map.md`.

**Picture.** No

### VOX-05 Which words does the game use?

**Decision.** Rope, haul, ship, wreck, crate, Scrap, let go, burst, breath, round, run. Never "core", "member", "entity", "combo", "loadout", "Massline" or "Line". Nobody sees a code name. The first ten rounds are "the free ten rounds", never the storefront's word.

**Why.** A plain word is a design decision.

**Check.** Search every shown string for the banned list.

**Now.** Partly — row STRUCT-ONE-NAME open.

**Picture.** No

### VOX-06 Do machines read lines aloud?

**Decision.** No. Synthetic speech is off and deleted before anything is public. Silence until a human records it.

**Why.** One robot line makes the whole room cheap.

**Check.** No speech in a build with no recordings.

**Now.** Not built — row STRUCT-NO-ROBOT-VOICE open. Machine speech is still in `src/ui/calloutVoice.js`.

**Picture.** No

### VOX-07 How do radio and barks behave in Adventure?

**Decision.** One speaker at a time, tied to a thing you can see, seven words or fewer in flight. A warning interrupts, a joke never does. A line you have heard does not come back that evening. Thirty-seven speakers need thirty-seven wants, not catchphrases.

**Why.** The radio should be a place, not a feed.

**Check.** Ten minutes of flight: every line was about something near you.

**Now.** Partly — `src/systems/barkDirector.js`. Rows CONTENT-47A-RADIO-PLAIN and CONTENT-CAST-TABLE-VOICES open.

**Picture.** No
