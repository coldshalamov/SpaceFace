# The motion list · everything that moves, named and timed

**Player gets:** every hull, machine, boss and plate in the game moves like clockwork with weight. It winds up where you can see it, acts on one frame you can hear, and settles with one catch. Nothing drifts in the way a web page does. A Wasp pulls back and dips before it strafes. A Foundry press ratchets up three teeth, then drops in three frames with a thump. A round plate stamps onto the glass. A boss is set down on the deck like freight.

**Files:** this brief touches no source. Its eight jobs (group `motion-list`) name their own files. Motions that an open row already owns are given to that row as numbers under "Changes to existing rows".

**What to check in play:** play Swarm in the Foundry to round 6, then dock once at Helios. Watch a Wasp pack from overhead and you should see each strafe coming from the hull alone, before the flare. Watch the start press and count the three teeth up and the one drop. Every Swarm plate should land on a thud and leave without fading. Then turn on reduced motion and play round 1 again: every motion is still there, smaller and calmer, and every sound still plays.

## 0 · The clockwork law (every row below uses these words)

| Word | Exactly |
|---|---|
| **Hull length (HL)** | 2 x the hull's drawn radius (`rec.radius` in src/render/shipMicroMotion.js). A pull-back is along the hull's own long axis, toward the tail (local -X; +X is the nose). |
| **Pitch sign** | "Nose down" is a negative add to `motion.rz`, the same sign as `BRAKE_DIVE_PITCH` (-0.065) in shipMicroMotion.js. Roll is `motion.rx`. |
| **COCK** | The wind-up: ease-out cubic, `1 - (1-u)^3`, from rest to the full pose. |
| **CATCH** | A hold at full pose with zero motion. Clockwork shows the catch: a part stops dead before it lets go. |
| **DROP** | The action under gravity: ease-in quadratic, `u^2`. The contact frame is the end of the drop, and the sound lands on that frame. |
| **STAMP** | A DROP onto the surface, then one overshoot past rest and back. A stamp never wobbles twice. |
| **RATCHET n** | n equal teeth. Each tooth moves for its first 60 % (ease-out) and holds for its last 40 %. |
| **RELEASE** | The end of a wind-up. The pose snaps 15 % past rest the other way in 60 ms (ease-in), then settles to rest in 180 ms (ease-out cubic). This is an authored envelope on a start time, never a spring. Springs in this codebase never swing past rest (test/ship-micro-motion.test.mjs, "hull weight stretches the settle..."). |
| **Reduced motion** | Same timings and the same sounds. Amplitude x 0.3, the same factor as `poseScale` (shipMicroMotion.js `stepSubTumbleReaction`). No overshoot, no shiver. On the glass a reduced plate cuts straight to rest (`html.sf-reduce-motion`, `.sf-sj[data-level="reduced"]`, `@media (prefers-reduced-motion: reduce)`). |
| **Never** | A fade where a throw would do. A bob at idle. A sine wobble on a machine, because machines step. A ring or sprite pasted on a hull to stand in for a pose. Camera shake. |

**The clack.** A catch that makes a sound uses the existing recipe `sfx_ui_drawer_latch` through a new cue id, `ui_latch`. Whichever row first plays it adds one line, `ui_latch: 'sfx_ui_drawer_latch',`, beside `ui_dock` in `AUDIO_CUE_TO_RECIPE` (src/data/audioCueRecipes.js). No row in this group plays it. The first of PLAY-BOSS-ENTRANCE, FX-DOCK-APPROACH and FX-GATE-TRANSIT to land adds src/data/audioCueRecipes.js to its files for that line.

**Clocks.** Hull and machine motion reads `simTime` (the presentation clock each tracker already has), so a paused game holds the pose. Glass plates read the UI frame clock. No `Math.random`. A per-hull handedness comes from `rec.idlePhase` (stable per id).

## 1 · The calls and what each costs

| Call | Tradeoff, chosen for the player |
|---|---|
| Every wind-up pose has an overhead part: a pull-back of up to 0.15 HL (never more than 3 WU), a roll, or a yaw cock. Pitch alone is kept for the chase view. | **Clarity vs truth.** In frame 03 of the 20 Dec play route a Wasp is about 25 px long and an 8 degree pitch from above is invisible. A 3 WU cap keeps the drawn hull within one radius of the body the guns actually hit (the hit snap's own cap is 1.2 WU, `HIT_TRAVEL_MAX_WU`). |
| A wind-up lasts exactly the sim's `durationTicks` from `ai:telegraph`. Presentation never retimes the fight. Every row here is `movesReplays: false`. | **Honesty vs the seed.** The seed's Wasp dip is 600 ms, but the Wasp's wind-up is 15 ticks today (`PACK_ARCHETYPES.wasp_swarmer.windupTicks`, src/data/aiBehaviours.js). The pose plays over 250 ms now, and becomes the seed exactly if the sim ever lifts it to 36. |
| The press drop gets shorter (120 ms to 50 ms) and the ram cocks up three teeth through the warning. | **Sync vs smoothness.** The surge thump plays and the sim crushes on the first surge tick (`_onFoundryPress`). A 120 ms fall puts contact two frames after the kill. A 50 ms gravity drop lands on the thump. |
| Glass plates stamp at 90 ms with no opacity fade. They leave by tearing off in 110 ms only when nothing replaces them; otherwise they cut. | **Spectacle vs readability.** Two plates overlapping in the one flex column would shove the layout for 110 ms. A cut under a new stamp reads as the new plate slamming over the old one. |
| Bosses are set down: they appear 10 % large (high, seen from overhead) and drop to the deck with 1 to 3 catches and a thud. | **Spectacle vs frame rate.** It is a scale channel the tracker already owns (the materialize ramp). It adds no draw, no light and no particle. |
| Idle stays exact rest. | **Life vs law.** "Rest: an idle hull settles to its exact pose and stays there. Nothing bobs." (shipMicroMotion.js header item 14, pinned by test/ship-micro-motion.test.mjs "an idle hull rests exactly and never bobs"). A parked machine ticks; a parked ship is still. |
| Station rings turn in escapement steps on the second ring only. The first ring stays smooth. Gates get the same function through FX-GATE-TRANSIT. | **Ruling 12-08 vs noise:** "Rings turn at different speeds, some in ticking steps." One smooth ring and one stepping ring read as a mechanism. Two stepping rings read as a stutter. |

## 2 · Ship classes

Class by mass (`hullClassForMass`, src/data/hullFractureSeams.js): light under 30 t, medium 30 to 80 t, heavy 80 t and over, capital 400 t and over. Settle pace is `hullSettlePace` (src/render/bodyImpactCompression.js, `(24/mass)^0.25` clamped 0.5 to 1.2): light 1.1, medium 0.8, heavy 0.62, capital 0.5. **Settle times below are for the light class. Divide by the pace for heavier classes.** The pace already does this in code.

| Motion | Wind-up | Action | Settle | Curve and distance | Sound on the action frame | Reduced | Owner |
|---|---|---|---|---|---|---|---|
| Idle | none | none | none | Exact rest. Nothing bobs. | none | same | built (shipMicroMotion item 14) |
| Thrust | none | load at `LOAD_RATE` 10/s | return at 5/s | Tail squats 2.0 degrees (`ACCEL_SQUAT_PITCH` 0.035 rad); the hull slides 0.8 x surge aft. Boost: ignition pop (`BOOST_IGNITION_KICK` 2.4) and 380 ms flare. | the existing boost ignition | x 0.3 | built |
| Brake | none | load at 10/s | return at 5/s | **Nose down 6.0 degrees at full brake** (`BRAKE_DIVE_PITCH` -0.065 becomes -0.105). The mass slides forward 0.8 x surge. | existing retro | x 0.3 | FX-SHIP-BODY-LANGUAGE (change below) |
| Hit | 0 (a hit has no wind-up) | 50 ms hold, snap 0.15 HL along the impulse (x 2 above a Concussion shot) | 120 ms ease back | Rock away from the struck side, `HIT_ROLL_MAX` 0.28 rad. Handedness comes from the hit side (FX-R-VISCERAL-AXIS). | existing impact family voice | x 0.3, no swing | FX-HIT-WEIGHT, FX-R-VISCERAL-AXIS |
| Latch (the Rope bites) | 0 | 70 ms COCK toward the anchor: light 9, medium 6, heavy 3, capital 0 degrees of yaw | CATCH 50 ms, then 260 ms ease-out to rest | The nose swings toward the line, then the existing line-haul lean (`LINE_HAUL_BANK` 0.11 rad) takes over. | the Rope bite (FX-34) | x 0.3 | FX-SHIP-BODY-LANGUAGE (change below) |
| Held, alive | none | continuous while held | stops at release | Yaw thrash +/-10 degrees at 2.5 Hz and roll +/-6 degrees at 1.7 Hz, both stepped every 0.1 s (a struggle, not a sway), with an RCS puff on the pull side every 0.18 s | the existing RCS pulse | x 0.3, puffs kept | FX-SHIP-BODY-LANGUAGE (change below) |
| Held, dead hulk | none | none | none | Hangs limp; only the line-haul pose moves it | none | same | FX-SHIP-BODY-LANGUAGE |
| Break roll | 0 | 360 degrees over 450 ms (`BREAK_ROLL_S`) | none | Wingtip vapour; a refused break sputters for 300 ms | `sfx_tumble_whoosh` (`ship:breakRoll`) | 35 % of a turn | built (PLAY-BREAK-ROLL) |
| Recoil, heavy gun | 30 ms barrel load | 35 ms hold | 160 ms return | Hull back 0.48 kick (`RECOIL_DEFS.heavy`); hose guns only shiver | the gun's own | x 0.3 | built |
| Death | 90 ms kill hold (FX-HIT-WEIGHT) | spiral 1.5 s, spin 7 to 1.2 rad/s | dead drift | Keeps the roll and pitch it died in (a strafing Wasp dies banked); seam pops stop at 0.85 s | the kill burst | spiral x 0.3 | FX-SHIP-BODY-LANGUAGE item 6 |
| Dock clamp | approach (FX-DOCK-APPROACH) | clamp 1 at contact, clamp 2 at +220 ms (`DOCK_CLAMP_SECOND_S`) | 300 ms hull settle | Two beats with a catch between | `ui_dock` on beat 1, `ui_latch` on beat 2 | same timings | built in pose; FX-DOCK-APPROACH draws the clamps |

## 3 · Enemy wind-ups

The pose plays over the `ai:telegraph` payload's `durationTicks`. Its shape: COCK for the first 70 %, CATCH for the last 30 %, then RELEASE (240 ms). The shapes go into one table, `WINDUP_POSES`, keyed by enemy id. The enemy id comes from `entity.data.enemyTypeId || lootTableId || archetypeId` (the read src/render/vfx/kit/shipMarkers.js already uses). Tell sounds and lit parts belong to the enemy bible (plans/first-hour/briefs/dir.enemy-bible.md section 1) and play on the telegraph. The RELEASE frame is the attack frame, so its sound is the weapon's own.

Columns: `back` in HL (toward the tail, capped at 3 WU), `pitch` in degrees (+ is nose down), `roll` in degrees (signed by handedness), `yaw` in degrees (the nose cocks away from the line, signed by handedness), `shiver` as degrees of yaw at a frequency in Hz that rises in with the COCK, `rocks` as full roll rocks across the wind-up.

| Kind | Ticks today | back | pitch | roll | yaw | shiver | rocks | What the pilot reads |
|---|---|---|---|---|---|---|---|---|
| wasp_swarmer | 15 | 0.12 | 8 | 0 | 0 | 0 | 0 | The dart pulls back and dips: a cocked spring |
| detonator_dart | 40 | 0.10 | 0 | 0 | 0 | 3 at 10 Hz | 0 | The fuse body trembles harder and harder |
| lancer_sniper | 36+ | 0.06 | -3 | 0 | 0 | 0 | 0 | It braces and goes dead still: holding its breath |
| bruiser_brawler | 36+ | 0.15 | 5 | 0 | 0 | 1.5 at 6 Hz | 0 | The block lowers its plough and growls |
| choir_zealot | 36 | 0 | 0 | 20 | 0 | 0 | 0 | It turns its vane side to you |
| warden_escort | 36 | 0 | -4 | 0 | 0 | 0 | 0 | It rears to open its wings |
| pd_screen_escort | 36 | 0.05 | 0 | 0 | 0 | 0.8 at 16 Hz | 0 | Its drums spin up through the hull |
| mine_layer_jackal | 36 | 0 | 6 | 0 | 0 | 0 | 0 | Its tail lifts to open the gates |
| corsair_raider | 36 | 0.08 | 4 | 25 | 0 | 0 | 0 | It dips a wing into the pass |
| reaver_pirate | 36 | 0 | 0 | 6 | 0 | 0 | 3 | Three rocks in time with the mast strobes |
| quiet_ghost | 36 | 0.10 | 6 | 0 | 0 | 0 | 0 | It decloaks already cocked |
| customs_cutter | 60 | 0 | -5 | 0 | 0 | 0.6 at 20 Hz | 0 | The nose lifts to aim the dish while the capacitor whines |
| patrol_lawman | 48 | 0.10 | 3 | 0 | 0 | 0 | 0 | It sets its front plate |
| tether_control_raider | 45 | 0 | 0 | 12 | 10 | 0 | 0 | It turns its drum side and cocks the harpoon |
| field_anchor_controller | 36 | 0 | -2 | 0 | 0 | 0 | 0 | The 420 t ring rears slightly; the vanes do the rest |
| (any other hostile) | as sent | 0.08 | 5 | 0 | 0 | 0 | 0 | A generic cocked pose, so no wind-up is ever invisible |

The work kinds (Tug, Stamp, Scale, Welder) wind up with their parts, not their hulls. The part motions go to FX-WORK-KIND-LOOKS (see the changes below). The Picket has no moving parts (enemy bible) and takes the default row.

## 4 · Machines

| Machine | Wind-up | Action | Settle | Curve and distance | Sound on the action frame | Reduced | Owner |
|---|---|---|---|---|---|---|---|
| Foundry press (start press, round crusher, and every shop press, all through the same sampler) | the warning (1.5 to 2 s; the trap clock's `tellS` when trapped): **RATCHET 3 up**, ram rises 1 WU per tooth to -3 WU, teeth at 0, 1/3 and 2/3 of the warning, each tooth 40 ms then hold | **DROP 50 ms** from -3 to +30 WU (`TRAVEL_WU`) | contact bounce 30 to 28.8 to 30 WU in 60 ms, then the die stays down for the whole surge; **RATCHET 4 up** over `RISE_S` 0.6 s, 7.5 WU per tooth | lamps unchanged (red 6 Hz warning, amber calm) | warning: hydraulic hiss (exists, on the warning edge); contact: heavy impact plus 60 Hz thump (exists, on the surge edge, which is now the contact frame) | ram stays seated through the warning; full stroke at once (today's rule) | FX-PRESS-RATCHET |
| Foundry blast door | lamps spin for `FOUNDRY_GATE_LAMP_S` 1.0 s (exists) | **RATCHET 3 open** across `FOUNDRY_GATE_GRIND_S` 0.9 s | holds open `DOOR_HOLD_S` 2.6 s; closing is RATCHET 2 for the first two thirds, then the last third DROPs shut in the final 20 % of the close. A door that re-opens mid-close jumps up to a third of its travel on that frame; that is off the ordinary route and left alone | leaves slide `w/2 + open x (w + 2)` as today; only the curve changes | the existing `foundry:gate` cue per phase | same: the leaves travel the same distance in the same time, and the teeth only add holds | FX-DOOR-RATCHET |
| Station work arm (every `station:sideEvent` arm duty) | out: 0 to 0.62 reach in the first 10 % of the event | CATCH 10-14 %, then 0.62 to 1.0 in 14-22 % | hold to 74 %; back: 1.0 to 0.4 in 74-84 %, CATCH 84-88 %, 0.4 to 0 in 88-100 % | two beats each way with a catch between: a clamp that closes in two beats | existing station side-event audio | amplitude x 0.5 (today's rule) | FX-MACHINE-CATCH |
| Station ring 2 | none | **escapement**: every step advances 3 degrees (pi / 60) in 90 ms, about one tick every 1 to 2.5 s, (ease-out), then holds; the step interval keeps today's average speed (`ringRate x 0.7`) | none | ring 1 stays smooth; dock and gate-verdict pulses still change `ringRate` | none (a step is visual; the station hum carries it) | ring 2 does not turn (today's rule) | FX-MACHINE-CATCH |
| Gate departure | aperture swell 0-20 % (exists) | collapse from 55 % (exists) | 450 ms settle (exists) | `resolveGateJumpResponse` unchanged | existing jump audio | half travel (exists) | built; the ride is FX-GATE-TRANSIT (change below) |
| Gate catch on the ship (jump) | 1.0 s wind (FX-GATE-TRANSIT) | 2 escapement arms close on the hull in two beats, 120 ms apart | the throw | arms swing 70 degrees each, DROP 80 ms per beat | clack per beat (`ui_latch` at gain 0.8) | arms close without travel, clacks kept | FX-GATE-TRANSIT (change below) |
| Dock clamps (drawn) | approach | clamp 1 swings 60 degrees in 80 ms (DROP), clamp 2 at +220 ms | 300 ms hull settle | two beats with a catch between | `ui_dock`, then `ui_latch` | no swing, both clacks | FX-DOCK-APPROACH (change below) |
| Apron cargo sled | none | moves at 18 WU/s on its path; stops for the pilot's hull with a 120 ms DROP to rest and a 4 % nose dip | waits, then starts with a 200 ms COCK | instanced, fixed paths | none | same, no dip | FX-STATION-LIFE (change below) |
| Mining drill bit | none | spins while extracting (exists) | spins down | built | built | built | built, no change |
| Foundry crane trolley and jaws | the 2 s amber siren (exists) | jaws trip open 12 WU (`CRANE_JAW_OPEN_WU`) | billet thud (exists) | built | `_onCraneDrop` thud | built | built; no change this pass (foundrySet.js has two open writers) |

## 5 · Bosses

**Arrival** (FX-BOSS-SETDOWN). It is keyed on `capitalBoss:start`, which carries the boss entity's id as `bossId` (src/systems/survivalWave.js, the swarm emit after the champion's spawn receipt; src/systems/missionObjectiveOps.js for Adventure). The boss appears at scale 1.10, which reads from overhead as hanging above the deck. It DROPs to 0.97 at contact with the nose 3 degrees down. It then takes its catches and comes to rest at 1.0. Contact plays `audio:cue` `combat.impact.slam` (recipe `sfx_swarm_slam_thud`) at gain 0.9. The entrance plate, the dimmed lights and the four-note figure belong to PLAY-BOSS-ENTRANCE and FX-BOSS-FIGURES. They run over this motion.

| Boss (encounterId) | Drop ms | Catches after contact (each 90 ms; bounce 3 %, then 1.2 %, then 0.5 %) | Why |
|---|---|---|---|
| Iron Maw `capital_boss_hulk` | 420 | 2 | a furnace hull set on its keel |
| Mirrorjaw Foreman `capital_boss_foreman` | 360 | 1 | the lightest run boss, a quick set |
| The Yardmaster `capital_boss_crane` | 520 | 2 | lowered on its own crane |
| The Anvil `capital_boss_anvil` | 600 | 3 | the heaviest thing in the game lands three times |
| The Forge Regent `capital_boss_regent` | 480 | 2 | set down like a throne |
| any other capital score (Tidal Engine, Manifold Warden, Adventure capitals) | 400 | 1 | |
| Corsair Wing (round 10) | no set-down | | aces fly in; the ordinary materialize (550 ms, 5 % overshoot) stays |

Reduced motion: no scale and no pitch. The contact thud still plays at the drop time.

**Death.** Each boss dies along its seams (dir.bosses.md D1, built by SIM-BOSS-SEAMS: each piece's kick and spin are on the score). The 0.9 s boss hold with the seams lit belongs to FX-LAST-KILL-BEAT. The falling figure belongs to FX-BOSS-FIGURE-FALL. This list adds no second death motion: the pieces are the motion.

## 6 · Interface plates

All times are from the frame the plate is shown. "Contact" is the frame the sound lands on.

| Plate | Wind-up | Action (contact) | Settle | Curve and distance | Sound | Reduced | Owner |
|---|---|---|---|---|---|---|---|
| Round plate `.sf-sj__slam`, Kiln's host plate riding on it, boss card `.sf-sj__card`, mastery stamp `.sf-sj__stamp` | none: it is thrown in | **STAMP**: scale 1.14 to 0.97 in 50 ms (DROP) | 0.97 to 1.015 at 70 ms, 1.0 at 90 ms | no opacity fade (opacity is 1 on frame 1); the mastery stamp also seats its letter-spacing from .24em to .12em on the drop | the round thud `swarm.slamThud` (sub plus stamp click), emitted by src/systems/swarmJuice.js with the slam | cut to rest | FX-SWARM-PLATE-STAMP |
| Boss down `.sf-sj__bossdown` | none | **SLAM**: scale 1.22 at -1.5 degrees to 0.95 at 0 degrees in 80 ms | 1.02 at 110 ms, 1.0 at 140 ms | heavier than a stamp | the boss's falling figure (FX-BOSS-FIGURE-FALL) | cut | FX-SWARM-PLATE-STAMP |
| Kill call `.sf-sj__call`, tally row `.sf-sj__tallyrow` | none | **TICK**: drops 5 px to 0 in 35 ms | rises 1 px at 52 ms, back to 0 at 70 ms | an escapement step; tally rows keep their 160 ms stagger (`TALLY_ROW_STAGGER_S`) | existing call voices | cut | FX-SWARM-PLATE-STAMP |
| Chain broken `.sf-sj__shatter` | none | falls 24 px and rotates 3 degrees in 294 ms | 34 px and 4 degrees at 420 ms, then gone on the last frame | a dropped plate; opacity stays 1 until the last frame | `sfx_swarm_chain_shatter` (exists) | cut, shown still, gone at the end of its life | FX-SWARM-PLATE-STAMP |
| Any of round, card or boss-down leaving into an empty lane | none | **TEAR**: lifts 6 px, rotates -1.2 degrees and is clipped away bottom to top in 110 ms (ease-in) | gone | when another plate takes the lane, the old one cuts on that frame | none (the next stamp carries the sound) | cut | FX-SWARM-PLATE-TEAR |
| Seated chapter plate `.sf-swhud__round > .sf-sj__slam` | | stays `animation: none` | | it is re-parented into the round row, and a moved node restarts its animation | the thud | | unchanged |
| Boss entrance plate (PLAY-BOSS-ENTRANCE) | room lights drop a third in 3 RATCHET teeth over 300 ms | name plate STAMPs at 300 ms (as the round plate); the billing line STAMPs 120 ms later | lights snap back up in one 60 ms step at 1.7 s; bar notches TICK in left to right 40 ms apart, from 600 ms | stencil plate | one relay clack (`ui_latch`) per light tooth, at gain 0.6; the figure on the name stamp | lights step without teeth; plates cut | PLAY-BOSS-ENTRANCE (change below) |
| Level-up hand (the breath) | none | cards deal left to right 70 ms apart; each card STAMPs (scale 1.10 to 0.98 in 50 ms, 1.0 at 90 ms) | a picked card lifts 8 px in 60 ms and the others drop 12 px and cut at 120 ms | repeat deals skip the deal (FX-R-PITCH-TEMPO) and appear at rest | `sfx_deal_a/b/c` per card (exist); `sfx_rare_card` for a rare | at rest, sounds kept | FX-R-PITCH-TEMPO (change below) |
| Kit screens and words (`kit.settle`, `kit.stamp`) | none | thrown in: opacity 1 on the first frame at its stagger, travel 12 px with one overshoot (`cubic-bezier(.3,1.45,.55,1)`) in 130 ms | inside the 130 ms | `kit.stamp` drops from scale 1.06 instead of sliding 4 px | the kit cues (`ui_open`, `ui_tab`, `ui_confirm`) as today | cut (today's rule) | FX-KIT-THROWN-IN |
| Kit screen leaving (`.sf-screen--exiting`) | none | lifts 6 px in 90 ms (ease-in) and is gone at 90 ms; no fade | screenManager removes it at 200 ms as today | | `ui_back` as today | cut | FX-KIT-THROWN-IN |

## Jobs (group `motion-list`)

| Board | Job | Priority | One owner file |
|---|---|---|---|
| ui | FX-SWARM-PLATE-STAMP | 8 | src/ui/swarmJuiceHud.js |
| ui | FX-SWARM-PLATE-TEAR (after the stamp) | 9 | src/ui/swarmJuiceHud.js |
| art | FX-WINDUP-POSES | 10 | src/render/shipMicroMotion.js |
| art | FX-PRESS-RATCHET | 12 | src/render/arenaSets/foundryStartPressMotion.js |
| art | FX-DOOR-RATCHET | 13 | src/render/arenaSets/foundryDoorMotion.js |
| art | FX-BOSS-SETDOWN (after FX-WINDUP-POSES) | 16 | src/render/shipMicroMotion.js |
| ui | FX-KIT-THROWN-IN | 30 | styles/kit.css (with src/ui/kit/motion.js) |
| art | FX-MACHINE-CATCH (after FX-STATION-LIFE) | 38 | src/render/infrastructureMotion.js |

The order is the director's: the read first (the Swarm glass and enemy wind-ups), the Foundry next because it must meet the bar before another place gets art time, and stations last.

## Changes to existing rows (lead applies)

- **FX-SHIP-BODY-LANGUAGE:** use section 2's numbers. Item 1: set `BRAKE_DIVE_PITCH` to -0.105 (6.0 degrees). Change the assert in test/ship-micro-motion.test.mjs "throttle load: braking dips the nose..." only if it pins the old value; today it asserts `< -0.02`, which still holds. Item 3, the latch: yaw toward the anchor of light 9, medium 6, heavy 3 and capital 0 degrees (`hullClassForMass`), with 70 ms COCK, 50 ms CATCH and 260 ms ease-out (divided by `rec.pace`), on an authored start time with its own `craftCosmeticSettled` guard line. Item 4, hit handedness, belongs to FX-R-VISCERAL-AXIS: drop it here so two rows do not write the same seed. Item 5, held alive: yaw +/-10 degrees at 2.5 Hz and roll +/-6 degrees at 1.7 Hz, both sampled in 0.1 s steps (`Math.floor(simTime * 10) / 10`), with one RCS puff on the pull side every 0.18 s through `emitRcsPulse`. Reduced motion: x 0.3, puffs kept.
- **FX-HIT-WEIGHT:** keep its numbers (50 ms hold, 0.15 HL snap, 120 ms back, x 2 above a Concussion shot, 90 ms kill hold). They are section 2's hit row.
- **FX-R-VISCERAL-COMFORT:** the reduced-motion factor stays 0.3 everywhere, matching section 0, so this row and FX-WINDUP-POSES agree.
- **FX-WORK-KIND-LOOKS:** the part motions on the wind-up, over the `data.swarmSpecialist` windup phase (`phaseStartedAt` to `phaseEndsAt`). Tug jaws `MOTION_TUG_JAW_PORT/STARBOARD`: RATCHET 2 open to 35 degrees each, then CATCH; on active, the jaws DROP shut in 80 ms. Stamp arm `MOTION_STAMP_ARM`: RATCHET 3 up from 0 to 90 degrees, then on active a DROP from 90 to 0 degrees in 80 ms, a 6 degree bounce over 60 ms, and rest; the "ka-chunk" lands on the drop. Scale pan `MOTION_SCALE_PAN`: DROP 25 degrees down in 300 ms, then two pendulum swings of +/-6 and then +/-3 degrees at 1.6 Hz, and rest. Welder arms `MOTION_WELDER_ARM_PORT/STARBOARD`: COCK 15 degrees down over the wind-up, held while active. Reduced: x 0.3, no swings.
- **PLAY-BOSS-ENTRANCE:** section 6's boss entrance row. The lights drop a third in 3 teeth over 300 ms, each tooth one `ui_latch` at gain 0.6. The name plate STAMPs at 300 ms (90 ms, scale 1.14 to 0.97 to 1.015 to 1.0, no fade). The billing line STAMPs 120 ms later. The lights snap up in one 60 ms step at 1.7 s. The bar's notches TICK in left to right, 40 ms apart, from 600 ms. Reduced: lights step once, plates cut.
- **FX-DOCK-APPROACH:** clamps swing 60 degrees in an 80 ms DROP. Clamp 2 lands 220 ms after clamp 1, matching `DOCK_CLAMP_SECOND_S` in shipMicroMotion.js so the hull's two-beat clonk and the drawn clamps agree. Sounds `ui_dock` on clamp 1 and `ui_latch` on clamp 2. Undock: both clamps open together in 120 ms (COCK), and the hull drifts clear.
- **FX-GATE-TRANSIT:** the catch is two escapement arms, 70 degrees each, closing in an 80 ms DROP 120 ms apart, one `ui_latch` clack at gain 0.8 per arm. The wind is 1.0 s, with the gate's ring 2 stepping at 4x its escapement rate (FX-MACHINE-CATCH's `escapementAngle`). The throw: arms open in one 60 ms step on the launch frame.
- **FX-STATION-LIFE:** a cargo sled stops for the pilot's hull with a 120 ms DROP to rest and a 4 % nose dip, waits, and starts again with a 200 ms COCK. Sleds move at 18 WU/s.
- **FX-R-PITCH-TEMPO:** first deal of a breath: cards STAMP left to right 70 ms apart (scale 1.10 to 0.98 in 50 ms, 1.0 at 90 ms, no fade). A repeat deal shows the cards at rest (this row's "skip the entrance flourish"). Pick: the card lifts 8 px in 60 ms; the others drop 12 px and cut at 120 ms.
- **FX-FOUNDRY-PRESS-SHOP-MOTION:** no change. Its shop presses use `sampleFoundryStartPressMotion`, so FX-PRESS-RATCHET's teeth reach them for free.

## Disagreements, each built on the call anyway

- The seed asks for a 600 ms Wasp dip. The enemy bible keeps the Wasp at 15 ticks "under the floor by design", and 03_COMBAT section 9 asks every attack to telegraph for at least 0.6 s. Presentation follows the sim, so the dip plays over 15 ticks today.
- The seed says the round plate "stamps down in 90 ms with a 40 ms overshoot". Read plainly that is 90 + 40. It is built as 50 ms to contact plus 40 ms of overshoot (90 ms in all), so the contact lands on the thud the sim plays with the plate.
- The packet lists an idle motion for every ship. The code law is "nothing bobs", so ship idle is still, and the ticking at rest belongs to machines.
- The packet says to tear off every plate. Kill calls and pops cut instead: at a pack kill rate a tear on each would be a stutter, and nothing replaces them.
