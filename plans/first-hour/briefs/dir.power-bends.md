# Power bends: every tool learns four new tricks, and any two tools make a named move

> **21 December 2026.** The numbers, words and order in [the hit game](dir.hit-game.md) win over this sheet. The Bomb has no fuse: it goes off when the key is pressed again or when the haul it is stuck to bursts.

**What the player gets.** Each of the seven tools (the Rope, Telekinesis, Pull, Shove, Pin, Bomb, Plow) is
a toy on the first press. Later the pilot bends it: one of four new things to do with that tool, never a
bigger number. In Swarm a bend arrives as a card in five fixed hands; in Adventure it is a pilot-tree node,
a Rope head on a shop shelf, or a relic fitted to the hull. Any pilot who kills with two tools at once gets
the move named on screen (Avalanche, Maypole, Conker ...), no card needed.

**Files it touches.** New: `src/data/powerBends.js` (the one table and the one reader) and
`src/data/bends/{rope,telekinesis,pull,shove,pin,bomb,plow}.js` (one small data file per tool, so two tools
never share a writer). Edited: `src/data/pilotTree.js`, `src/data/pilotLive.js`, `src/systems/runSession.js`,
`src/systems/lineHeads.js`, `src/systems/masslineSnares.js`, `src/systems/tetherGameplay.js`,
`src/data/lineProgression.js`, `src/systems/fields.js`, `src/core/fields/fieldReadModel.js`,
`src/data/powerPreview.js`, `src/systems/powerVerbs.js`, `src/systems/telekinesis.js`, `src/combat/lineOfSight.js`,
`src/systems/massSeed.js`,
`src/systems/impulseCharges.js`, `src/systems/plow.js`, `src/combat/stuntRecognition.js`,
`src/systems/stuntGrammar.js`, `src/ui/pilotCardArt.js`, `src/ui/powerRail.js`, `src/render/combat/npcCableFx.js`,
`src/render/vfx.js`, `src/render/telekinesisVfx.js`, the power VFX kit files,
`src/data/audioRecipes.js`, `src/audio/combatVerbCues.js`, `src/audio/recipeCaptions.js`. The jobs are in
`.devshots/fleet/lead-1220/specs/DIRECT-POWER-BENDS.spec.mjs`.

**What to check in play (the lead, once per landed batch).** Swarm to round 7: the hand after round 6 holds
one bend card, and taking it greys that tool's other three for the run. Take
Orbit: Pull's catch circles your ship at 110 WU and right mouse throws it. Adventure: buy the Tripwire head
from the Hitch head shelf, let go of a rock beside another rock, and watch a Wasp trip on the amber line. Kill a
hull you Pulled and then Shoved: "Accordion" shows in the stunt callout and on Run Over.

---

## 1. Seven calls, settled

1. **A bend is a new verb shape, one per tool.** It changes what the press does (where the force goes, what
   stays behind, what comes back). A bend that only scales a number is not a bend: Implode, Vortex, Heavy
   Shove, Shockwave, Deep Scoop and High Sluice are re-authored under their pinned ids (Vortex becomes Orbit,
   Heavy Shove becomes Piston, Shockwave becomes Berm, Deep Scoop becomes Snowball, High Sluice becomes
   Hopper; Implode keeps its name and gets a real implosion). Taking one bend locks its three siblings in
   both doors, exactly as `PILOT_BEND_GROUPS` does today, with the lock line it already prints.
2. **One table, one reader.** `src/data/powerBends.js` holds every bend row and exports `bendFor(state, tool)`,
   which returns the one active bend key for that tool or null. Precedence: a fitted relic that grants a bend
   for the tool, then (Rope only) the fitted Rope head, then the pilot node. Every executor asks `bendFor`;
   no executor calls `pilotHas` for a bend id. `PILOT_BEND_GROUPS`, the bend nodes in the pilot tree and the
   live list are derived from the table. A Swarm card and an Adventure relic that grant the same bend are one
   row with two grant fields: one piece of code, granted two ways.
   *Lead 20 Dec: superseded — a relic runs beside the chosen bend, never instead of it.* (`bendFor` returns only the
   pilot's head or node; `relicBendOn(state, key)` says whether a relic or its Swarm legendary is on; STRUCT-BEND-TABLE.)
3. **Rope bends are Rope heads; there is no third list.** In Adventure a Rope bend is a head module on a shop
   shelf (the fifteen heads in `LINE_HEADS` stay the Adventure shelf). In Swarm the same head arrives as a
   card. `ropeHeadOf(state, entity)` returns the fitted head, or for the player in Swarm the head their Rope
   bend card names, and `lineHeads.js` reads it in place of `data.lineHeadId`.
4. **Seeds kept, changed, merged.** Tripwire, Juggle, Orbit and Snowball are built as seeded. Shove's Echo is
   renamed **Knock-On**: Aftershock (`conjurer_echo`) is already an echo, and two echoes on one key read as one
   card. Pin's Hinge is **merged into Chain** (CONTENT-POWERS-WHOLE): a ship swinging on its stake is the same
   toy whether a shot or a Rope sets it swinging. Bomb's Sticky is **Flypaper**: the CX-154 Bomb already rides
   what it touches, so the bend is that the bombed hull glues to whatever touches it.
5. **Names that clashed.** Leash belongs to Pull (03_COMBAT §4: the well follows your ship like a flail); the
   CX-154 Pin "Leash" text folds into Chain. The Equation relic's Pull bend in CONTENT-RELIC-BENDS is named
   **Catapult**, because Avalanche is the CX-154 Shove-into-Plow move, built here as a pairing. Shove's narrow
   cone is **Piston** (Lance is a Swarm draft verb), Pin's drive-through is **Rivet** (Skewer is a railgun
   form), Shove's tumble is **Skittles** (Tumbler is a weapon), Bomb-and-Shove is **Return Post** (Hot Potato is
   Swarm round 3).
6. **Pairings carry no card and no banner.** They are physics any pilot already has. A pairing is named only
   when it kills: the stunt system names it in the callout, the receipt and Run Over's best moment, the way it
   names Bolas. One of the twelve (Slingshot Golf) is recognised already and keeps its evidence.
7. **When the player meets them (C3: wonders spread across the game).** Rounds 1 to 5 teach the plain toys:
   no bend is dealt before the round-5 boss. Bends come in the hands after rounds 6, 10, 14, 18 and 22, so a
   run bends at most five of seven tools and every run is a different five. Adventure: tree bends from pilot
   level 4, Tripwire and Harpoon heads on the Hitch and Reach head shelves, relic bends where CONTENT-RELIC-SPINE and
   CONTENT-RELIC-BENDS place them (hours 1 to 4). The first hour shows one bend at most.

**Tradeoffs named.** Novelty now against wonders later: five bend hands, not one per round, so the plain toy
is learned before it changes. Teaching against discovery: card text teaches the bend in twelve words or
fewer; pairings are never taught, only named when found. Density against frame rate and readability: every
bend reuses its tool's one light and pooled VFX (03_COMBAT §4), and every bend that adds bodies or repeats has
a cap below (the ×50 Swarm crowd). Spectacle against clarity: bends that move enemies (Orbit, Leash, Rocket,
Fetch) never hide the pilot's ship; the ring and the ball sit at 110 to 140 WU so the hull stays readable.

## 2. The swarm deal

- In `runSession._drawPilotCards`, the hand dealt after clearing rounds **6, 10, 14, 18 and 22**: when no
  legendary is forced this hand, the wild slot deals one bend card instead of a wild card.
- The tool: one of the seven tools (every Swarm pilot has all seven keys) that has no bend yet, picked with `state.rng`, weight
  `1 + 3 × rank of that tool's power card` (`conjurer_pull_rank`, `conjurer_shove_rank`, `conjurer_pin_rank`,
  `conjurer_bomb_rank` from CONTENT-CARDSET-POWER-CARDS; Strong Mind for Telekinesis; Long Reel for the Rope;
  the Plow weighs 1). The bend: one of that tool's live, untaken bends, uniform by `state.rng`.
- Bend nodes never enter the ordinary pool. No new saved state: the slot reads `run.wave`, `run.pilot` and
  `state.rng`.

## 3. The twenty-eight bends

Columns: **Bend** (node id / grant) · **What it does** (exact numbers) · **Answer** (the enemy or room that
beats it) · **Overhead / chase** · **Look** · **Sound** · **Cap at ×50**. Card text is the line in quotes.

### The Rope (F latches 390 WU; F again lets go; the body keeps the swing's speed)
The toy: the first latch on a rock you swing round and let go into a Wasp.

| Bend | What it does | Answer | Overhead / chase | Look | Sound | Cap |
|---|---|---|---|---|---|---|
| **Tripwire** `rigger_tripwire` / head `head_tripwire` "Let go and the line stays strung. Ships trip on it." | On a player let-go, if a solid body (rock, wreck or hull, not the player, mass ≥ 4) lies within 160 WU of the ship, the line stays strung from the released body to that body for 4 s. The first hostile ship or drone that crosses it at ≥ 60 WU/s tumbles (the Transverse Snare tumble, deltaV = its crossing speed) and the line drops. A crosser ≥ 3× the pilot's mass snaps it with no tumble. Chord longer than 520 WU snaps at once. | Bruiser and Anvil snap through; Lagrange's open space gives no second body. | Lay it across a pack's lane / let go mid-swing with pursuers behind you: they run into it. | Line holds, drains from Rope blue to hazard amber `#ffb347`, four tick marks go dark one a second. | Taut twang on string; a low snap on the trip. | One line; a new let-go replaces it. |
| **Harpoon** `rigger_harpoon` / head `head_harpoon` "Your line punches through a light ship to the one behind." | A latch on a hostile hull of mass ≤ the pilot's tumbles it 0.8 s (deltaV 120) and latches the next body on the same bearing within 120 WU beyond it (perpendicular miss ≤ its radius + 24). Nothing behind: the pierced hull is latched as today. | Bruisers stop it (too heavy to pierce). | Rope the Anchor behind its escorts / rope the leader's wingman. | Latch head becomes a barbed spike; the pierce spits six sparks. | Punch-through crack. | One pierce per latch. |
| **Coupler** `rigger_coupler` / head `head_coupler` (built) "Bodies your towed body touches join the train." | Existing train: capture 90 WU, four cars, 26 WU gaps, drop 220 WU. The card makes it reachable in Swarm. | Tether Raiders strip the last car. | Train of rocks as a whip / a tail of cars behind you. | Existing coupler cable `#e8b45f`. | Existing. | Four cars. |
| **Live Wire** relic Filament `mod_resonant_massline_m` | Taut Rope stuns what it touches 0.8 s (CONTENT-RELIC-SPINE builds it). | Heavies shrug the stun in 0.8 s and keep coming. | Sweep the line across a pack / drag it through pursuers. | The taut line crackles white-blue (FX-LIVE-WIRE). | A live-wire buzz while taut (FX-LIVE-WIRE). | One line. |

### Telekinesis (right mouse almost stops time; box up to 4 bodies, drag the arrow, throw)
The toy: the first time a box of rocks leaves along the arrow and the pack folds.

| Bend | What it does | Answer | Overhead / chase | Look | Sound | Cap |
|---|---|---|---|---|---|---|
| **Juggle** `conjurer_tk_juggle` "A throw that kills comes back to circle you." | A body from your last throw (2 s window) that hits a hostile ship which dies within 0.25 s joins the orbit ring. | Warden domes and Bruisers do not die to one body, so nothing returns. | One rock clears a line of Wasps / it circles behind you, ready. | Violet return ribbon 0.4 s with gear-tick dashes. | Ratchet click as it seats. | The ring: 6 bodies, 330 mass. |
| **Curve** `conjurer_tk_curve` "Thrown bodies bend toward your cursor for a second." | For 1.2 s after the throw each thrown body turns its velocity toward the aim point at ≤ 2.2 rad/s, speed kept. Chase view: the sight point. | Ghost and Corsair dodge once; the curve chases the dodge, so they need two. | Bend round a rock / hook a throw onto a ship off your nose. | Arrow drawn as an arc whose end follows the cursor. | Rising whistle. | Only the last salvo steers. |
| **Barricade** `conjurer_tk_barricade` "Your throw stops where the arrow ends and holds as cover." | Each thrown body stops where the arrow ends (spring to its arrival point, Pin's omega 18) and holds 5 s; hostile bolts hit it. Then it drops. | Bruisers shoulder through (≥ 3× pilot mass breaks the spring). Lancer beams are blocked (PLAY-R-BENDS-SCREEN). | Wall across a lane / drop cover behind you. | Held bodies take the frozen tint plus clamp brackets. | Vault-door clunk. | Boxes per cast (4 to 6). |
| **Stack** relic Handshake `mod_precursor_handshake_s` | A cast that ends without a throw leaves its catch hanging; the next cast throws both groups together (CONTENT-RELIC-BENDS builds it). | Skirmishers leave the hanging group's line. | Stack a volley over two casts / hang a group behind you and throw both. | The hanging group keeps the frozen tint and a clock-hand tick. | A held-breath hum while it hangs. | Two groups: the boxes of two casts. |

### Pull (a 190 WU well at the cursor yanks for 1.2 s, holds 2 s; 6 s cooldown)
The toy: the first Pull that drags three Wasps into one rock.

| Bend | What it does | Answer | Overhead / chase | Look | Sound | Cap |
|---|---|---|---|---|---|---|
| **Orbit** `conjurer_vortex` "Pull's catch circles your ship instead of the well." | At the end of the yank the catch joins the orbit ring at 110 WU: rocks, wrecks and loose matter ≤ 110 mass. Hostile hulls stay in the well (a ringed hull would keep firing from 110 WU). Right mouse throws it. In Adventure the node needs Telekinesis. | Lancers shoot through the gaps; Bruisers are too heavy to join. | An armour of rocks / a ring that reads round the hull in chase. | Pull's teal light rides the ring's leading body. | Turbine hum pitched by ring count. | The ring: 6 bodies, 330 mass. |
| **Implode** `conjurer_implode` "Pull slams its catch together, then bursts it apart." | At the end of the yank every caught body is sent at the centre to arrive in 0.2 s (≤ 400 WU/s), and 0.25 s later is thrown out at 220 WU/s. The hits are real collisions. | A Bruiser in the middle takes every hit; a dome shrugs. | Crush a pack / implode the pursuers in your wake. | A clockwork iris snaps shut, then pops. | Sucked breath, then a clap. | Bodies already in the well. |
| **Leash** `conjurer_pull_leash` "Your catch trails your ship. Swing the ball." | At the end of the yank the well lets go and its catch (hulls up to 3× the pilot's mass) hangs on a spring 140 WU behind the ship for 4 s: a ball you swing with your turns. | Bruisers are left behind; Lancers punish straight lines. | Flail across a pack / a mace trailing you. | Five teal tick-links from stern to the ball. | Chain rattle on turns. | One well. |
| **Catapult** relic Equation `mod_quiet_equation_s` | Bodies drawn in circle tight while the key is held and leave as a volley along the aim on release (CONTENT-RELIC-BENDS builds it; renamed from Avalanche). | Domes eat a volley's front bodies. | Wind up a volley over a pack / release it back down your wake. | The circling catch carries the Pull light, brightening while held. | A rising wind-up whine, cut by a thunk on release. | Bodies already in the well. |

### Shove (a 170 WU burst round your ship punches out in 0.35 s; berm 1.5 s; 5 s cooldown)
The toy: the first Shove that bowls a pack into its own mines.

| Bend | What it does | Answer | Overhead / chase | Look | Sound | Cap |
|---|---|---|---|---|---|---|
| **Piston** `conjurer_heavy_shove` "Shove fires as a narrow piston, far and hard." | Shove becomes a cone from the ship toward the cursor (a cone-kind field, the Rig cone's own wedge geometry): length 560 WU, half-angle 0.14 rad, strength 2×. The preview shows the cone. | Rush packs spread wide; Piston hits one lane. | Punt a Lancer off its perch / clear the lane ahead. | A rod of rippling air with piston rings. | Pneumatic slam. | One cone. |
| **Berm** `conjurer_shove_wave` "Shove's ring stands three seconds and bounces bodies back." | After the punch the ring edge stands 3 s at 170 WU; a body crossing it is reflected (restitution 0.9). Bolts pass the standing ring untouched: turning enemy shots back is the Shove card's rank 3, never a bend. | Bodies ≥ 3× pilot mass pass through. | A pen round a pack / a wall at your tail. | A standing amber ring with rivet ticks. | Drum-skin boom per bounce. | One ring; 24 bounces per ring. |
| **Knock-On** `conjurer_shove_knockon` "The first body hit shoves again, a beat later." | 0.25 s after the punch a free shove (radius 120, strength 0.8) goes off centred on the first body the Shove reached. It never knocks on again. | Skirmishers spread out, so the second shove lands on nothing. | Two-stage bowl / a shove that lands behind your target. | A second, smaller amber ring. | A second, higher thump. | One per Shove. |
| **Skittles** `conjurer_shove_skittles` "Shoved ships tumble, and knock what they hit tumbling." | Every hostile hull the Shove moves tumbles 1.5 s (no fire, no steer); a tumbling hull that hits another hostile hull tumbles it 1.0 s, one hop only. | Heavies and bosses are terrain and never tumble. | Bowl a pack / tumble pursuers into each other. | Spiral of spray-paint dots behind tumbling hulls. | Pin-clatter on each hop. | One hop; hops share the existing tumble pool. |

### Pin (a bolt at 900 WU/s, reach 416, stakes the first ship 4 s; in empty space it leaves a post 30 s)
The toy: the first staked ship you rope and swing round its own stake.

| Bend | What it does | Answer | Overhead / chase | Look | Sound | Cap |
|---|---|---|---|---|---|---|
| **Chain** `conjurer_pin_chain` / relic Lattice Coupler `mod_lattice_coupler_s` | Struck or roped, the staked ship swings round its stake on a 110 WU chain (CONTENT-POWERS-WHOLE builds it; Hinge merged in). | Heavies swing slowly; a Tether Raider can cut the chain. | Tetherball a ship through its pack / swing a chaser into its wingman. | Riveted chain links from post to hull. | Chain clatter on each swing. | One chain per stake. |
| **Rivet** `conjurer_pin_rivet` "The bolt drives its ship into the next one and rivets both." | On a stake, if another body lies within 200 WU beyond the ship along the bolt, the stake's point is set in contact with it, so the spring drives the ship into it; the second body is staked where it is. | Bruisers stop the drive (spring cap). | Nail a Corsair to a rock / rivet two pursuers together. | Two posts joined by a rivet line. | Rivet-gun double hit. | Two bodies per bolt. |
| **Bumper** `conjurer_pin_bumper` "Posts in open space bounce whatever hits them." | A post in empty space reflects any body (never a bolt) that touches it at 1.5× its closing speed, capped at 400 WU/s, for its 30 s. A Bruiser breaks it in three hits. | Bruisers break it. | Pinball table / a bumper in your wake. | Post wears a neon bumper ring. | Pinball pop. | Three live posts. |
| **Fetch** `conjurer_pin_fetch` "Press again: the staked ship is dragged to your nose." | A second press during the hold moves the stake's point to 120 WU ahead of the nose for 1 s, then ends the stake. A ship ≥ 3× the pilot's mass drags the pilot to it instead. | Heavies pull you in, onto their guns. | Fetch the Anchor out of its dome / reel a chaser up to your nose. | The stake line goes taut and ratchets. | Winch ratchet. | One stake. |

### Bomb (no fuse; blast 180; rides what it sticks to; press again to blow, or let the haul it rides burst)
The toy: the first bomb stuck on a Wasp that flies home and takes its pack.

| Bend | What it does | Answer | Overhead / chase | Look | Sound | Cap |
|---|---|---|---|---|---|---|
| **Sinker** `conjurer_bomb_sinker` | The charge pulls nearby bodies in for 0.5 s before it blows (CONTENT-POWERS-WHOLE builds it). | Skirmishers outrun the 0.5 s pull. | Gather a pack onto one bomb / drop it in your wake for the chasers. | The charge light inverts to an inward swirl. | A falling suck before the boom. | One pull per charge. |
| **Flypaper** `conjurer_bomb_flypaper` "Anything touching the bombed hull sticks to it." | While the charge is stuck on, a body that touches the host welds to it (spring omega 8, max accel 1600) and blows with it. | Skirmishers keep their distance; Rush packs glue. | Glue a pack / drag the glued ball behind you. | A tar-gold rim on welded bodies. | Wet slap per weld. | Four welds per charge. |
| **Rocket** `conjurer_bomb_rocket` "A stuck bomb drives its hull the way you threw." | For the first 1.5 s after it sticks, the host gets 9 WU/s per tick along the throw direction, scaled by mass coupling, capped at 320 WU/s. | Heavies barely move. | Drive a ship into its friends / send a chaser past you. | Exhaust jet from the charge. | Rising rocket hiss. | One per charge. |
| **Blast Jump** `conjurer_bomb_blastjump` "Your own blast never hurts you. It throws you instead." | Your blast deals you no damage and pushes you away from its centre at 260 WU/s at the centre to 120 WU/s at 180 WU. | Lancers punish the straight flight that follows. | Escape a pinch / a dodge forward through the pack. | A white shove ring on your hull. | Low boom with a whoosh. | Once per blast. |

### Plow (scoops up to 25 loose rocks 260 WU round the bow; press again launches the pack at 340 WU/s)
The toy: the first full scoop fired into a pack at point blank.

| Bend | What it does | Answer | Overhead / chase | Look | Sound | Cap |
|---|---|---|---|---|---|---|
| **Snowball** `conjurer_plow_scoop` "The launched pack stays a ball and gathers what it rolls through." | For 4 s the launched pack holds together (members spring to the pack's centre) and loose rocks it touches join, up to capacity 25. Hitting a body ≥ 3× the pack's mass splits it. | Bruisers and walls split it. | Roll it down a lane / drop it on pursuers. | Pack keeps a rim of plow light. | Gravel rumble that grows with size. | Capacity 25. |
| **Hopper** `conjurer_plow_sluice` "Press again to fire the pack one rock at a time." | The launch press fires one held rock every 0.12 s along the nose at launch speed until empty or the key is pressed again. | Domes eat single rocks. | A rock stream / a tail-gun when you turn. | One rock-muzzle flash per shot. | Hopper chunk per rock. | Eight rocks a second. |
| **Wake** `conjurer_plow_wake` "Press again to drop the pack behind you, live." | The launch press sets the pack down 120 WU behind the ship at the ship's velocity, energised 6 s. | Skirmishers fly round it. | Mine a choke / leave it for the chasers. | Energised rocks pulse amber. | Dump-truck clatter. | Capacity 25. |
| **Plaster** `conjurer_plow_plaster` "Launched rock sticks to the ships it hits and weighs them down." | A launched rock that hits a hostile hull welds to it (spring like Flypaper); the hull carries the mass. Six rocks per hull. | Heavies barely slow. | Bog a pack down for the Rope / plaster the chasers. | Rocks stick at the contact point. | Wet thud. | Six per hull. |

**Relic-grade recommendations for DIRECT-RELIC-CANON:** Snowball (Plow), Flypaper (Bomb) and Skittles (Shove)
fit the relic spine (matter that weighs more near other pieces of itself). If that brief grants them as relics,
it adds a `relicModule` to the existing row; no second implementation.

## 4. The twelve pairings (any pilot, two tools, named on a kill)

A kill counts as a pairing when the victim, or the body that hit it in the last 0.25 s (for a blast, the body the bomb rode), was touched by both tools within 3 s. Touches come from the
ledger `fields.js` already keeps for Combo (`_notePowerComboTouch`), which now runs for every pilot.

| Pairing | Tools | The move | Built? |
|---|---|---|---|
| **Avalanche** | Shove + Plow | A Shove that reaches your held pack launches it at 1.5× launch speed from the Shove's centre. | New physics (SIM-PAIR-AVALANCHE) |
| **Slingshot Golf** | Rope + Pull | Release a swing through your own well. | Recognised today |
| **Yo-Yo** | Rope + Shove | Shove the body you tow; the line brings it back round. | Name only |
| **Maypole** | Rope + Pin | Rope a staked ship and swing it into the pack. | Name only |
| **Conker** | Rope + Bomb | Bomb the body you tow, swing it into the pack. | Name only |
| **Return Post** | Bomb + Shove | Shove a bombed ship back into its own pack. | Name only |
| **Backstop** | Pin + Shove | Shove a pack into a staked ship. | Name only |
| **Harvest** | Pull + Plow | Pull rocks together, plow them in one press. | Name only |
| **Care Package** | Telekinesis + Bomb | Throw a bombed hull into its friends. | Name only |
| **Accordion** | Pull + Shove | Pull them in, Shove them out. | Name only |
| **Dartboard** | Telekinesis + Pin | Throw bodies at a ship that cannot dodge. | Name only |
| **Grab Bag** | Pull + Telekinesis | Pull a bunch, box it all in one box. | Name only |

## 5. Changes to existing rows

- **CONTENT-POWERS-WHOLE**: lands before STRUCT-BEND-TABLE (a dependency); STRUCT-BEND-TABLE moves its Chain
  and Sinker nodes into rows in `src/data/bends/pin.js` and `src/data/bends/bomb.js`. Chain absorbs Hinge: struck or roped, the staked ship swings round its stake on a 110 WU chain. Drop
  the Shockwave cooldown fix: SIM-SHOVE-KNOCKON-SKITTLES deletes that line.
- **CONTENT-RELIC-BENDS**: the Equation's Pull bend is named **Catapult**, not Avalanche. Handshake's bend is
  **Stack**. Relic bends are rows in the per-tool bend files with `relicModule`, read through `relicBendOn` beside the chosen bend (lead, 20 Dec).
- **CONTENT-RELIC-SPINE**: Filament registers as the Rope's Live Wire row in `src/data/bends/rope.js`. Live
  Wire keeps the 0.8 s stun and drops its per-0.25 s damage, which is Cheese Wire's (the card-set).
- **CONTENT-CARDS-DO**: Implode, Heavy Shove, Vortex, Shockwave, Deep Scoop and High Sluice are re-authored by
  this brief, not folded into other cards.
- **PLAY-R-BENDS-SCREEN**: the caught slab blocking the beam is Barricade's cover; it keeps its own row and
  Barricade's held bodies use the same line-of-sight block.
- **docs/systems/powers.md** (doc owner): Leash is Pull's; the CX-154 Pin Leash text is Chain.
- **SIM-PIN-BUMPER** (open, DIRECT-BENDS-NAME-CHECK 21 Dec): in design step 2 replace "the other body (not the player)"
  with "the other body (not the player, not a projectile)"; in step 3 replace "a fourth post ends the first." with "a
  fourth post ends the first; a 'physics:impact' between a post and a hostile bolt queues no impulse on the bolt and
  emits no 'massSeed:bumped'." A bolt bounced off a post would sit beside the power cards' bolt tricks.
- **SIM-SHOVE-BERM** (open, same check): no text change. Step 2 already skips projectiles, so bolts pass the ring.

## 6. Disagreements (one line each)

- Seed Echo renamed Knock-On (Aftershock already echoes); seed Hinge merged into Chain; seed Sticky built as
  Flypaper (the CX-154 Bomb already sticks).
- STRUCT-BEND-TABLE writes eight new files, all small data; only two existing files are edited, so it stays one job.
- Two Rope head systems (`masslineHeadId` and `lineHeadId`) exist; this brief reads `lineHeadId` only and
  leaves the merge to a foundation row.
- Near neighbours outside the name check, kept as written for a lead call: Knock-On beside Aftershock and the Domino
  legendary (each sets off a second, smaller shove), Bumper beside the Bumper Walls legendary, Implode's slam beside
  Wide Mind's Crush.

Checked against the card set (`dir.card-set.md` Parts B4 and C) on 2026-12-21 (DIRECT-BENDS-NAME-CHECK): no bend or
pairing takes a name the card set reserves for its pairs, and none repeats a power card's rank-3 trick.

Lead 21 Dec, on the three overlaps in section 6 (Knock-On / Aftershock / Domino, Bumper / Bumper Walls, Implode / Crush): kept. A bend lives in Adventure and a card or legendary in Swarm, so the same idea met in both doors is one consistent rule, not a duplicate. Within one mode no two may do the same thing; if a later row lets a bend and its echo card stack in the same run, that row must make the second grant a no-op.
