# Controls

### CTRL-01 Keyboard and mouse?

**Decision.** W and S thrust, A and D turn, Shift boosts, Space rolls and X stops. Aim the blue pointer with the mouse. Left fires. F catches or releases. The wheel reels a held line and Ctrl+wheel zooms. Tab picks an enemy. Shift+Tab picks an object. Hold Q for other actions.

Both the number row and keypad cast 1 Pull, 2 Shove, 3 Pin, 4 Bomb and 5 Plow. On a mouse with thumb buttons, pull back with the rear button and shove forward with the front one. Rebinding a key gives the new action priority.

A gun lock, a catch and a power can each point at a different body. Tab keeps the gun on the ship. F takes the body at the pointer. Pin can stake a rock in the gun’s lead path without taking the lock. When a ship leaves scanner range, a track can pass to a hostile already under the pointer. With empty space there, the guns come back to your hand.

The contact panel pairs range with TOW, TUG or ANCHOR for the selected body. Once the line takes a load, read the cable. The flight mark stays clear of key prompts and throw grades. The first job teaches F and a failed catch can explain why.

Right-drag a box around the things you want. Click where to throw them. A group gets one push from its centre toward the click and keeps its spread. Left-drag anywhere to set the direction yourself. The impulse leaves the bodies free to carry speed, collide and miss.

**Why.** Keep a hand on the turn and boost through a power cast. The pointer is the nanobots, independent of the nose.

**Check.** Fly left while sweeping fire right. Pull a pack together, catch the engine and shove without leaving the turn. Try a click from an off-centre box, then drag across the screen in the opposite direction.

**Now.** [Bindings](../../../src/data/inputBindingLabels.js), [input](../../../src/systems/input.js) and [throw](../../../src/systems/telekinesis.js). The short flight prompts show one key. Controls lists alternatives.

**Picture.** No

### CTRL-02 How do I dodge?

**Decision.** Space, one press. A roll toward the turn key you hold, otherwise away from the pointer, tie left. 0.45 s long, 1.2 hull widths (14 at least, 30 at most), safe from 0.10 to 0.35 s, 1.2 s before the next. It breaks missile locks and the Rope stays on. Delete the keyboard double tap. Shift gives speed only. Space never skips a radio line in flight.

**Why.** A panic move must be one press, and must never fire by accident in a turning fight.

**Check.** Hits at 0.08, 0.20 and 0.37 s: hurt, safe, hurt. Nobody rolls by mistake in ten minutes.

**Now.** Yes — Space and RB (`_sampleRoll` in `src/systems/input.js`, the safe window in `combat.js`).

**Picture.** No

### CTRL-03 What does a pad do?

**Decision.** Left stick thrust, right stick aim. RT fire, LT Rope, **RB roll**, **left-stick click boost** (stays on until the stick centres, a second click or an empty tank). A Pull, B Shove, X Pin, Y Bomb. LB alone opens a telekinesis box when it comes up, RT throws, LB again cancels. LB+X Plow. R3 view, D-up use, D-down wheel, D-left mine, D-right full stop. Cargo moves to the wheel. A quick double flick still rolls. A player's own bindings win. PLAY-BREAK-ROLL owns the roll and boost defaults.

**Why.** The sheet says a dodge is one press. Rope, gun, roll and boost never take a thumb off a stick. There are no public players to retrain.

**Check.** The pad stranger swings a haul of three and rolls once without being told twice.

**Now.** Partly — `src/systems/gamepad.js` has the roll, boost, full stop and cargo as above. LB is still the Plow; row PLAY-PAD-TELEKINESIS open.

**Picture.** No

### CTRL-04 Does the right stick turn the ship or move the pointer?

**Decision.** The left hand flies the tug. The right hand aims the alien independently in both views. On a pad, right-stick direction and deflection place the sight relative to the ship. Keep linked turning as a selectable preset and honour existing bindings. A free pointer must never drag the hull around. Provide the same separation on touch.

**Why.** A pilot needs to be able to fly away from a threat while aiming back at it. The living sight is the second character.

**Check.** Orbit left with a load, fire right, mark another ship, switch view mid-turn and release. The nose, selected target and actual aim can all differ. Compare the icon, the world point used by the gun and the first legal grab. Check the same move after rebinding.

**Now.** Partly implemented. Check `twinstick` in `src/systems/gamepad.js` and the flight input resolver before changing defaults. PLAY-INDEPENDENT-AIM must preserve old profiles.

**Picture.** No

### CTRL-05 Touch?

**Decision.** Landscape, two thumbs. The left thumb flies, a sideways swipe rolls. The right thumb aims and fires past a third of its travel. A large Rope button and a visible roll button sit within reach. Two more tools at most on screen, chosen by the round, the rest on an arc. Box drag, second drag aims, lift throws. Losing a touch stops thrust and fire, never the Rope. Phones play the free ten rounds.

**Why.** A friend taps a link on a phone. That is the audience.

**Check.** Ten rounds on a real phone.

**Now.** Partly — touch flight and a telekinesis key are live (0edd3a5f68). The rest is not.

**Picture.** Yes: P18

### CTRL-06 How much aim help is there?

**Decision.** Guns bend toward the lead point within 4 degrees on a mouse and 9 on a pad or thumb (start). The Rope gets only ROPE-03. A haul gets none.

**Why.** A haul that curves toward its victim is the one lie that would break the game.

**Check.** Let go deliberately wide. It misses.

**Now.** Partly — gun assist is live at full strength (`targetAssistStrength`). The two angles are not.

**Picture.** No

### CTRL-07 How does targeting work?

**Decision.** A hover shows a candidate. F takes the marked body. Tab commits the guns to an enemy. These can be three different ships. Point at a roped enemy to lead its swing when there is no other lock. Keep the pointer free to pin another body or shoot into the space ahead of it. With no hand or stick aiming, the guns can follow the catch.

**Why.** Towing a ship is useful while shooting something else. An automatic handoff across the screen can spoil a planned shot.

**Check.** Tow A, lock B, Pin C. Track B with fire held, then deliberately sweep past it to fire into space. The nose, blue pointer and tow stay under independent control.

**Now.** [Gun choice](../../../src/combat/autoTargetMode.js) and [pointer travel](../../../src/ui/pointerLeash.js). Start with one eighth of the short side, at least 80 CSS pixels, to pull off a lock. Following the mark costs no travel. Compare slow and quick sweeps at the same distance before changing the threshold.

**Picture.** Yes: P4

### CTRL-08 What does the pad feel like in the hands?

**Decision.** A 25 ms tick when a ship sticks. A 65 ms hollow knock when some tear off. A low pull that rises with line stress. Nothing at the moment you let go. One 180 ms hit when it lands.

**Why.** The hands go empty first. That gap is the release.

**Check.** Eyes closed, name each one.

**Now.** Not built — row FX-HAUL-IN-THE-HANDS open.

**Picture.** No

### CTRL-09 What if I change device or unplug it?

**Decision.** The last device used picks the key pictures, within one frame. Unplugging a pad pauses and drops held buttons. A fresh press resumes. One action never fires twice from two devices. Every rebind conflict offers a swap, and one key always gets back to defaults.

**Why.** A pad dying mid-fight is a real evening.

**Check.** Unplug while boosting at a press machine.

**Now.** Partly — prompts follow the device, `src/data/inputBindingLabels.js`. Pausing on unplug was not confirmed in `src/systems/gamepad.js`; no row yet.

**Picture.** No

### CTRL-10 Can it be played with one device alone?

**Decision.** Explore single-device layouts. The keypad already mirrors the five powers, so a keyboard pointer would need a separate layout. Keep thrust, turn, fire and a quick way out of a lock within reach.

**Why.** Some hands need it, and it costs little once every action has a name.

**Check.** Remove the mouse. Box loose metal and throw it through a gap.

**Now.** Partly — pad reach is wide, `docs/CONTROLS.md`. The keyboard pointer and the mouse-only layout have no row yet.

**Picture.** No

### CTRL-11 How fast must it answer?

**Decision.** Press to picture within 50 ms for nineteen presses in twenty and 75 ms for ninety-nine in a hundred. When that fights frame rate, it wins.

**Why.** Late release is no release.

**Check.** Film a finger and the screen at 240 frames a second, once per release candidate.

**Now.** Not built — on 21 December the picture was 85 to 101 ms old at the slow end ([engine target](../engine-target.md)).

**Picture.** No
