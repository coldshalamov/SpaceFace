# Voices and words

### VOX-01 Who speaks in the Pit?

**Decision.** Kiln and the freight. Nobody else. Kiln opens a round with one line and says one line about a deed, in the breath after. The freight says at most one thing each six seconds. Never two at once, never over a warning. One owner decides who speaks.

**Why.** A game that never stops talking is muted by run three.

**Check.** Play five runs with words on. You did not turn them off.

**Now.** Partly — one voice centre landed (bff8e7e4f0). Rows STRUCT-ONE-VOICE and CONTENT-ROUND-VOICE open.

**Picture.** No

### VOX-02 What does Kiln sound like?

**Decision.** A woman of about sixty, low, unhurried, amused, always counting something. "Darling" once a run. Never raises her voice, never explains, never cheers. Until a person records her she is text with a microphone click. One session, about 150 lines.

**Why.** She is the landlord, not the coach.

**Check.** Read her lines in a flat voice. They still work.

**Now.** Partly — text is live. Rows CONTENT-KILN-LINE-BANK and DIRECT-KILN-RECORDING open.

**Picture.** Yes: P15

### VOX-03 How does the freight talk?

**Decision.** **Owner's call.** Build until answered: as already ruled, they talk. Small text by the lump, seven words at most, through a wordless bad-radio squawk in five moods. The joke is good manners: "Sorry, is this your elbow?" Recommended instead: silent. They wave, hold on, put a hand over an eye, and the store line two becomes "Then let go."

**Why.** Silent jokes need no reading during a fight, no translation, and get funnier the more you have. Talking gives them names to tell friends.

**Check.** Two 20-second clips of the same haul. Which one did you send on?

**Now.** Partly — names landed (62648ee701). Rows PLAY-FREIGHT-TALKS and FX-FREIGHT-SQUAWK open.

**Picture.** Yes: P2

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
