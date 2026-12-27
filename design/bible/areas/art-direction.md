# Art direction

## Flight, December 26

At rest, give the eye time to adjust to the dark. At speed, a pilot should be able to
follow a thrown ship by its mass, the light on its edges and the trail of what broke off.
The exuberance belongs to the moment of release. When the light dies the damage is still there.

| Place | First impression | What to look for on the move |
|---|---|---|
| Helios | A freight shift beneath a broken orbital ring | Cool pools cross the moving freight cars. A low amber sun slips behind the station on a bank. The ring dwarfs the harbour. |
| Foundry | Hot work in a vast cold hall | Look under the grates for the moving heat. Steel catches a travelling reflection. The safety stencil and an irreverent sprayed face can share a crate. |
| Cryo | A shipping lane frozen over a convoy | A slow violet pulse travels the torn keels. In the split cathedral, a failing lamp reveals a cracked treatment pod and a stained drain. In chase, fly under its ribs. Overhead, read the clear passage between them. |
| Sedna | A signal answering from inside a silhouette too large to read | An electric point marks the heart of a broken, thorned arc. Let the rest disappear into gas. Leave room to fly out of its shadow. |

Use the two cameras to tell different parts of the same story. Chase belongs to the pilot.
Let the lamps find surfaces in the dark and the eye travel beyond the bow. Keep a compact
instrument sight. Overhead gives the alien its own hand. The point answers the mouse on this
frame. Only its filaments and grains drift. A lock pulls some of them into a faceted red seal
under an enemy, grey clasps on a load or blue crescents on a friend. The remaining grains stay
with the hand. Honour Adventure's first encounter with the companion and preserve existing
controller, touch, remap and aim behaviour.

For a new sector, choose the scale cue, the material near the pilot and the incident that left
its mark. In a derelict a broken lamp can pick out bent ribs, an empty restraint or a dried
stain where a crew could have been. Leave the next bay silent. In a working yard, a repair,
a ridiculous instruction on dangerous equipment or a passing shift can land the joke. Save
the iridescence and impossible symmetries for contact with the alien.

Judge the actual player view while accelerating, turning, locking, throwing and returning to
quiet. The same object should make sense from the roof and from a few metres behind the bell.
Check a reduced-motion or reduced-flash view before relying on a bright transient to tell the story.
See [effects](vfx.md) and the [source and material guide](../../../docs/visual-assets/LOOK.md).

### ART-01 What is the style?

**Decision.** A gig in a scrapyard at three in the morning. Human machines carry weight, layered plating, dents and repairs made by somebody without the right part. Officials stencil rules and someone sprays an answer. The alien answers with light, a sharp silhouette and uncanny repeated geometry. Use a gear where it turns something. Keep brass and steam rare.

**Why.** The little blue thing under your hand can move a ship ten times your size. Make the difference between them worth looking at.

**Check.** Cover the logo. A stranger still says which game.

**Now.** Partly — the painted rooms and posters follow it (bd4a0cddc6). Rooms in flight are part-way.

**Picture.** Yes: P8

### ART-02 How bright is neon?

**Decision.** Keep the standing lights tight and legible. A thruster can burn in a continuous annulus. Let one release or heavy collision flare white, throw light onto nearby objects and break into coloured filaments. Make the return to darkness quick enough to see the next threat.

**Why.** Bright means important. If the floor glows, nothing is.

**Check.** Blur the frame. You see yourself, the threat and the ball.

**Now.** The engine, lock and pressure front each have their own geometry and share the scene's bloom.

**Picture.** Yes: P1

### ART-03 How do I tell me, them, wreckage and floor apart?

**Decision.** Let the player read by its silhouette, warm edge and blue exhaust. Keep the deck quieter than the action. Hostile paint and direction of attack must read before a lock. A wreck keeps its paint but loses its working lights. A surviving deadlight points to a particular breach. Separate a blue work lamp, a friend and the companion by shape, movement and location.

**Why.** A colour-blind player and a tired one use the same cue.

**Check.** Greyscale still at 200. Four groups.

**Now.** Blue-grey roof light and orange heat share the Foundry. The pilot carries a warm rake and cold bow reflectors.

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

**Decision.** Gameplay images come from the game. Original generated paintings can serve as material maps and distant backgrounds, with their sources recorded in the [art library](../../../art/masters/prompts.json). Review them on the model in play. Keep the separate commissioning and disclosure decisions for the capsule, title, Swarm door, ledge, sheet and card posters.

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

**Decision.** Use [the night shift](../pictures/foundry-night-shift.webp) for the Foundry. Keep the floor dark, worn and quiet. Heat gathers below the grate, rubbed edges pick up the light and the Rope pulls taut toward the swarm's grip. Use the local setting to choose the light and scale in the next room.

**Why.** The door shows a furnace hall. The fight must not be a grey box.

**Check.** Real frame beside the picture, then both at 320 pixels wide.

**Now.** Being built, rows FX-FOUNDRY-NIGHT-SHIFT and FX-ROPE-ONE-TAUT-LINE.

**Picture.** Yes: foundry-night-shift
