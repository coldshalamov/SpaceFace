# Impact: stops, slows, numbers and debris

### JUICE-01 In what order do we fix a weak hit?

**Decision.** Motion of the thing that was hit, then sound, then a pause, then debris, then light. Never start with light.

**Why.** Glow on a hit that did not move anything reads as a lie.

**Check.** Turn off particles and bloom. The hit still convinces.

**Now.** Partly — the order is a rule for reviews. Row FX-HIT-WEIGHT carries the first two.

**Picture.** No

### JUICE-02 When does the world stop?

**Decision.** Only for a burst that hits with three or more aboard, a boss losing a part, and a boss's death. 60 ms at most, never twice within 0.8 s. Input is kept, F still works. An ordinary kill, a first kill, a crit and a card pick stop nothing.

**Why.** Three rare stops are punctuation. Thirty are a stutter.

**Check.** Count stops in round 8. No more than you had bursts.

**Now.** Partly — stops are live on older triggers and on a haul's burst that hits. SIM-HAUL-PILES-IN open.

**Picture.** No

### JUICE-03 When does time slow?

**Decision.** For telekinesis (WPN-06), for the last moment of a boss (0.35 speed for 0.45 s, back over 0.18 s), and the small crowd slow-down in JUICE-04. Never on F, never on a kill streak.

**Why.** Slow time at the moment of letting go takes the release out of your hands.

**Check.** Let go with eyes shut and listen. Nothing sags.

**Now.** Partly — telekinesis is live. Row FX-LAST-KILL-BEAT open.

**Picture.** No

### JUICE-04 Does a crowd slow the game?

**Decision.** A little, and only when the picture is full. With fourteen or more hostiles within 420 the world runs at 0.88, eased over 0.44 s, until ten are left. It is the clock alone: no grey, no muffled sound, no flash. Those belong to Telekinesis.

**Why.** The owner asked for it "when there's a lot of things on the screen". It was switched on by any three hostiles within 900, so nearly every second of every fight ran slow, half grey and with the top of the sound cut off.

**Check.** Two flights of round 6, one of each, not told which.

**Now.** Built — `src/core/flightPacing.js`, numbers in `src/data/paceCrowd.js`.

**Picture.** No

### JUICE-05 Are there damage numbers?

**Decision.** Off by default. Short white hit pips stay on. The option stays in Settings, and nobody is asked.

**Why.** The number is not the hit. Thirty of them hide it.

**Check.** Freeze a round-8 frame. Only ships, wrecks and shots are in the middle.

**Now.** Partly — `damageNumbers: true` in `src/core/defaultSettings.js`. Pips are live.

**Picture.** No

### JUICE-06 What words appear in a fight?

**Decision.** The four haul words (ROPE-19), "Full set.", a round's name, and a warning. Kill-streak names, trick receipts and cause words leave the glass and go to the charge sheet.

**Why.** If everything is an announcement, the lump is not.

**Check.** One word on screen at a time through a whole round.

**Now.** Not built — streak and cause words are live in `src/data/swarmJuice.js`. Rows PLAY-TRICK-RECEIPT and FX-PIT-GLASS-TRIM touch them.

**Picture.** No

### JUICE-07 What does a stick feel like?

**Decision.** Five things inside 90 ms: the ship snaps to its seat, two plates bend, a few chips fly, one crunch with a ratchet tooth, a 25 ms tick in the hand. No light bigger than the ship. Each tooth is a step up the room's scale. At the cap it is a flat stop.

**Why.** This happens a hundred times a run. It has to stay good.

**Check.** Listen to six in a row, blind. Count them.

**Now.** Partly — a white flash, sparks and a black mark on the deck at each slam. Rows FX-WRECK-SLAM-IS-SEEN and FX-HAUL-SOUND open.

**Picture.** Yes: P2

### JUICE-08 What does a burst feel like?

**Decision.** A stop of 60 ms, then hulls leave first, each with its own spin, then dust, then one orange light on the walls for 0.25 s. Everything else on screen drops to small for 0.4 s. The band falls away but the bass (MUS-02). The biggest burst is a heap of ships flying, not a ball of fire.

**Why.** The payoff is the thing you built coming apart usefully.

**Check.** Count hulls in one still 0.2 s after contact.

**Now.** Partly — the ships fly, with sparks all round and one light over the deck and the hulls: blue-white for 0.35 s, not orange. Row FX-BAND-DROPS-OUT open.

**Picture.** Yes: P3

### JUICE-09 How does my ship show effort?

**Decision.** It leans and never lies about where it is: up to 25 degrees in a turn, up to 6 of drag toward the load. The drum strains, the engine note drops. On letting go it springs back in 0.2 s. No wobble while still.

**Why.** Weight reaches the player through their own hull first.

**Check.** Freeze three frames of a swing. Tell which way the load pulls without seeing it.

**Now.** Not built — rows FX-SHIP-BODY-LANGUAGE and FX-STRAIN-TELL open.

**Picture.** No

### JUICE-10 What does a miss get?

**Decision.** The line's hum stops, the lump drifts, and the room is quiet for a breath. No word, no buzzer, no comment. You can chase it.

**Why.** Silence is more honest than a joke, and it makes the next hit louder.

**Check.** Players mutter at a miss. They do not blame the game.

**Now.** Not built — follows SIM-HAUL-LET-GO.

**Picture.** No

### JUICE-11 How are flashes kept safe?

**Decision.** For everyone: never more than three full-screen changes in any second, no red flash over a quarter of the picture, one budget shared by every effect. Calm picture lowers it again.

**Why.** It costs nothing and it protects people.

**Check.** Film the worst burst and count.

**Now.** Not built — row FX-FLASH-BUDGET open.

**Picture.** No

### JUICE-12 How does a run of breaks build?

**Decision.** Each ship broken by the same thrown haul within a second (start) of the last sounds one step higher in the room's key, eight steps at most. It starts over when the haul drops below break speed.

**Why.** A pass becomes a rising phrase, and no two are the same tune.

**Check.** Eyes closed, count the ships.

**Now.** Not built — belongs in FX-HAUL-SOUND.

**Picture.** No
