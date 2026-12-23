# Sound

### SND-01 Which five sounds matter most?

**Decision.** The stick, the burst, the line (hum, strain, cut), the catch, the starting gun. Each is a real recording of real metal and gets a week and a human ear. The rest may be made in software until after the sale.

**Why.** These five are heard ten thousand times.

**Check.** Blind, a stranger tells all five apart and says which was biggest.

**Now.** Not built — row FX-RECORDED-HITS plans the recordings. Synthesised versions are live in `src/audio/synth.js`.

**Picture.** No

### SND-02 What does the stick sound like?

**Decision.** Three parts within 90 ms: a low thud pitched by the ship's size, a crump of thin plate, one ratchet tooth. The tooth climbs the room's scale with the count and falls flat at the cap. Five versions of each part, never the same twice. At most one clank in 80 ms.

**Why.** You should be able to count your haul with your eyes on the pack.

**Check.** Eyes shut, three, five, eight.

**Now.** Partly — each wreck is one struck plate, 6% lower and a little louder than the last, at most one in 80 ms (`src/data/haulAudio.js`, FX-HAUL-SOUND). It falls with the count where this page has a tooth climb. The thud by size, the tooth and the five versions are not built.

**Picture.** No

### SND-03 What wins when everything is loud?

**Decision.** Threats, your hero sounds, your gun, impacts by size, the freight, the band, the room. 32 voices, 6 of a kind (start). Thirty Wasps firing is one sound with a direction.

**Why.** If everything speaks, the warning is lost.

**Check.** Round 9, eyes shut: say where the danger is.

**Now.** Partly — priorities are live in `src/audio/voiceBudget.js`. Mix levels landed in 0d6304f660.

**Picture.** No

### SND-04 Where is it silent?

**Decision.** Between letting go and the first impact: the hum is cut and nothing replaces it. After a miss. Before a boss. In the first second of a deep place. For two bars after a big burst everything but the bass.

**Why.** Silence is the wind-up.

**Check.** Listen to a burst with the picture off. You lean in.

**Now.** Not built — rows FX-HAUL-SOUND and FX-BAND-DROPS-OUT open.

**Picture.** No

### SND-05 How loud?

**Decision.** −18 LUFS over a run, −1 dBTP at most, music 8 to 10 dB under a fight. A burst of eight is the loudest thing in the game and at most 9 dB above its round (start). Default sliders give this mix.

**Why.** Nobody should reach for the volume.

**Check.** Measure one ordinary run.

**Now.** Partly — mix buses are set (0d6304f660). A human listen is open: FX-MIX-LISTEN.

**Picture.** No

### SND-06 What do bodies sound like?

**Decision.** Material and size, not weapon names: thin plate, thick plate, rock, ice, glass, wire. Bigger is lower and later. The room answers a big hit after its own delay.

**Why.** Sound tells you what you are holding.

**Check.** Drop six things. Name them.

**Now.** Partly — surface families are live in `src/audio/`. Row FX-ROOM-SOUND-IDENTITY open.

**Picture.** No

### SND-07 How big may sound files be?

**Decision.** 20 MB shipped. 96 kbit for effects, 128 for music. Masters live outside the repository. Nothing decodes for the first time in a fight.

**Why.** It is a browser game too.

**Check.** Read the package's audio folder.

**Now.** Not built — about 135 MB of sound is in `assets/audio/`. No row yet.

**Picture.** No
