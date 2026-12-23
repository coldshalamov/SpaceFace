# Art direction

### ART-01 What is the style?

**Decision.** A gig in a scrapyard at three in the morning. Heavy black machines with bright moving parts. Warm lamps in cold metal. Repairs made by somebody without the right part. Officials stencil rules, and someone sprays an answer. Gears and escapements where another game would put circuits. Not steampunk, not fantasy, not chrome and purple, not rain and katakana.

**Why.** Neon clockwork, lived in, is ours. Neon alone is everyone's.

**Check.** Cover the logo. A stranger still says which game.

**Now.** Partly — the painted rooms and posters follow it (bd4a0cddc6). Rooms in flight are part-way.

**Picture.** Yes: P8

### ART-02 How bright is neon?

**Decision.** Small, broken and moving, like teeth catching light along a mechanism. Never a tube round a shape. No more than 5 % of a frame is above three-quarter brightness, except in a burst.

**Why.** Bright means important. If the floor glows, nothing is.

**Check.** Blur the frame. You see yourself, the threat and the ball.

**Now.** Partly — bloom starts at 1.0 in `src/core/defaultSettings.js`. No check on the 5 %; no row yet.

**Picture.** Yes: P1

### ART-03 How do I tell me, them, wreckage and floor apart?

**Decision.** By lightness first (start): floor 15 to 30 %, enemies 10 to 20 % with an edge at 70 % or more, wreckage 30 to 45 % with full paint and no lamps, you at 70 to 85 %. You are the only cool bright thing in any room.

**Why.** A colour-blind player and a tired one use the same cue.

**Check.** Greyscale still at 200. Four groups.

**Now.** Not built — rows FX-SHIPS-READ-ON-THE-DECK, FX-FOUNDRY-STEEL-NOT-BLUE and FX-FOUNDRY-TWO-COLOUR-LIGHT open.

**Picture.** Yes: P1

### ART-04 Shadows?

**Decision.** A soft contact shadow under every body, on every preset. One real shadow from the room's key light, cast by ships and the ball only, on Balanced and above, if the frame stays inside budget. If it does not fit, contact shadows alone.

**Why.** The ball's shadow sweeping over a pack is worth paying for. Half a shadow is not.

**Check.** Ships sit on the deck instead of floating over it.

**Now.** Partly — contact shadows are live, `shadows` is off in `src/core/defaultSettings.js`.

**Picture.** Yes: P1

### ART-05 Tone and bloom?

**Decision.** Neutral tone curve, so paint and ink stay the colour we mixed. Bloom strength 0.40, threshold 1.0, so only real lights bloom.

**Why.** A filmic curve greys out stencil amber.

**Check.** Put the poster beside the room. The amber matches.

**Now.** Built — neutral curve in `src/render/renderer.js`, bloom in `src/core/defaultSettings.js`.

**Picture.** No

### ART-06 How does everything move?

**Decision.** Cock, hold, drop, stamp, settle. A long wait, a short stroke. Easing that floats is wrong. Ratchets climb in steps and presses fall in three frames.

**Why.** Motion is the cheapest identity we have.

**Check.** Watch any door, press or card. You could clap to it.

**Now.** Partly — the Hitch drum (3d01fb8620) and the press (373534f630) move this way.

**Picture.** No

### ART-07 Who makes the pictures?

**Decision.** Generated pictures are for agreeing on a look before work starts. What a buyer sees on the store page and in the first ten minutes is rendered from our own models or made by a named human printmaker: about ten pictures (capsule, title, Swarm door, ledge, sheet, five card posters). The rest may ship as they are, and the page says so plainly.

**Why.** Trust in the picture carries over to the game.

**Check.** Every shipped picture has a line in the licence list.

**Now.** Partly — painted rooms and posters are live. Rows DIRECT-HUMAN-HANDS and GATE-AI-DISCLOSURE open.

**Picture.** No

### ART-08 What must be painted out?

**Decision.** Steam pipes in `save-hall.webp` and `pit-bay.webp`. Any reflection, rivet or plate that does nothing. Any letter that is not our stencil.

**Why.** Pipes are the one thing that turns clockwork into steampunk.

**Check.** Walk through every painted room once.

**Now.** Not built — both are in `assets/ui/generated/places/`. No row yet.

**Picture.** No

### ART-09 What is the smiley?

**Decision.** **Owner's call.** Build until answered: finish the redraw in the open row. Recommended: a face made of a gear. A notched circle, one eye a rivet hole, the other a struck X, a mouth sprayed too fast with one drip, one tooth missing. Eight moods. It must read at 16 pixels.

**Why.** Today's face sits close to a famous band's. Ours should be impossible without a machine.

**Check.** Black on white at 16 pixels, next to three known smileys.

**Now.** Not built — rows FX-SMILEY-OWN-FACE and FX-OWN-FACE-IN open.

**Picture.** Yes: P23

### ART-10 What about photographs, posters and paint?

**Decision.** One ink, one black, bare steel. Stencil for official words, spray for answers, scratches for tallies. Card posters are drawn from our own ship models. Paint tells you who owned it.

**Why.** A limited press looks like a decision.

**Check.** Any poster can be described in one ink and one noun.

**Now.** Partly — rooms and card posters landed (bd4a0cddc6). Rows FX-PUNK-PIT-TALLY and FX-PUNK-DECAL-ATLAS open.

**Picture.** Yes: P13

### ART-11 What does a fight look like?

**Decision.** Like [this picture](../pictures/foundry-night-shift.webp). The open floor is dark, worn and quiet. Heat, brass and wear gather at the machines, and fire sits below things, never painted on top. Your ship is the one pale thing. Enemies are dark with one hot edge. The Rope is a thin taut line. Every other place gets its own picture before it gets its own art, with its own colour and its own floor.

**Why.** The door shows a furnace hall. The fight must not be a grey box.

**Check.** Real frame beside the picture, then both at 320 pixels wide.

**Now.** Being built, rows FX-FOUNDRY-NIGHT-SHIFT and FX-ROPE-ONE-TAUT-LINE.

**Picture.** Yes: foundry-night-shift
