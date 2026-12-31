# Guns and powers

### WPN-01 What are guns for?

**Decision.** A gun is satisfying in its own right. It can also open plates, spoil an attack, push a hazard or leave wrecks where you want them. Sometimes the interesting choice is when to stop shooting.

**Why.** Imagine firing two shots into a leaking engine and saving the last hit for when it reaches the pack. The pilot just made a fuse.

**Check.** Gun-only, power-only and Rope-heavy runs all clear round 10.

**Now.** Partly — endless fire with push is live, `src/data/weapons.js`. No heat for the player (owner ruling).

**Picture.** No

### WPN-02 How strong is the starting gun?

**Decision.** Pulse: 10 damage, 7.5 a second, range 320, speed 480. A Wasp dies in two hits. Autocannon 16 at 4 a second with heavy kick. Concussion 5 at 1.5 a second, and it throws ships.

**Why.** Two hits lets you garden the pack: one here, one there, then swing.

**Check.** Two hits on a Wasp, 0.13 s apart, at its body and not at a point in front of it.

**Now.** Partly — gun numbers are live in `src/data/weapons.js`. Row CONTENT-R-REFVID-02-STARTER-GUNS is open.

**Picture.** No

### WPN-03 How many kinds of gun?

**Decision.** Eight useful starting points. Pulse picks, Autocannon and its Hose hold a stream, Concussion knocks, Needle threads a line, Arc jumps between bodies, Flame lingers, Boom and missiles clear a cluster, Bank bounces round corners. A new gun earns its place by changing how you play. Old gun IDs keep loading.

**Why.** Seventy names with eight feelings makes picking dull.

**Check.** Eyes closed, name the gun from half a second of sound. Muted, name it from the target's motion.

**Now.** Partly — all eight verbs exist among many near copies, `src/data/weapons.js`, `src/data/special500/`. Rows PLAY-R-ARSENAL-HOSE and its neighbours open.

**Picture.** Yes: P5

### WPN-04 What does a bullet hit look like?

**Decision.** The struck edge warms for two frames, the ship flinches for 50 ms along the shot, two sparks leave along the path, one short sound says which gun and what surface. A light ship dies in pieces that keep their paint. A real kick ends in a silhouette by 0.25 s, never a puff.

**Why.** If guns feel dead, a player gives them no second chance in the opening minute.

**Check.** Hide health and numbers. A viewer can tell a hit, a deflection and a kill.

**Now.** Partly — `src/render/vfx/weaponImpactVfx.js`, cd1e1a6b80. Rows FX-HIT-WEIGHT, FX-HIT-SIDE-FLASH and FX-DAMAGE-SHOWS open.

**Picture.** Yes: P5

### WPN-05 How do I tell my shots from theirs?

**Decision.** Yours are cool and pale with a slim body, in every branch. Theirs are hot, heavier and slower, never thinner than two screen pixels, and drawn over fire and smoke. Violet is a power, blue is the line.

**Why.** In a fight of eighty you have a quarter second to know what to dodge.

**Check.** Greyscale the frame. Shape alone still separates them.

**Now.** Partly — a pixel floor for bolts is live in `src/render/weapons/pixelFloor.js`. Rows FX-R-REFVID-03-SHOT-PRESENTATION and FX-DAMAGE-SHOWS open.

**Picture.** Yes: P5

### WPN-06 What is telekinesis?

**Decision.** The world slows to 3 % and you throw what is inside a box. Right mouse opens, drag draws, second drag aims, let go throws every body as its own weight. 250 ms in, 90 ms out. 4 boxes, 6 at most by cards. Back in 8 s, down to 4 s. Unspent boxes shut. A Launch Clamp in the box needs Shove or a bomb first.

**Why.** The second teachable miracle, and the game's fallback pitch if the swing fails.

**Check.** Box three Wasps through three more. Box your own wreck back.

**Now.** Built — `src/data/telekinesis.js`.

**Picture.** Yes: P6

### WPN-07 Pull, Shove, Pin?

**Decision.** Pull reaches 520, gathers a radius of 190, 6 s. Shove hits within 170 of the bow, radius 170, 5 s, harder when close. Pin sticks a ship for 4 s, or leaves a post for 30 s that the Rope can use. All go where the pointer or lock is, not only straight ahead.

**Why.** Verbs you play with, not buttons you empty.

**Check.** Pin a leader, swing round the post, shove through the gap.

**Now.** Partly — the timings are live in `src/data/swarmFeelProfile.js` and `src/data/fields.js`. Aiming all three at the pointer was not confirmed.

**Picture.** Yes: P6

### WPN-08 What is the bomb worth?

**Decision.** Press Bomb to stick it to the target, press again to detonate. The standard charge deals 120 damage through 90 WU and falls to zero at 130. Push starts at 2,400 and falls with distance. It can be carried and knocked before it blows.

**Why.** Attaching it early lets the player choose where the pack will be when it blows.

**Check.** Stick it in a clump. Something heavy moves, and you are glad you spent the key.

**Now.** `charge_standard` in `src/data/impulseCharges.js` and the live sticky charge in `src/systems/impulseCharges.js` own this.

**Picture.** Yes: P6

### WPN-09 What is the Plow?

**Decision.** A swept bow, 260 deep, that gathers up to 25 loose bodies, none heavier than 2,500. It pushes living ships aside. Letting go adds 340 along your nose. The scoop must not jitter, eat the pilot or vacuum the room.

**Why.** Turn the edge of a rock bed into a moving wall. The player should be able to see where the heavy front will strike, what it will miss and which way to follow it through. The first loose rock matters as much as the last. At a mining site the same sweep clears a tow lane without destroying the ore.

**Check.** Put the same patrol across the same bed. Release square on, too early and at a glancing angle. The square hit should carry into the second rank and leave a gap the tug can use. The early wave passes ahead. The glancing hit turns the edge of the patrol. If all three look like shrapnel, inspect capture, launch spacing and contact before increasing damage. Then repeat alongside a working tow.

**Now.** The field and capture rules exist in `src/data/fields.js` and `src/systems/plow.js`. SIM-PLOW-CLEARS-A-LANE owns the physical result.

**Picture.** No

### WPN-10 Do powers combine?

**Decision.** Try an ordinary interaction first. A gravity well draws ships together. A fire trail burns things crossing it. Drag one through the other and the pilot has made a furnace. Both properties also have uses on their own.

**Why.** Someone who understands both objects can invent the combination. A special reward for a named pair is a separate bet.

**Check.** Change which tool moved, who moved it or the order they met. Can the pilot predict the difference?

**Now.** `HAZARD_TOTEM_COMBOS` in `src/data/hazardTotems.js` specifies two pairs. The furnace above is an experiment. Check which objects can actually meet before adding a pairing.

**Picture.** Yes: P6

### WPN-11 Where does the Arc Coil live?

**Decision.** On the short way round, about 62 t, first met in round 6. Rope it like anything else. It has six physical signs and one job: electricity to the nearest metal.

**Why.** A lure that is an object beats a menu of lures.

**Check.** Steal the shield battery's guard by dragging the coil past it.

**Now.** `src/systems/hazardTotems.js` delays the opening coil until round six. Check the staged Foundry separately.

**Picture.** Yes: P8

### WPN-12 What are hazard totems?

**Decision.** A power you can move. The [owner's examples](../../overhaul/00_RULINGS.md#current-direction--31-december-2026) suggest several ways to make line length, damage and timing matter.

**Why.** A short line could keep a shield over your hull. A long one could keep you outside a rupturing engine's fire while its shock wave still throws you clear. The useful length depends on your plan.

**Check.** Try the same hot object lying loose, dragged through pursuers and released across their path. Can the pilot see where heat remains? If a shot and a collision both dent it, does the earlier hit matter when the second one lands?

**One comparison.** In a straight pass by three drones, half a second of extra trail reached two on an early release and three on a later one. A full extra second reached all three at every tested release time. Both missed on a wide pass. That formation suggests a question for play. How much help leaves a reason to learn the timing?

**Now.** `src/data/hazardTotems.js` places arc, fire, gravity, heat, radiation and shield hazards across different arenas. `updateFire` in `src/systems/hazardTotems.js` adds trail points while latched. On release the old trail lingers and the pot returns to intermittent pulses. A rupturing engine, a well that grows stronger with its catch and a healing tow are possibilities to try.

**Picture.** Yes: P6

### WPN-13 Can I use the enemy's shots?

**Decision.** Any slow body is a body: rockets, mines and clamps can be roped, boxed or shoved back. A seeker flies at 240, turns less than you, dies to two hits, lasts 6 s and can be banked into its owner.

**Why.** Everything they throw is a gift. That is the pitch again.

**Check.** Rope a rocket and let it go into the one who fired it.

**Now.** Partly — mines, clamps and rockets are bodies. Rows SIM-SEEKERS-ANSWERED, FX-MISSILE-COMES-HOME and FX-SEEKER-INBOUND-TONE open.

**Picture.** No

### WPN-14 What happens to the big old weapon catalog?

**Decision.** Keep only what gives a new decision with an ordinary body. The old 500-item set is stock to pick from: if a Swarm player never meets an item, it is not content and does not load. Move saved copies to the nearest of the eight verbs. No balance work on unused ones.

**Why.** A thousand weapons nobody meets cost loading, checks and taste.

**Check.** Every card and shop gun on the ordinary route is on one page.

**Now.** Not built — no row yet; belongs with STRUCT-CUT-DOORLESS-MODES.

**Picture.** No

### WPN-15 What does a rack of four guns do?

**Decision.** In Swarm, four seats fire together on one button. Slots have roles: nose, wings, tail. A bought gun fills an empty seat and never throws one away without asking. Merge two of the same into the next rank.

**Why.** Buying should add a voice to the chord.

**Check.** Four guns fired together sound like four.

**Now.** Partly — four mounts and merging are live. Asking before replacement is part of PLAY-SHOP-IN-A-FIGHT.

**Picture.** No

### WPN-16 How does firing feel on my own ship?

**Decision.** The barrel kicks back for 2 to 4 frames, the muzzle lights the plate it sits on, and heavy guns push the ship a little. A card that adds a barrel adds a barrel you can see.

**Why.** You hold that button for half the game.

**Check.** A ship at level 12 looks nothing like a ship at level 1.

**Now.** Partly — a real push is live for the Concussion cannon, `src/data/weapons.js`. Row FX-LOAD-SHOWS open.

**Picture.** Yes: P5

### WPN-17 Do shots hit everyone?

**Decision.** Yes. Everything can hit everything. An enemy's shot that kills another enemy is yours if it was aimed at you.

**Why.** The best pilots make the pack do the work.

**Check.** Stand so that a Lancer's line runs through its own pack.

**Now.** Partly — thrown, rammed and towed kills count as yours, `docs/systems/combat.md`. Enemy fire on enemies was not checked.

**Picture.** No

### WPN-18 What does each power do for the haul?

**Decision.** Pull brings the pack into reach. Shove clears what is too close to swing at. Pin holds one still for the throw. Plow gathers wrecks into a pile to sweep up. The bomb rides in with it. Telekinesis is the other way to throw it: the world nearly stops and you draw the line.

**Why.** Six tools round one idea, instead of six games.

**Check.** Present one ordinary problem with several solutions. A pilot can free a lane with a shove, pin the lead across its own formation or sweep the loose rock through it. Ask why they chose their tool and when they would choose another. If the answer is always the gun, inspect setup cost, aim and the consequence of a miss. Never require pressing every key.

**Now.** See `test/haul-tools.test.mjs` for held and released loads. A boxed outer wreck moves the whole haul.

**Picture.** Yes: P6
