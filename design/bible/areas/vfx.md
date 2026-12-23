# Effects

### VFX-01 What is an effect for?

**Decision.** The thing that was hit is the effect: a bent plate, a lost light, a spin. Glow is allowed only as a source: a cut edge, a hot shell, an engine. With every particle deleted the fight must still make sense. Then: see the force, follow the consequence, get the solid world back.

**Why.** Effects explain. They do not decorate.

**Check.** Delete particles in a test. A viewer can still tell who hit whom.

**Now.** Partly — `docs/visual-assets/VFX_TECHNIQUE_STANDARD.md` holds the second half.

**Picture.** No

### VFX-02 What does the Rope look like?

**Decision.** 1.5 to 2.5 pixels at 1080p. Blue #6FC3FF at rest to red #FF4A38 near its limit (start), with fine motes running along it toward the load. Drawn under the ships. It lights nothing. Same stuff as the pointer.

**Why.** The line explains the lump. It must never be the subject.

**Check.** One still at 160 and one at 300. The line is there and you looked at the ball.

**Now.** Partly — the thin line is live at about 4 pixels (383b8ea8c9).

**Picture.** Yes: P1

### VFX-03 How do powers look?

**Decision.** Each is one clockwork motion, violet, and nothing else in the world is violet. Pull ratchets in by teeth. Shove is one hammer stroke. Pin is a stamp. The bomb is a watch ticking faster. The Plow is a scoop on rails. Telekinesis is a held breath: the box is ruled in light and the world goes quiet inside it. No filled discs, no rings.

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

**Decision.** Baked volume flipbooks lit by the room, short-lived, thinner than you think. Smoke never covers a threat. Fire belongs to Darts, furnaces and bosses.

**Why.** A fight in fog is not a harder fight, only a worse one.

**Check.** Fire behind a red shot: the shot wins.

**Now.** Partly — volume motion data is live in `src/render/combat/gas/`.

**Picture.** No
