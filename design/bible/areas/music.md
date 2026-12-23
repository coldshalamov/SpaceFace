# Music

### MUS-01 Who is the band?

**Decision.** Three or four people who broke into a clock factory and play what they found: anvil kick, brake-drum snare, chain hat, fuzz bass, guitar through a tin radio. The clock underneath is exact. The people are not. Real players if it can be paid for (see [the owner's list](../README.md)).

**Why.** The machine is steady and the humans aren't. That is the game in one sound.

**Check.** Eight bars with no picture. Someone says "punk" and "machine".

**Now.** Built, played by arithmetic rather than people: `src/audio/bandKit.js`, `src/audio/band.js`. Real players stay on the owner's list.

**Picture.** No

### MUS-02 What does the haul do to it?

**Decision.** Nothing aboard: the clock and the room. One: bass. Two: its answer. Three: the kick. Four: the backbeat, on a hung girder. Five: the fuzz opens. Six: guitar. Seven: a second pattern in metal. Eight: the full riff an octave deep, after a fill. Each comes in on the next beat and leaves on the bar. On a burst that hits, everything stops: half a second of nothing, then the bass alone for two bars (3.4 s at 140). On a miss nothing stops. Boss and warning cues outrank it.

**Why.** Greed, in your ears. You start the band.

**Check.** Eyes shut, say how many are aboard, near enough.

**Now.** Built: `arrange()` and `drop()` in `src/audio/band.js`. The drums also come in as a round runs out, under a ratchet that climbs. Not yet heard by the owner.

**Picture.** No

### MUS-03 Which key and speed is each place?

**Decision.** Foundry A Phrygian, 140, 4/4. Lagrange A Mixolydian, 96, 12/8. Cryo A Lydian, 168, 3/4. Helios A Dorian, 92. Ceres F sharp Aeolian, 76. Tethys C Mixolydian, 116, shuffled. Every ratchet, wall ring and pickup uses the place's scale.

**Why.** The fight plays along without trying to be a rhythm game.

**Check.** Twenty sticks in a row sound like a tune by accident, never a wrong note.

**Now.** Built: `src/data/scoreSheet.js`. The other sectors play the Helios tune in their own key and scale.

**Picture.** No

### MUS-04 How does a run end in music?

**Decision.** Death: the power is cut mid-note. The door: the band carries on behind it as it closes. Thirty: they finish the song, once, with everyone in.

**Why.** Three endings nobody has to read.

**Check.** Three clips, no picture. Which was which?

**Now.** Built: a death cuts the power mid-note and one plate falls; walk out and the players leave on the bar behind a closing wall; win round thirty and everyone lands together, plays the song out for ten seconds and ends it on a roll and one last stroke (`finish()` in `src/audio/band.js`).

**Picture.** No

### MUS-05 And in Adventure?

**Decision.** Music plays about 40 % of the time (start). Calm is harmony and one lead, a dock is that lead through a wall, danger brings in drums. Drums always mean trouble.

**Why.** Rest makes a melody worth hearing.

**Check.** Drums start. The player looks round.

**Now.** Built: `arrange()` in `src/audio/band.js`. Not yet heard on a long flight.

**Picture.** No

### MUS-06 Can a streamer use it?

**Decision.** Yes. Every note is ours to license, and a switch turns off anything that is not. The store page says so.

**Why.** One muted video is a lost evening for somebody who liked us.

**Check.** Upload a full run privately. No claim.

**Now.** Partly — the score is made in-house, `src/data/credits.js`. The licence list is PROD-06.

**Picture.** No
