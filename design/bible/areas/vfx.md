# Effects

See [Flight, December 26](art-direction.md#flight-december-26) for how the combat effects belong to the world.

### VFX-01 What is an effect for?

**Decision.** Begin with what happened. The hull rolls, a lamp goes out, a plate buckles. Exaggerate the instant of contact with a white core, a pressure front that travels in the flight plane and a spray along the impact seam. Let heavy pieces carry on in the direction of travel as the light drops. Reserve the largest response for a hard-earned hit.

**Why.** The player should feel the hit, then have room to line up the next one.

**Check.** Delete particles in a test. A viewer can still tell who hit whom.

**Now.** Partly — `docs/visual-assets/VFX_TECHNIQUE_STANDARD.md` holds the second half.

**Picture.** No

### VFX-02 What does the Rope look like?

**Decision.** Blue under normal load, moving toward red as the Rope strains. Two luminous talons close at the grip. Keep a clear centre line through the swing. Let go and the swarm can chase the load, a cyan front can open out across the deck, and the light falls off with it.

**Why.** Both ends of the Rope tell you who has the weight.

**Check.** One still at 160 and one at 300. The line is there and you looked at the ball.

**Now.** Partly — the thin line is live at about 4 pixels (383b8ea8c9).

**Picture.** Yes: P1

### VFX-03 How do powers look?

**Decision.** The companion channels cold cyan, white and electric blue through filaments and repeating facets. Distinguish verbs by motion. Pull coils inward. Shove drives a front out. Pin converges and holds. The bomb ticks faster, then the expanding ring follows the actual sweep. The Plow gathers material at the bow. Telekinesis quiets the scene inside the selection. Save violet for an uncanny accent such as the growth in the wrecks under Cryo.

**Why.** Six shapes you can tell apart with the colour removed.

**Check.** Six silent one-second clips. A new player names what each did.

**Now.** Partly — all six have looks, `docs/systems/powers.md`. Row FX-VERB-SOUNDS-WHOLE open. The motions above are the target when each is next touched.

**Picture.** Yes: P6

### VFX-04 How much at once?

**Decision.** One effect may be big, three may be medium, the rest are small. A big one makes the others smaller for 0.4 s. Your ship and any threat winding up are never covered.

**Why.** Attention is the budget that runs out first.

**Check.** Freeze the busiest second of round 9 and find yourself in half a second.

**Now.** Not built — nothing owns loudness; no row yet. It belongs in the one particle system of VFX-06 (PR #1364).

**Picture.** Yes: P1

### VFX-05 How does damage show?

**Decision.** On the thing itself: scorch at 70 % of hull, smoke at 40 %, flame and a dead lamp at 15 %. A shield is a brief skin where it was struck, not a bubble. On death lights go out in one frame, paint stays, one heavy piece keeps its shape. Embers cool on the deck.

**Why.** No bars needed over thirty ships.

**Check.** Pick the weakest of five Reavers by eye.

**Now.** Partly — wrecks keep paint and lights (600efa1b0c, 5716c1299f). Rows FX-DAMAGE-SHOWS, -SCORCH and -EMBER open.

**Picture.** Yes: P14

### VFX-06 How are effects built?

**Decision.** One particle system that runs on the graphics card, one trail system, one decal system, one debris pool, about twelve shared effect materials. A new effect is a row of data. PR #1364 has the right design and now conflicts with master: port its approach, look at it in a real fight, land it, and delete the five older engines in the same change. Split `src/render/vfx.js` after that, not before.

**Why.** Five engines cost five times and never agree on how loud to be.

**Check.** Count the systems that own particles. One.

**Now.** Not built — PR #1364 is open. Row STRUCT-SPLIT-VFX open.

**Picture.** No

### VFX-07 How are fire, smoke and gas done?

**Decision.** A human warhead burns its own fuel. Send hot sparks back off the plate, then let an amber fireball roll into dark soot. An ion hit leaves white-blue needles and no smoke. If it ruptures a tank, the tank can burn. Show the distinction even when both fire in the same room.

**Why.** A fight in fog is not a harder fight, only a worse one.

**Check.** Fire behind a red shot: the shot wins.

**Now.** Partly — volume motion data is live in `src/render/combat/gas/`.

**Picture.** No
