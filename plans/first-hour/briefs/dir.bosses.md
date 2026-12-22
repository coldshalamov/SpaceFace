# Boss sheets · five run bosses and three room champions

> **22 December 2026.** The world pages call the Forge Regent the Furnace, the Tidal Engine the Tide and the Manifold Warden the Boiler. They are the same three fights. Round 30 ends on the Regent in the Foundry, the Tidal Engine in Lagrange and the Warden in Cryo. [Foundry](../../../design/overhaul/world/blocks/foundry.md), [Lagrange](../../../design/overhaul/world/blocks/lagrange.md) and [Cryo](../../../design/overhaul/world/blocks/cryo.md) say how each fight uses its room.

> **21 December 2026.** The numbers, words and order in [the hit game](dir.hit-game.md) win over this sheet. The Iron Maw eats hauls and the Corsair Wing is caught on one Rope (its section 5); B1 and B4 below give the staging, the job rows give the rules.

**What the player gets.** Every boss is a working machine with a job. The pilot takes it apart with its own
parts, in three stages that each ask for a different idea. You could describe each fight to a friend in one
sentence, and no two of the eight sound, move or ask for the same thing.

**Files it touches.** `src/data/encounters/capital-boss/*.js` (the scores), `src/data/encounters/capital-boss.js`,
`src/data/swarmBossTricks.js`, `src/systems/swarmBossTricks.js`, `src/data/arenaBossIdentities.js`,
`src/data/swarmMode.js`, `src/systems/capitalBossEncounters.js`, `src/systems/capitalBossRuntime.js`,
`src/data/swarmJuice.js`, the new spoils pair `src/data/swarmSpoils.js` and `src/systems/swarmSpoils.js`,
`src/audio/ironKrakenAudio.js`, `src/audio/feelVerbCues.js`, `src/data/audioRecipes.js`,
`src/data/wholeShipVisualIdentity.js` and `tools/blender/forge/ships/`.

**Check in play.** Foundry round 5, then rounds 10, 15, 20, 25 and 30, then Lagrange and Cryo round 5. In each
fight, read every attack before it lands without help. Win each stage with a different idea. Kill the boss
and play the next round with its spoil.

Designed by DIRECT-BOSS-SHEETS, 20 December 2026. Recipes: fight recipe 6 (boss), 7 (player gun, for the
spoils), 10 (Kiln line); world recipe 9 (sound cue) and 10 (music). Owner rulings and `build_map.md` win over
anything here. Round words (Open, Turn, Clear, flourish) and boss-round casts stay as the round sheets wrote
them (`dir.rounds-foundry.md`, `dir.rounds-lagrange.md`, `dir.rounds-cryo.md`). This sheet owns phases, tells,
weak points, spoils, figures, death and the room's part.

---

## Part A · Rules every fight keeps

### A1. What a sheet fixes

| Field | Rule |
|---|---|
| Billing | Kiln's poster line. It is painted on the entrance plate and read, never spoken. 8 words or fewer. Kiln speaks the round's Open line after the plate clears (2 s), so the two never overlap. |
| Silhouette | One shape a stranger could draw after one look, sized against the pilot (pilot = a 28 to 32 WU hull, radius 14 to 16). |
| Stages | Three, at the score's own act thresholds. Each stage turns the boss's own attack into the pilot's ammunition in a **new** way. No stage is only more hull. Every stage gives the Rope something to grab. |
| Attacks | Every attack has a floor shape (the capital telegraph already paints it), a body cue on the model and a sound, for at least 1.5 s of locked tell. The contract test (`test/capital-boss-score-contract.test.mjs`) holds a score beat to at least 90 locked ticks (`tellTicks - trackTicks`) and at most 60 active ticks. Every attack can be thrown back (T), blocked with a held body (B, SIM-HELD-BODY-BLOCKS) or rolled past (R, PLAY-BREAK-ROLL). |
| Answer word | The act `callout`: what the bar says while that stage's window is open. 3 words or fewer, sentence case, verbs from the glossary. |
| Weak point | A physical act, never "shoot the glowing bit". |
| Spoil | The boss's signature, scaled for the pilot, for the next round only. It arms on that round's first tick, shows as one lit fitting on the hull and one glass line, and burns out with a puff at that round's clear. It never persists and never reaches Adventure. |
| Figure | Four notes as semitones from the root. It plays on arrival and plays upside down (each interval negated) as the boss dies. Run bosses play on struck metal in every room, because the figure belongs to the boss. Champions play on their room's lead (Foundry struck metal, Lagrange bowed tone, Cryo glass). |
| Death | The hull comes apart along named seams into ropeable pieces. No piece list is longer than 8 pieces, and nothing is added to the scrap fountain except on the Maw. |
| The room | What the room's machines do during the fight. Rooms never add bodies to a boss round beyond the round sheet's cast. |
| Kiln | Two event lines per boss, each said once per fight, 8 words or fewer, dry. The round's Clear line covers the death. Bosses never speak in Swarm: their score barks, intros and wing barks stay silent there (three voices only, `build_map.md`). |

### A2. Calls and their tradeoffs

- **Readability over pressure.** Every tell is at least 1.5 s locked, even where a shorter tell would make a
  harder fight. A boss is hard because its stages ask for new ideas, not because the pilot could not see it coming.
- **Bosses do not bring crowds.** The round sheets fix every boss round's chaff (18 to 30 bodies). Chaff in a
  boss round is ammunition, not pressure. No stage spawns extra hostiles; the Maw's existing food Wasp (one every
  6 s while fewer than two throwables lie within 500 WU) stays as the only top-up rule. Tradeoff: a boss round
  looks quieter than a stream round at round 25. That is the point; the boss is the event.
- **Frame budget on an Intel-graphics laptop.** A fight owns at most 8 live bodies of its own at a time (hook,
  globs, shards, pieces). The death pieces reuse the fracture admission (`reserveFracture`) and seam glow reuses the
  hull-split light. No new particle system, no screen shake (ruling R10), and no time stop longer than the 60 ms
  hero beat. FX-LAST-KILL-BEAT's slowed presentation is the only hold.
- **Spoils are deliberately too strong.** One round of power the pilot did not earn by grinding is a story they
  tell. It never stacks, never saves and never carries into Adventure, so it cannot inflate the run.
- **Novelty is saved.** The first boss (Iron Maw, about minute 6) teaches one rule: things thrown into the jaw
  hurt it. The bigger reveals wait: the hook that grabs you comes at round 20, the Anvil walks at round 25, and
  the Regent's crown leaves its furnace only at round 30.
- **Variety.** Each fight differs in rhythm and in what it asks the pilot to do. The house look is a family
  resemblance: stencil, rivets and neon on every hull, never one palette for all eight.

| Boss | Rhythm | What it asks of the pilot |
|---|---|---|
| Iron Maw | two heavy beats, broadside then broadside | feed it |
| Tidal Engine | a slow swell: in, slack, out | let go at the right moment |
| Manifold Warden | a breath: hiss, then frost | carry cold, then carry heat |
| Corsair Wing | fast syncopation | catch one of five |
| Mirrorjaw Foreman | call and response | bank it |
| The Yardmaster | a shift schedule, metronome | hijack his tool |
| The Anvil | slow smith strikes | anchor on it, then lead it |
| The Forge Regent | three movements, each faster | everything you learned |

One disagreement, building on the call anyway: the packet puts the five run bosses on rounds 10 to 30 and the
champions on round 5 "in each room". The round sheets already settled this (each room runs thirty rounds; round 5
is the room's champion and rounds 10 to 30 are the run bosses in every room), and this sheet follows them.

---

## Part B · The room champions (round 5)

### B1. Iron Maw · the Foundry

- **Billing:** "It eats. You cater."
- **Silhouette:** the existing `iron_maw.glb`: a blunt furnace-fronted dreadnought, 2 pilot-lengths long, its jaw
  a slot of glowing firebox (`ironMawFirebox.js`), broadside batteries along both flanks. The Swarm body is
  `dreadnought_boss` (`src/data/enemies.js:232`): 2,000 t, radius 60.
- **The room:** the furnace sits behind the Maw's jaw (round sheet); the bridge crane's billet drops every 20 s
  as on any round; the gallery lamps drop a third for the fight.

| Stage (hull) | Name · answer word | What happens | How its attack becomes ammunition |
|---|---|---|---|
| I (100 to 68 %) | The Bearing · "Feed the jaw" | Port and starboard broadsides on separate tells, a sounding shot, a stern vent. | Each broadside throws three spent shell cases (20 t) into the wedge it just fired into (`slugs`, exists). The jaw stays open 5 s after a broadside: rope a shell case and throw it in. Jam a broadside's seam with the offcut (CONTENT-R-MAIN-EVENT-MAW). |
| II (68 to 30 %) | The Inhale · "Feed the stream" | New. The Maw inhales: everything loose in front of it is drawn toward the jaw. | The inhale aims your throw for you. Anything you throw or rope into the cone is pulled in and bites at the open rate; a live Dart is the best meal (`liveDart` bite 0.25). What the room feeds it on its own (chaff, its own food) is eaten for no damage, as the credit rule already says. |
| III (30 to 0 %) | The Last Bearing · "Bait the lunge" | Port and starboard fire on separate short tells; the Keelbreaker lunge (560 WU) comes often. | Its own weight is the weapon: bait the lunge into the press or a pillar and the Maw is stunned 4 s with the jaw open (exists). Throw ballast in. |

**The inhale (new beat `inhale`).** Tell 120 ticks (track 0): the jaw cranks fully open, the firebox goes from
orange to white, and a rising draught sound climbs an octave. The floor paints a 60-degree cone (half-angle 0.52
rad) out to 420 WU ahead of the jaw. Active 60 ticks, then the pull runs on for 150 ticks after the beat fires:
every loose body and hostile ship of 120 t or less inside the cone is accelerated toward the mouth centre at 160
WU/s² (the pilot at 25 % of that, 40 WU/s², so full thrust always escapes). While the pull runs the jaw counts as
open. The beat's own damage is only the mouth: `sector(0, 0.52, 30, 120)` with `packet({ thermal: 10 })`.
Answers: R (thrust out of the cone), T (throw into it).

| Attack | Floor shape | Body cue | Sound | Locked tell | Answer |
|---|---|---|---|---|---|
| Sounding shot | narrow port wedge, 255 WU | one port gun lamp lights | single rangefinder ping | 2.5 s | R |
| Port / starboard battery | side wedge, 285 WU | the battery's six lamps light bow to stern | two low iron bells, then the gun crank | 2.2 s | B, R |
| Stern vent | stern wedge, 190 WU | stern grille glows red | steam rising | 1.9 s | R |
| Keelbreaker | 560 WU lane | engines flare white | engine roar building | 2.0 s | R |
| Crossing fire | both side wedges | both batteries light together | both bells at once | 2.5 s | B, R |
| Inhale | 60-degree cone, 420 WU | jaw opens wide, firebox white | draught rising an octave | 2.0 s | R, T |

- **Weak point:** the jaw. Feed it its own Dart.
- **Spoil · The Jaw.** A jaw on the pilot's nose. Hostile ships of 40 t or less that touch a cone 110 WU ahead of
  the nose (half-angle 0.61 rad) while the pilot closes on them at 60 WU/s or more are swallowed, up to 3 stored
  (three teeth lamps on the nose, one lit per stored ship). Each stored ship replaces the next gun shot with a slug:
  a 40 t body at 460 WU/s along the aim that kills any non-boss hull of 200 or less on contact, keeps going through
  the first kill and dies on the second contact or after 2.5 s. Glass: "Maw's jaw. Ram the small ones."
- **Figure:** 0, 0, −5, −12. Two hammer blows on the root, down a fourth, down to the octave. Long, long, short,
  held. Falling: 0, 0, +5, +12.
- **Death:** unchanged: the keel splits into two 600 t halves that stay through round 6, the firebox fountains 60
  Scrap, seam fire 0.8 s.
- **Kiln:** first swallow "Seconds?" · live Dart swallowed "Spicy." (both exist). The existing third line
  "Indigestion." retires; the round's Clear line speaks at the death.

### B2. Tidal Engine · Lagrange

- **Billing:** "The tide comes in. So do you."
- **Silhouette:** the existing `tidal_engine.glb`: a thick steel ring 120 WU across (4 pilot-lengths), an open core
  cage you can see through, four spokes with running lights. The Swarm body is `dreadnought_boss` (2,000 t, radius
  60) wearing the `tidal_engine` dressing. The ring light is its tell emitter.
- **The room:** the core's well rises from strength 185 to 230 during each in-tide, drawn as the sling band
  brightening. The four mines on the 205 WU ring (`lagrangeCrucible.js` boss case) are ammunition in the pull.

| Stage (hull) | Name · answer word | What happens | How its attack becomes ammunition |
|---|---|---|---|
| I (100 to 66 %) | High Tide · "Ride the tide" | In-tide pulls everything toward the cage; the spokes sweep. | The pull is a free throw: while the in-tide runs, anything the pilot throws into the Engine strikes for three times thrown-body damage. (Cold-read 20 Dec: the Engine's collider is a solid 60 WU circle, so nothing can physically cross the cage; the tide window is the honest version of "through the hole".) Rope a heavy body outside the pull and hold, and let the tide fling rocks and mines through the hole; or ride it in on the Rope and let go on the far side. |
| II (66 to 33 %) | The Turn · "Tow the weight" | The Engine reverses its field: out-tide shove, then the in-tide restarts from the other pylon. Its counterweight breaks loose. | The counterweight (the score's `counterweight` plate, 140 t) drifts free when this stage begins. Tow it across the old axis while the Engine commits to the new one, and its own in-tide pulls the weight through its own cage. |
| III (33 to 0 %) | Undertow · "Knock it under" | The Engine loses station-keeping and drifts toward the room's throat at 20 WU/s, fighting back with thruster bursts that carry it 120 WU back out. | Its own tide brought you the rocks: every body you throw into it at 100 WU/s or more knocks it 40 WU/s along the throw for 1.5 s. Its burst's exhaust lane is the attack, and the burst's recovery is when it is closest to the throat. 60 ticks inside the throat and it is swallowed, a room kill (flourish "Turned the tide on it."). |

| Attack | Floor shape | Body cue | Sound | Locked tell | Answer |
|---|---|---|---|---|---|
| In-tide | ring 0 to 520 WU, arrows inward | ring lights chase inward | bowed tone rising a fifth | 1.6 s | R, T |
| Spoke sweep | four lanes from the centre, 300 WU | spoke lights turn red one after another | four bowed plucks | 1.6 s | B, R |
| Reversal | ring 60 to 420 WU, arrows outward | ring light flips blue-white to amber | bowed tone falling a fifth | 2.0 s | R |
| Thruster burst (stage III) | 120 WU lane behind the burst | spoke thrusters flare | low thump | 1.6 s | R |

Numbers: in-tide beat tell 96 ticks (track 0), active 30; the pull runs 360 ticks after the beat fires at 120 WU/s²
toward the core for bodies of 300 t or less within 520 WU (the pilot at 25 %, 30 WU/s²). Out-tide: 180 ticks,
everything within 420 WU shoved outward at 150 WU/s² (pilot 25 %). Score actor (the non-Swarm path): hull 760,
mass 2,000, radius 60.

- **Weak point:** the open core, read as the in-tide window: let its own tide throw a rock into it.
- **Spoil · Tide.** Each Rope release (F with a body attached) draws every loose non-ship body within 220 WU of the
  released body toward it at 180 WU/s² for 0.8 s, so a throw leads a train of rocks. Glass: "Tide's yours. Let go."
- **Figure:** 0, +7, +12, +7. Up a fifth, up to the octave, back to the fifth. Even legato half notes, a swell.
- **Death:** the ring breaks at its four spoke joints into four arc segments (110 t, radius 20 each) that leave
  on the ring's spin at 60 WU/s tangential; the core cage collapses into one 80 t lump. Blue seam light at the joints.
- **Kiln:** first core strike "Through the hole. Tidy." · first reversal "Tide's turned. Wasn't me."

### B3. Manifold Warden · Cryo

- **Billing:** "Collects heat. Doesn't give change."
- **Silhouette:** the existing `manifold_warden.glb`: a long frosted steel block 67 WU long (2.2 pilot-lengths)
  with three raised vent stacks and amber ring lights, worn by the `dreadnought_boss` body. It is the only boss that
  runs hot inside and cold outside.
- **The room:** the cold channels frost brighter during a whiteout; a collected warm wreck dims its lamps for 8 s;
  the reactor's hot plume at (1020, 640) is the room's kill.

This fight replaces the cut trick fh2-feel-swarm-curve-23b. It respects the no-gun-heat ruling: the Warden
taxes the pilot's helm through the room's cold, never the trigger.

| Stage (hull) | Name · answer word | What happens | How its attack becomes ammunition |
|---|---|---|---|
| I (100 to 66 %) | Cold Front · "Throw the frozen" | Each vent stack fires a frost fan in turn (west, middle, east). Anything in the fan, pilot and chaff alike, is Cryo-locked for 90 ticks. | Its frost makes bombs. A frozen Wasp struck past hull minus 20 shatters into six shards (`shatterFrozen`). Rope a frozen chaff ship and throw it at the Warden and it bursts on the hull. The Warden itself cannot freeze while its hot manifold is docked. |
| II (66 to 33 %) | Collection · "Steal the heat" | The Warden fires a hose at the room's loose heat manifold (70 t, hot) and reels it onto its back, and draws the heat out of the nearest warm wreck. | Rope the manifold and pull: the hose snaps when the pilot's Rope has pulled against it at full thrust for 1.0 s. Now the hot manifold is yours. The Warden is undocked and freezes in its own frost: throw the hot manifold into the frozen Warden for thermal shock (80 impulse and 12 % of its hull). |
| III (33 to 0 %) | Whiteout · "Into the heat" | All three stacks blow: the whole floor goes cold for 6 s at a time. The Warden is caught in its own whiteout: Cryo-locked, drive off, sliding. | Its whiteout moves it. Every body thrown into it at 100 WU/s or more knocks it 40 WU/s along the throw for 1.5 s: knock it into the reactor plume while it is frozen and the plume shocks it every second it stays (12 % of its hull each), a room kill. Its three stacks tear off as hot 45 t plates; a hot stack thrown at the frozen hull is shock too. |

| Attack | Floor shape | Body cue | Sound | Locked tell | Answer |
|---|---|---|---|---|---|
| Frost fan | 50-degree cone, 320 WU, from the firing stack | that stack's amber ring turns white, frost climbs it | glass whine rising | 1.8 s | R, B |
| Stack check | ring 30 to 80 WU around the hull | all three rings pulse | three glass taps | 1.6 s | R |
| Hose | 30 WU lane to the manifold | hose coupling glows amber | a pneumatic hiss, two pulses | 2.0 s | T (rope the manifold) |
| Whiteout | the whole floor tinted white, warm wrecks clear | all stacks white, room lamps flicker | a falling glass chord | 2.4 s | R (reach a warm wreck: a ship the room's thermal map, `cryoZoneAt`, calls insulated, hot or shock is spared the lock; the Warden itself is not) |

Score actor (the non-Swarm path): hull 700, mass 2,000, radius 60. Frost fan: tell 108 ticks, active 24, the fan applies `status_cryo_lock` for
90 ticks to every body in the shape at fire (`applyCryoLock`, `src/combat/cryoLock.js:29`). Whiteout: tell 144,
active 30; the cold floor lasts 360 ticks.

- **Weak point:** its warmth. Rope the hot manifold off its back, then throw it back at it frozen.
- **Spoil · Frost Stack.** Every body the pilot releases from the Rope or throws with Telekinesis is Cryo-locked
  for 180 ticks on release. When it strikes anything at 60 WU/s or more it shatters into six shards that carry its
  velocity on. Glass: "Frost stack. Thrown things shatter."
- **Figure:** 0, +1, 0, −11. A semitone shiver and back, then down a major seventh. Three staccato, one held.
- **Death:** the three stacks blow off first (hot, 45 t, radius 10, burning 4 s), then the block cracks lengthwise
  into two frozen slabs (220 t, radius 22, Cryo-locked 300 ticks, so a hard hit shatters them). Steam at the seams.
- **Kiln:** hose snapped "Debt cancelled." · thermal shock on the Warden "Hot and cold. Classic."

---

## Part C · The run bosses (rounds 10, 15, 20, 25, 30)

Each run boss plays in all three rooms. The round sheets name each room's law for the fight (Foundry crusher and
freight, Lagrange throat and sling band, Cryo ice and heat); the stages below hold everywhere and the room's law is
the last-stage kill.

### C1. Corsair Wing · round 10

- **Billing:** "Five aces. One brain between them."
- **Silhouette:** five red Corsair blades (`ashline_rig_corsair_blade.glb`, radius 18, about one pilot each) in a
  V at 60 WU spacing. Together they read as one 240 WU-wide boss. The lead ace has a sprayed smiley on its fin.
- **The room:** Foundry: the crusher's jaws grind awake at round start. Lagrange: their passes bend round the core.
  Cryo: frost slows them in the centre channel.
- **Phases** are counted in aces, not hull. The wing's bar notches sit at 0.6 (three left) and 0.2 (one left),
  from a `phases` table on the trick row.

| Stage (aces left) | Name · answer word | What happens | How its attack becomes ammunition |
|---|---|---|---|
| I (5 to 4) | The V · "Rope one" | Parallel strafing passes in formation. | Rope an ace mid-pass. The wing keeps its slots, so the roped ace drags against them; swing it through the V at 80 WU/s or more and the whole wing scatters for 4 s (exists). An ace is the bowling ball. |
| II (3 to 2) | The Ring · "Break the ring" | The survivors circle the pilot at 200 WU, noses in, firing one after another. | The ring is a target lane. Hold a body toward the ace whose turn it is (it soaks the volley), throw a rock across the ring into the next ace, or tie two aces with the Rope (a tie breaks the wing, exists). |
| III (1) | Last Ace · "Swing him home" | The last ace dives at the pilot at twice its speed along a committed lane. | His dive is the launch. Rope him mid-dive and his own speed swings him round you; let go into the crusher, the throat or the ice. |

| Attack | Floor shape | Body cue | Sound | Locked tell | Answer |
|---|---|---|---|---|---|
| Wing pass | five parallel lanes, 400 WU | five engine flares light together | a five-note whistle chord rising | 1.25 s line-up plus 0.3 s lock (exists, 75 ticks) | B, R |
| Ring volley | a 30 WU lane from the firing ace to the pilot | that ace's lamp strobes | one whistle, dropping | 1.5 s per ace turn | B, R, T |
| Last dive | 500 WU lane, 40 WU wide | wings fold, red strobe | the whistle narrows to one note | 1.0 s lock after 0.6 s track | R, T |

Ring: radius 200 WU, the aces hold 30 ticks per slot step, one ace fires every 48 ticks (the existing
`CORSAIR_WING_VOLLEY_TICKS`), the ring tightens 10 WU per full turn down to 140. Last dive: 294 WU/s, lane 500 WU.

- **Weak point:** the formation. Put one of them through the rest.
- **Spoil · Wingmen.** Two Corsair aces on the pilot's team arrive 60 WU off each flank for the round and fly the
  ordinary ally AI the call-in allies fly (they hunt what hunts the pilot), with 180 hull each. The pilot can rope
  one and throw it: a 32 t body. At round clear they are removed like call-in allies. Glass: "Two aces on loan."
  (Cold-read 20 Dec: no flank-holding or fire-when-you-fire order exists for allies, so the spoil uses the ally AI
  as it is rather than adding a second steering owner.)
- **Figure:** 0, +3, +5, +10. A sixteenth-note run up the minor pentatonic, the last note accented.
- **Death:** each ace leaves its two heavy chunks (exists, 90 to 140 t). The last ace's blade snaps at the wing root.
- **Kiln:** first scatter "Formation's a suggestion now." · two aces tied "Married. Briefly."

### C2. Mirrorjaw Foreman · round 15

- **Billing:** "Everything you send comes back."
- **Silhouette:** a hunched shift-boss hull 2 pilot-lengths long (radius 32) behind a concave chrome prow plate
  that wraps 150 degrees of its face and reflects the pilot's engine trail; a bare machinery stern with the drive
  glowing through the grilles. It needs its own model (today it is a recoloured `ship_bastion`).
- **The room:** Foundry banks: a rock off the wall reaches the stern (round law). Lagrange: a slung rock curves past
  the mirror. Cryo: a frozen rock does not reflect, it shatters.

| Stage (hull) | Name · answer word | What happens | How its attack becomes ammunition |
|---|---|---|---|
| I (100 to 68 %) | The Mirror · "Throw it, catch it" | The prow reflects every thrown body; gunfire into the prow comes back as your own gun (mirror echo). A committed pass leaves the stern open. | Throw something you want back. A body still on your Rope that hits the mirror comes back on the Rope: catch it on the swing and slam it into the stern (stern contact is three times collision damage, exists). |
| II (68 to 30 %) | The Crown Turn · "Shield your own" | Both flanks rake; the echo keeps firing your last gun back. Every reflected body of 60 t or more cracks the mirror a quarter. | Your own gun is the attack. Hold a body in front of you and the echo spends itself on it. Four cracks and the mirror shatters early. |
| III (30 to 0 %) | Mirror Off · "Carry the mirror" | The prow plate is torn away (rope-tear or the stage shed); the Foreman makes its fastest committed passes. | Its mirror is now yours. Rope the plate and hold it in the pass's lane: the Foreman's charge ends on its own mirror and takes the stern's three-times collision damage. Held, it also blocks shots like any held body (SIM-HELD-BODY-BLOCKS). |

| Attack | Floor shape | Body cue | Sound | Locked tell | Answer |
|---|---|---|---|---|---|
| Prow check | front wedge, 265 WU | prow plates flex outward | a sheet-metal wobble | 2.2 s | R |
| Mirror echo | 320 WU lane along the mirror line | jaw plates part and glow in your gun's colour | your own gun sound played backwards, swelling | 2.1 s | B, R |
| Committed pass | 560 WU lane | drive grilles flare | engine rising to a shriek | 1.8 s | R, T (stage III) |
| Stern vent | stern wedge, 200 WU | stern grilles glow | steam | 1.8 s | R |
| Crossing plate | both side wedges | flank plates lift | two metal scrapes | 2.4 s | B, R |
| Last commit | 580 WU lane | everything flares at once | shriek, then silence | 1.5 s | R, T |

Reflection: a dynamic body whose contact point lies inside the prow arc (bearing from the hull within 75 degrees
of its nose) leaves with its velocity mirrored about the contact normal at 90 % speed and deals no damage. Thrown
bodies at the stern keep the existing 3x. The mirror cracks once per reflected body of 60 t or more; at 4 cracks
the `prow_plate` sheds at once.

- **Weak point:** the bare stern. Bank a roped rock off its mirror and round your Rope into its back.
- **Spoil · Mirror Plate.** A mirror plate on the pilot's nose. The next three hostile projectiles that strike the
  nose's front arc (60 degrees each side) fly back along their incoming line at their shooter with their own damage.
  Three notches on the plate; each return pops one. Glass: "Mirror plate. Three returns."
- **Figure:** 0, +4, −4, 0. Up a major third, down through the root to its mirror, home. Short, short, short, held.
- **Death:** the mirror goes first: six shard plates (12 t, radius 8, still reflective, ropeable) fly off the prow;
  then the hull splits at the prow collar into prow (170 t, radius 20) and stern (250 t, radius 24, drive glowing).
- **Kiln:** a roped body caught after a reflection "Returned with interest." · mirror shattered "Seven years' bad luck. His."

### C3. The Yardmaster · round 20

- **Billing:** "He's union. Mind the hook."
- **Silhouette:** a gantry crane straddling the freight lane: two legs on rails 320 WU apart (ten pilot-lengths,
  drawn only), a bridge girder across them, the operator's cab and trolley hanging from the bridge (the sim body,
  radius 40, 680 t) and the hook on a 300 WU cable beneath it. Hazard chevrons, sodium lamps, "LOCAL 47" stencilled
  on the girder with a sprayed smiley over the 4. It needs its own model (today it is a `ship_colossus`).
- **The room:** both freight lanes' lights flick red at round start; he reverses the lanes; the shutters run; in
  the Foundry the crusher wakes (rounds 10, 20, 30).

| Stage (hull) | Name · answer word | What happens | How its attack becomes ammunition |
|---|---|---|---|
| I (100 to 66 %) | The Schedule · "Rope the hook" | Container volleys where the gantry faces; the hook swings across the lane and grabs the pilot. | His hook is yours to aim. Rope it mid-swing and it follows your swing; let go and it flies along the release line on its cable. If it strikes a container (or any body of 80 t or more) it clamps it, and the crane reels it home at 140 WU/s: the container hits his own cab at speed, he is derailed for 3 s and his core opens (exists, `YARDMASTER_CONTAINER_SPEED_WU_S` 90). |
| II (66 to 33 %) | The Reverse · "Turn the lane" | The lanes run backwards; the crane hammer commits a lane. | His freight is the weapon. A container from the reversed lane at 90 WU/s or more derails him (exists). |
| III (33 to 0 %) | The Last String · "Hook the freight" | He sends the last string down the lane and swings his counterweight in a ring. | Rope his hook onto the lead container of the moving string. The string drags the cab off its rail along the lane and the freight kills him: a freight kill (flourish "Delivered the Yardmaster."). |

**The hook.** A 40 t ropeable body on a 300 WU cable hung from the cab. The cable is a maximum-distance rule the
trick system applies each tick: if the hook is more than 300 WU from the cab it is pulled back to 300 and loses its
outward speed. On schedule it swings across the pilot's bearing at 220 WU/s. If it touches the pilot it clamps
for 0.8 s and then flings the pilot along its swing at 260 WU/s. Pressing the Rope key or a break roll
during the clamp breaks free at once. A clamped container on a moving string in stage III drags the cab along the
lane at the string's speed and deals 8 % of the crane's hull per second as freight contact, credited `by: 'freight'`.

| Attack | Floor shape | Body cue | Sound | Locked tell | Answer |
|---|---|---|---|---|---|
| Container volley | front wedge, 310 WU | the trolley runs out on the bridge | warning bell, twice | 2.3 s | B, R, T |
| Hook swing | 0.5 rad arc at 300 WU, across the pilot's bearing | the cable pays out; the hook's lamp turns red | ratchet clatter, then the cab horn's two-note shift call | 1.8 s | R, T |
| Lane sweep | both lanes, 620 WU | gantry lamps sweep the lane | the horn, long | 2.5 s | R |
| Crane hammer | 580 WU lane | the hook winds up to the bridge | winch whine | 1.7 s | R |
| Counterweight | ring 78 to 300 WU | the counterweight's lamps spin | rising hum | 2.5 s | R |

- **Weak point:** his own cab. Rope his hook onto a box and let his reel deliver it.
- **Spoil · The Hook.** Every 4.0 s, if a body of 80 t or more (never the pilot's own Rope target) lies within 260
  WU, a hook from the pilot's belly grabs it, carries it half a turn round the ship at radius 70 in 0.6 s and lets go
  along the pilot's aim at 340 WU/s. Glass: "His hook. Your schedule."
- **Figure:** 0, +5, 0, +5. The shift horn in fourths. Long, short, long, short.
- **Death:** the cab drops off the bridge (300 t, radius 26); the bridge girder snaps at mid-span into two 150 t
  halves (radius 24); the hook falls free (40 t, radius 9, ropeable: keep the hook). Sparks run along the rail.
- **Kiln:** hook roped "That's his hook. Was." · first derail "Off the rails. Paperwork."

### C4. The Anvil · round 25

- **Billing:** "Two thousand four hundred tonnes of no."
- **Silhouette:** a squat smith's anvil 2.5 pilot-lengths long (radius 38, 2,400 t): a horn forward, a flat face on
  top with a glowing hardy hole, moored to the deck by four chains. Riveted black iron; stencilled "DO NOT MOVE"
  with "CAN'T" sprayed over "DO NOT". It needs its own model (today it is a `ship_leviathan`).
- **The room:** Foundry: the crusher's jaws, which do not move it at the first bite. Lagrange: the core moves even
  the Anvil, slowly. Cryo: on ice it slides.

| Stage (hull) | Name · answer word | What happens | How its attack becomes ammunition |
|---|---|---|---|
| I (100 to 66 %) | The Plate · "Orbit it" | Plate volleys from the face, rivet sweeps down both flanks. Guns do 8 % (exists). | Its weight is your anchor. Rope the Anvil itself: the best anchor in the game. Orbit it on the Rope through the sweep's recovery and reach the seam on its back (the drive block, rope-tear) (fh2-main-event-anvil). |
| II (66 to 33 %) | The Edge · "Ride the shove" | The bulwark ring shoves everything in the band outward. | The shove is a free launch. Rope a rock before it fires, ride the shove out, swing back in on the Rope with the speed it gave you: the heaviest throw of the run. |
| III (33 to 0 %) | The Weight · "Walk it in" | Its moorings part one by one and it walks: it casts a chain hook past the pilot and hauls itself toward the hook. | Now it moves, so the room can kill it. The hook is a 30 t ropeable body: rope it and drag it, and the Anvil hauls toward wherever you take it, into the crusher, the throat, or across the ice into the heat. |

**Ring shove:** the bulwark ring (band 74 to 310 WU) also applies an outward 220 WU/s velocity change to every body
in the band when it fires. **Walking:** on entering stage III the four moorings part at 0, 90, 180 and 270 ticks
(a pop each). Its mass stays 2,400 t. The `chain_cast` beat throws a chain hook to a point 60 WU past the pilot; for
the next 120 ticks the Anvil hauls itself toward that point at 28 WU/s, braking to a stop on arrival. A chain the
pilot ropes during the haul moves its end with the pilot's line, so the Anvil hauls toward wherever the pilot drags
it.

| Attack | Floor shape | Body cue | Sound | Locked tell | Answer |
|---|---|---|---|---|---|
| Plate volley | front wedge, 300 WU | three barrels rise from the face, the hardy hole glows | a hammer on steel, three rings | 2.3 s | B, R |
| Rivet sweep | both side wedges, 310 WU | rivets along the flanks glow red-hot | a ripple of rivet pings | 2.0 s | B, R |
| Bulwark ring | ring 74 to 310 WU | the four chains pull taut, dust lifts | a deep groan | 2.5 s | R (the eye or past the rim), T (ride it) |
| Chain cast | 30 WU lane to the landing point | a chain lamp blinks | chain rattling out | 1.6 s | R, T (rope the chain) |
| Last weight | 580 WU lane | the horn tips down | a grinding scrape | 1.6 s | R |

- **Weak point:** the seam on its back, reached only by orbiting on the Rope.
- **Spoil · Dead Weight.** When the pilot's ship strikes a hostile at a closing speed of 150 WU/s or more, the
  hostile takes collision damage as though the pilot weighed 400 t (anything with 200 hull or less dies), the pilot
  takes no hull damage from that contact and rebounds at half the closing speed. Only the ram is free: every other
  collision still costs hull. Glass: "Dead weight. Ram everything."
- **Figure:** 0, 0, 0, −1. Three identical strikes, then a semitone down. Even, the last one held.
- **Death:** it splits at the waist into the face and horn (900 t, radius 30) and the base (1,100 t, radius 32),
  separating slowly at 10 WU/s; four chain lengths whip loose (30 t, radius 7). Sparks from the hardy hole.
- **Kiln:** first seam hit from the back "Found the soft bit." · moorings part "Oh. It walks."

### C5. The Forge Regent · round 30

- **Billing:** "Thirty rounds of practice. Now the exam."
- **Silhouette:** a furnace that wears a crown: a squat riveted furnace body 3 pilot-lengths across (radius 32 in
  the sim, drawn to 90 WU) with two feed nozzles as nostrils and a slag spout under a molten face, under the geared
  mirror crown of nine blades (`forgeRegentCrown.js`). It needs its own model: today the crown sits on a
  `ship_bastion`, the same hull as the Foreman.
- **The room:** furnace and crusher both lit (round law). Win, and every light in the hall comes up.

| Stage (hull) | Name · answer word | What happens | How its attack becomes ammunition |
|---|---|---|---|
| I (100 to 66 %) | The Feeding · "Jam the nozzle" | Its nozzles inhale the room toward the mouth (drag 300 WU at 75 WU/s², exists); the furnace beam burns one bearing. | It feeds on the room, so feed it the wrong thing. A live marked enemy or a Dart thrown into a nozzle jams that nozzle for the cycle (exists, fh2-main-event-regent-feed). |
| II (66 to 33 %) | The Pour · "Throw the slag" | It pours the furnace back: two slag lanes across the floor (the score's existing `slag_sweep` beat, twice per act II cycle). | Its slag is your ammunition. Each pour leaves three slag globs (25 t, radius 9) that burn what they touch for 3 s and stay ropeable for 8 s while they cool. Rope a glob and throw it into the crown: it burns, and a burning crown takes double from the next thrown body. |
| III (33 to 0 %) | The Crown Walks · "Crack the crown" | The Regent leaves its station and hunts (speed 84). Its furnace bursts in rings; the crown cracks open every 7 s for 4 s. | Its crown is the last projectile. The crown plate sheds (exists, fh2-main-event-regent-shed); rope it and throw it back into the open crack. |

Slag globs: at most 6 alive at once (the oldest cools to inert rock when a seventh would spawn). Each glob carries
`status_burning` 180 ticks to whatever it strikes.

| Attack | Floor shape | Body cue | Sound | Locked tell | Answer |
|---|---|---|---|---|---|
| Feed the mouth | two nozzle wedges, 300 WU | both nostrils glow and inhale | a furnace draw, rising | 2.2 s | R, T |
| Furnace beam | 540 WU lane, 30 WU wide | the molten face brightens to white | a roar building | 1.9 s | B, R |
| Rim check | stern wedge, 190 WU | the crown's rear blades flare | a gear clank | 1.9 s | R |
| Slag lanes | two lanes, 620 WU | the crown tilts forward, the spout glows | a pour, gurgling | 2.5 s | R, T (the globs) |
| Crossing beam | both side wedges | side blades glow | two roars | 2.5 s | B, R |
| Furnace burst | ring 72 to 320 WU | the furnace mouth flares white | a deep whump building | 2.6 s | R |
| Crown crack | none (a window, not an attack) | the ember race goes from orange to white | a rising ring | 1.5 s warning before it opens | T |
| Last furnace | 560 WU lane | the crown's face whites out | a held roar | 1.5 s | R |

- **Weak point:** the crack in its crown. Throw its own crown plate into it.
- **Spoil · Furnace Lance** (round 31 and later, after a win). While the gun trigger is held, every 2.0 s a lance
  fires along the aim: 300 WU long, 24 WU wide, for 0.4 s; it deals 40 thermal and sets every hostile it touches
  burning for 180 ticks. Glass: "The lance. Tonight only."
- **Figure:** 0, +6, +11, +12. A tritone, a major seventh, then resolving to the octave. Stately half notes, the
  last held.
- **Death:** the nine crown blades shear off and tumble (exists in `forgeRegentCrown.js`); the molten face cracks
  in a cross into four quarters (60 t, radius 14, burning 3 s); the furnace body falls (240 t, radius 24) and the
  hall's lights come fully up.
- **Kiln:** nozzle jammed "Fussy eater." · crown plate thrown back "Hand-delivered."

---

## Part D · Shared pieces

### D1. Death seams

Every boss but the Maw (which keeps its halves) and the Wing (which keeps its chunks) dies into the named pieces
above instead of the 4 to 6 radial chunks every capital gets today (`planSwarmBossChunks`,
`src/systems/capitalBossRuntime.js:95`). Pieces are authored on the score as `swarmDeath.pieces`: `{ id, label,
anchor: { x, z } (fractions of the radius, +x is the nose), mass, radius, kick (WU/s outward from the anchor), spin
(rad/s, optional), status (optional status id and ticks) }`. Masses are weights: the existing mass rescale in
`fractureSwarmBoss` (`:243`) still makes the pieces sum to the boss's mass. Every piece is ropeable and is the
existing `swarmBossChunk` body.

### D2. Spoils

One owner, `src/systems/swarmSpoils.js`, with its table in `src/data/swarmSpoils.js`. On a boss kill in a Swarm run
it records `run.swarmSpoil = { id, wave: <kill round + 1> }` (one at a time; a newer boss replaces an unspent spoil).
On `run:waveStarted` for that round it arms; on `run:waveCleared` for that round, on `run:ended`, or when the pilot
dies, it disarms with a burn-out puff. The spoil row names its glass line, its hull fitting (a lit part on the
pilot's ship) and its numbers above. The bench's BOSS SPOILS take (`src/systems/survivalDraft.js:336-342`) is
deleted. A run resumed from the breath after a boss round starts without its spoil; that is a note, not a fix.

**The row contract** (what the spoil rows build against). `src/data/swarmSpoils.js` exports `SWARM_SPOILS`, a frozen
map of rows `{ id, bossId, glass, fitting, ...numbers }`. `src/systems/swarmSpoils.js` holds one handler per row id
with `arm(host, state, spoil)`, `step(host, state, spoil)` (every fixed tick while armed),
`disarm(host, state, spoil)` and `onEvent(host, state, spoil, event, payload)`; the owner subscribes once to the
events its handlers name (`tether:released`, `telekinesis:cast`, `physics:impact`) and forwards them only to the
armed spoil. It is registered in both system factory tables under the name `swarmSpoils`, so other systems reach
it with `registry.get('swarmSpoils')` (the Mirror Plate's projectile intercept does).

| Boss | Spoil | Verb it rides | Glass line |
|---|---|---|---|
| Iron Maw | The Jaw | the nose and the gun | "Maw's jaw. Ram the small ones." |
| Tidal Engine | Tide | Rope release | "Tide's yours. Let go." |
| Manifold Warden | Frost Stack | every throw | "Frost stack. Thrown things shatter." |
| Corsair Wing | Wingmen | two allies | "Two aces on loan." |
| Mirrorjaw Foreman | Mirror Plate | the nose | "Mirror plate. Three returns." |
| The Yardmaster | The Hook | automatic grab and fling | "His hook. Your schedule." |
| The Anvil | Dead Weight | ramming | "Dead weight. Ram everything." |
| The Forge Regent | Furnace Lance | the gun | "The lance. Tonight only." |

### D3. Figures and tells in sound

Each figure is one layered recipe of four oscillator notes 0.16 s apart (the shape of `sfx_champion_arrive`,
`src/data/audioRecipes.js:4645`), named `sfx_figure_<bossId>` and `sfx_figure_<bossId>_fall`. Root: A2 (110 Hz)
for the Maw, the Anvil and the Regent; A3 (220 Hz) for the rest. Timbre: struck metal is a square wave through a
lowpass at 1,800 Hz with a 0.4 s decay; bowed tone is a sawtooth with a 0.12 s attack and lowpass at 1,200 Hz;
glass is a sine with a 0.004 s attack and a 0.9 s release. Note lengths: "short" is 0.14 s, "long" 0.3 s,
"held" 0.8 s.

Boss ids: `iron_maw`, `tidal_engine`, `manifold_warden`, `corsair_wing`, `mirrorjaw_foreman`, `yardmaster`,
`the_anvil`, `forge_regent`.

Tell sounds ride the existing per-score tell adapter (`src/audio/ironKrakenAudio.js`, today the Kraken's only): a
charge voice on `capitalBoss:telegraph`, an attack voice on `capitalBoss:attack`, cut on `capitalBoss:telegraphEnd`.
Every boss above gets one charge recipe and one attack recipe per beat family, named in the tables.

### D4. Kiln's boss lines

| Boss | Event key | Line |
|---|---|---|
| iron_maw | firstSwallow · liveDartSwallow | "Seconds?" · "Spicy." |
| tidal_engine | coreStrike · reversal | "Through the hole. Tidy." · "Tide's turned. Wasn't me." |
| manifold_warden | hoseSnapped · shocked | "Debt cancelled." · "Hot and cold. Classic." |
| corsair_wing | scattered · tied | "Formation's a suggestion now." · "Married. Briefly." |
| mirrorjaw_foreman | caughtReturn · mirrorShattered | "Returned with interest." · "Seven years' bad luck. His." |
| yardmaster | hookRoped · derailed | "That's his hook. Was." · "Off the rails. Paperwork." |
| the_anvil | seamHit · walks | "Found the soft bit." · "Oh. It walks." |
| forge_regent | nozzleJammed · crownReturned | "Fussy eater." · "Hand-delivered." |

Billing lines, in one place: Iron Maw "It eats. You cater." · Tidal Engine "The tide comes in. So do you." ·
Manifold Warden "Collects heat. Doesn't give change." · Corsair Wing "Five aces. One brain between them." ·
Mirrorjaw Foreman "Everything you send comes back." · The Yardmaster "He's union. Mind the hook." · The Anvil
"Two thousand four hundred tonnes of no." · The Forge Regent "Thirty rounds of practice. Now the exam."

---

## Part E · Changes to existing rows (the lead applies these)

- **PLAY-BOSS-ENTRANCE:** add `bossId` (the rotation row id, or the room champion's `championId`) to the
  `swarm:bossIntro` and `swarm:bossDown` payloads in `src/systems/swarmJuice.js`; FX-BOSS-FIGURES and
  CONTENT-BOSS-WORDS read it. The answer word on the bar is the live act's `callout` (Corsair Wing: its `phases`
  table, from SIM-WING-PHASES). CONTENT-BOSS-WORDS puts the billing on the plate. The figure on arrival is
  FX-BOSS-FIGURES', not FX-MUSIC-ARRANGEMENT's.
- **CONTENT-BOSS-SPOILS-FIGHT:** build only the spoils owner (Part D2) and the Iron Maw's Jaw with the numbers in
  B1. Files become `+src/data/swarmSpoils.js`, `+src/systems/swarmSpoils.js`, `src/runtime/nodeSystemFactoryTable.js`,
  `src/runtime/workerSystemFactoryTable.js`, `src/systems/survivalDraft.js` (delete the BOSS SPOILS take,
  `:336-342`), built to the row contract in Part D2. The other seven spoils are their own rows
  (CONTENT-SPOILS-THROWS, CONTENT-SPOILS-HULL, CONTENT-SPOILS-ARMS).
- **FX-LAST-KILL-BEAT:** the boss hold lights the seams of the pieces SIM-BOSS-SEAMS spawns (the pieces' anchors),
  and plays the falling figure through FX-BOSS-FIGURE-FALL instead of "the boss figure inverted (FX-MUSIC-ARRANGEMENT)".
- **FX-MUSIC-ARRANGEMENT:** drop item 4 (boss figures); FX-BOSS-FIGURES and FX-BOSS-FIGURE-FALL own them.
- **Pit hulls (FX-BOSS-HULL-*):** the Pit's Yardmaster, Foreman and Anvil share their enemy defs with Adventure
  (`capital_boss_yardmaster`'s colossus, the foreman encounters 337-339), so their hulls hang off the capital score's
  top-level `dressing`, stamped on the Swarm boss body by FX-BOSS-HULL-ROUTE, never off `bossDressing` on the def
  (that would reskin the Adventure bodies and pull them into the boss music). The Regent keeps its def's `forge_crown`.
- **Row splits (cold-read 20 Dec):** CONTENT-BOSS-WORDS became CONTENT-BOSS-QUIET (silence, line bank) and
  CONTENT-BOSS-WORDS (billing, Kiln events); the Warden's sim became SIM-WARDEN-FROST and SIM-WARDEN-HOSE; the
  Yardmaster's became SIM-YARD-HOOK and SIM-YARD-HOOK-ROPED; the figures became FX-BOSS-FIGURES and
  FX-BOSS-FIGURE-FALL. The Regent's pour uses the score's existing `slag_sweep` beat; no new beat.
- **fh2-feel-swarm-curve-23:** retire; successors CONTENT-TIDAL-ENGINE-FIGHT (the tide is a score beat with a field)
  and SIM-TIDAL-TIDES (the core strike and the undertow).
- **fh2-orbit-tow:** retire; the counterweight is the Tidal score's `counterweight` plate, shed on entering stage II,
  and its strike through the cage is SIM-TIDAL-TIDES' core strike.
- **fh2-orbit-crown, fh2-cold-crown:** keep as room variants of the Regent's stage III, after SIM-REGENT-POUR; they
  must not add a fourth stage or a second crown trick.
- **fh2-cold-warden:** retire; successors SIM-WARDEN-FROST and SIM-WARDEN-HOSE.
- **fh2-main-event-yard:** retire; successors SIM-YARD-HOOK and SIM-YARD-HOOK-ROPED.
- **fh2-main-event-anvil:** builds stage I exactly as written; "hammer recovery" is the `rivet_sweep` recovery.
  Priority 25.
- **fh2-feel-swarm-curve-20, fh2-main-event-mirror:** keep (the mirror echo is the Foreman's stage I). Move both into
  version 1, priority 30.
- **KILN_FIGHT_LINES.death** ("Indigestion.", `src/data/swarmJuice.js:428`): retires with CONTENT-BOSS-QUIET, which
  moves the boss lines into the one line bank (`src/data/barks.js`, after CONTENT-KILN-LINE-BANK) and silences boss
  barks in Swarm; CONTENT-BOSS-WORDS then adds the billing, `bossId` on the intro and fall payloads if
  PLAY-BOSS-ENTRANCE has not, and Kiln's per-boss event lines.
- **CONTENT-KILN-LINE-BANK:** the boss event lines are authored once-per-fight lines; they do not need six variants.
