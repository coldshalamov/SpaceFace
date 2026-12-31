# The enemy bible

> **21 December 2026.** The numbers, words and order in [the hit game](dir.hit-game.md) win over this sheet. Bruiser weighs 150 in Swarm. Lancers debut in round 7. Read weights from the live ship.

**Player gets:** a pilot can tell what each ship in a pack is for at a glance, and has a favourite thing to do to each one. Five new kinds (Picket, Tug, Stamp, Scale, Welder) each fill a role nothing else fills, and each one hands the pilot a new way to turn the thing trying to kill them into ammunition.

**Files:** this brief touches no source. Its seventeen new jobs (group `enemy-bible`) name their own files. The fixes to the existing cast go through rows already on the board; the changes are listed at the bottom.

**What to check in play:** play one Swarm run to round 24 in the Foundry and watch each pack for three seconds before acting. Name every ship's job from its shape alone. When the hull starts its tell, you should know what is coming and which verb answers it. In rounds 12, 16, 18, 21 and 24, the new kind should arrive alone on the debut beat, read on sight, and give you one obvious abuse. No round gets more bodies than its budget (`SWARM_ROUND_BUDGET`, src/data/swarmCourseCast.js:70); a new kind always replaces a body and never adds one.

## The calls, and what each one costs

| Call | Tradeoff named |
|---|---|
| Five new kinds take the Swarm roster from 15 to 20. Each debuts in place of a body in an existing round. No round budget, opening burst (19-24) or concurrency changes. | Variety against R19's "few kinds". Each kind earns its slot with a role nothing else fills. Frame cost is unchanged because head count is unchanged. Each new kind's brain is a doctrine plus one small verb (the Warden's pattern), never a new brain. |
| The Jackal owns the round 8 debut. The Picket arrives alone in round 12. | The player learns to turn mines on their owners before meeting a moving warhead. |
| One round 12 escort gives up its slot to the rack. Leave it out of the reinforcement stream. | All three freight riders keep their seats. At weight 2, a six-seed check produced up to eight launchers in round 14 and three beside the Big Swarm boss in every round 20. |
| Silhouette is the primary read and hue is secondary. Hostile trim stays in the warm family (src/data/palettes.js:148). | Clarity against palette law. Seven of fifteen hues are already red-orange, so every kind gets a single part that names its job, sized to read at 1280x720 at fight zoom. |
| Every special state is run-only, stored on `entity.data` (the `data.swarmSpecialist` view the Warden already uses). Old saves lack the field and the view is created on first use. No migration. | Simplicity against persistence. Swarm hulls do not outlive their run. |
| The new kinds' verbs go into the one specialist system: `SPECIALIST_PLANS` rows, branches of `applySpecialistCounterplay`, the `data.swarmSpecialist` view, and `swarmSpecialistVisuals.js`. | One system against five. Nothing new is registered in the schedule. |
| Room variants are what each room's law does to the kind, not reskins. | Spectacle against build cost. Every cell is a consequence of a law that is already live or briefed (Foundry crushers and billet; the Lagrange well and the sling band at 1.6x; Cryo freeze, warm wrecks and the six-shard shatter). |

## 1 · Role, job, shape, tell

Masses are Swarm masses (src/data/swarmCharacter.js). A heavier hull moves less under every verb. `Job` is the `ENEMY_JOBS` row. A tell is at least 0.6 s (36 ticks), always on the hull, never a ring.

| Kind | Role | Job | Shape rule at 1280x720 (the part that says what it will do) | Tell: shape · sound · time |
|---|---|---|---|---|
| Wasp 16 | Mob | rush | Small dart with twin stub guns. It reads by count, never alone. | Engine flare · flyby buzz · 15 ticks (fodder chip fire, under the floor by design) |
| Dart 16 | Bomb | burst | Spike with a fuse cap on the nose. The cap is the bomb. | Cap blinks at 2 Hz, then goes solid · rising fuse hiss · 40 ticks |
| Lancer 24 | Sniper | reach | One needle barrel at least 1.5x the hull length. The barrel points at the shot. | Barrel lights along its length, thin aim beam · rail charge whine · 36+ |
| **Picket 30** (new) | Launcher | reach | Small body under a two-cell missile rack, lids standing half-open over two missiles. A bare engine block at the back is the glass stern. | The reach job's hull tell on its charge cue (`ENEMY_JOB_TELL.reach`: barrel light and the ranged-charge voice, through the doctrine's `weapon_charge`), under two always-lit red missile nose lamps · 36+ ticks |
| Bruiser 160 | Ram | wall | A 1.6x block with a plough prow. The prow points along the charge. | Prow lamps go white, backs off 10 WU · low commit growl · 36+ |
| Zealot 17 | Bodyguard | wall (PLAY-ENEMY-TELLS) | Half-moon shield with a small capsule and exposed drive behind it. The shield faces you while it guards. | Shield swings forward, lit magenta · choir hum · 36 |
| Warden 96 | Umbrella | deny | Bulwark with two shield wings. Open wings mean the link is up. | Wings open 35°, link reaches a packmate · screen hum · 36 |
| PD Screen 75 | Flak | deny | Pod hull with two flak drums on top that track what you hold (new model, FX-PD-SCREEN-HULL) | Drums spin up, tracer test-fire · flak chatter · 36 |
| Jackal 58 | Minelayer | deny | Squat body with rear mine gates. Open gates mean mines. | Gates open, three blinking mines in a line · mine beeps · 36 |
| Corsair 36 | Ace | skirmish | Blade hull with a long prow and two slung guns. The prow line is the pass. | Charge line off the prow, wing dip · flyby rip · 36 |
| Reaver 60 | Caller | skirmish | Open truss rig with a call mast amidships. | Mast strobes three times · two-note horn (pack_call) · 36 |
| Ghost 22 | Ambusher | seize | Ink-violet wasp. While cloaked only its shimmer edge shows. | Shimmer tightens, decloaks 0.6 s before the strike · glassy ripple · 36 |
| Cutter 62 | Jammer | deny | Box hull with an EMP dish on the nose. The dish's facing is the cone. | Dish glows · capacitor whine climbs · 60 ticks |
| Lawman 140 | Duelist | wall (Swarm) | Plated wedge with a wide front plate. The plate side is the armoured side. | Prow lamps white, two siren chirps · 48 ticks |
| Tether Raider 78 | Hook | seize | Rig with a harpoon drum (new model, FX-TETHER-RAIDER-HULL). The drum spins before the shot. | Drum spins, harpoon tip lights · ratchet clicks · 45 ticks |
| Anchor 420 | Sink | deny | Ring hull with three vanes. Open vanes mean the well is up. | Vanes open, ring spools · field drone · 36 |
| **Tug 90** (new) | Wrecker | deny | Stubby hull with a wide push-plate and two jaw arms at the nose. Jaws forward mean it is fetching. | Jaws open, two amber bars reach for a wreck · winch reel whine · 48 ticks |
| **Stamp 18** (new) | Notary | source | Clerk drone with one long stamp arm over its back, rubber block on the end. | Arm raises to vertical · double "ka-chunk" · 54 ticks |
| **Scale 40** (new) | Ballast | wall | Weighbridge drone trailing a round pan behind it on a short chain (under the hull it would be invisible from above), with an 8-tick dial on its back. | Pan swings down 25° on its chain · chain clank · 48 ticks |
| **Welder 44** (new) | Medic | source | Low hull with two torch arms ahead. The lit torch tips are the weld. | Torch tips flare white · gas pop and crackle · 48 ticks |

Bosses are in DIRECT-BOSS-SHEETS. Brood families keep their own surface (src/data/swarmBrood.js). Two brood families sit near the new kinds: the Scale is the ammunition, and the Glassback is the target that only ammunition kills. The two pair up and do not overlap.

Adventure-only kinds (one line each, built by their encounter owners): **Scissorwake** Cutter of ropes (skirmish; telegraphed scissor pass; Pin it mid-pass). **Kilnback** Furnace tug (wall; heat lane from the nose; tow it into its own heat). **Mothlight** Lamp (deny; a lure light that drags your aim; shoot the lamp, not the moth). **Pallet Jack** Lifter (seize; forks under your cargo; Shove the forks). **Iron Kraken** Grappler (wall; boss-class; DIRECT-BOSS-SHEETS).

## 2 · What each verb does to it

The roll is the break roll (PLAY-BREAK-ROLL): 0.45 s, 1.2 hull widths, breaks a missile lock. **Bold** is the favourite: the verb a player should want to use on that kind.

| Kind | The Rope | Telekinesis | Pull | Shove | Pin | Bomb | The roll |
|---|---|---|---|---|---|---|---|
| Wasp | **Swing one through its pack** | Orbit three, throw as a volley | Reels a pack into a clump | Scatters, each a missile | Overkill | Clears a clump | Out of a strafe |
| Dart | **Swing it lit into the pack** | Hold the lit fuse at range | Dangerous: brings the bomb in | **Sends it home to blow on them** | Holds it to pop alone | Chain-pops every Dart nearby | Past its ram |
| Lancer | Close on the Rope, then swing it | Throw it into its own aim line | Drags it off its perch | Knocks it off aim mid-charge | **Pin it during the charge: the shot goes wide** | Fine at range | Under the rail shot |
| Picket | Turn the hull to expose its engine | A box throw of live missiles is a follow-up | Pulling missiles is a follow-up | **Turn the pair against the rack** | Parking a missile is a follow-up | A clean shot stops a missile. The exposed stern takes 3× damage | **Roll to break the lock** |
| Bruiser | Too heavy to swing; tow it into a crusher | Barely moves (160) | Moves you, not it | Stops a charge dead | Brief stall | Little effect | **Sidestep the charge and let it ram its pack** |
| Zealot | Peels it off its ward | Orbit it, expose the ward | Pulls the guard away | **Shove it off its post** | Holds the vane away from you | Light, flies far | Through the screen gap |
| Warden | Drag it out of link range (300) | Heavy, slow orbit (96) | Breaks the link by distance | **Shove it 300 WU out and the link drops** | Pins it out of range | Its shield soaks; aim past it | Off its screened line |
| PD Screen | Swing it into its own pack | Its drums shoot what you hold | Fine | Fine | **Pin it, then throw big past it** | Its drums shoot the bomb | Through tracer gaps |
| Jackal | Tow it over its own mines | Throw its mines back | **Pull its mines into the pack** | Shove the pack onto the mines | Holds it mid-drop | Sets off its own minefield | Through the mine line |
| Corsair | Hook it mid-pass and swing it | Light, flies far (36) | Off its pass line | Reverses its pass into the pack | **Pin it mid-pass** | Wide kill | **Sidestep: it hits what is behind you** |
| Reaver | Swing the caller into its Wasps | Orbit the caller away | Pulls it from cover | Into its own pack | Silences the horn early | Wasps scatter | Out of the press |
| Ghost | Roping it reveals it | Reveals it while held | **A field reveals and holds it** | Out of the shadow | Holds it visible | Reveals on hit | Off its strike |
| Cutter | Haul it out of its cone | Throw it from range, outside the cone | Fine | **Shove it round so the cone faces its pack** | Dish stays pinned off you | Fine | Out of the cone |
| Lawman | Tow it into a crusher | Heavy (140) | Moves you | Barely; aim at the rear | Holds the plate side away | **Rear takes 1.25x** | **Get behind the plate** |
| Tether Raider | **Tow it into its own hazard** (its cable on you) | Throw it before the shot | Snaps its cable early | Before the hook | Holds the drum away | Fine | Boost through the cable |
| Anchor | Too heavy (420) | Too heavy to orbit (330 cap) | Moves you | Stalls the spool | Brief | **Its well pulls whatever it catches: bomb inside the ring** | Out of the ring |
| Tug | **Rope its barge and it lets go; swing the barge into it** | Steal its barge | Pulls the barge off its jaws | Shoves the barge back into it | Pin the barge: it stalls | Kills it mid-tow; the barge keeps moving | Around the cover |
| Stamp | **Rope it and it stamps you: VALID, your guns x2** | Hold it and it still stamps you | Pulls it off its client | Off its client | Holds the arm down | Light, flies far | Off a VALID gun |
| Scale | **Hold it (Rope, telekinesis or Pin) and it gains weight; throw it at 280** | Same, up to 280 (under the 330 cap) | Light until held | Knocks the ballast loose | Counts as a hold | Ballast drops | Under a heavied ram |
| Welder | **Rope it and it turns its torches on you: it repairs you 3 hull/s for up to 6 s, a live club on your Rope** | Throw it away from its patient | Off its patient | Breaks the weld beam | Stalls the torch | Kill it first | Off a mended charge |

## 3 · Leftovers, Kiln, rooms

Every Swarm kill already leaves a wreck at the victim's real mass (aftermathWrecks `boundedVictimMass`) plus one arena shard. "Leftover" names what that wreck is good for. Kiln speaks only in the Pit. Lines are 8 words or fewer and dry. For the fifteen existing kinds the line is spoken the first time in a run that the kind is thrown and kills something: a row in CONTENT-KILN-LINE-BANK's first-thrown-kill table, which already owns the Wasp and Dart lines. For the four work kinds the line is spoken on the abuse moment's event.

| Kind | Leaves as ammunition | Kiln (first thrown kill, or the abuse moment) | Foundry | Lagrange | Cryo |
|---|---|---|---|---|---|
| Wasp | A pebble wreck, the perfect first throw | "That was his friend." (the bank's) | Bowl them into a crusher lane | Sling band: one throw clears a lane | Frozen, they shatter into six shards |
| Dart | Pops where it dies | "Return to sender." (the bank's) | Billet plus Dart: a room wipe | The well drags lit Darts inward | Cold slows the fuse |
| Lancer | A long light wreck | "Rock beats rifle." | Shoots across the conveyor gaps | Perches on the rim of the well | Long sightlines down the cold channels |
| Picket | A light wreck; its last pair still flies (4 s of fuel) | "Mail's in." | Racks the far wall | Seekers curve round the well | Seekers lose lock on warm wrecks |
| Bruiser | A 160 hull: a wall you can move | "Big ones fall loud." | **Into the crusher** | Charges bend round the core | Frozen, its plates shatter |
| Zealot | A light crescent | "Bodyguard, meet body." | Guards the billet's target | Drifts in, guard broken | Thaws slowly; shield stuck |
| Warden | A 96 shielded wreck | "No more umbrella." | Link crosses the rail | The well stretches its link to breaking | Link dims in the cold |
| PD Screen | A 75 pod, drums dead | "Shot down? Not that one." | Its drums can't shoot the billet | Tracers bend in the well | Fires at frozen shards |
| Jackal | Its unarmed mines stay, throwable | "Mined his own business." | Mines ride the conveyor | Mines fall into the throat | Mines freeze inert until warmed |
| Corsair | A blade wreck that spins | "Ace. Was." | Passes under the crane | Slingshots off the band | Overshoots on cold helm |
| Reaver | A 60 truss wreck | "Caller's down. Watch them run." | Calls from behind cover | Its pack scatters into the well | Pack huddles on warm wrecks |
| Ghost | A faint wreck | "Found him." | Hides in furnace glare | The well's light shows the shimmer | Frost outlines it |
| Cutter | A 62 box; the dish is dead | "Customs closed early." | Its cone blanks the billet stencil | Cone warps near the core | Cold hull, slower dish |
| Lawman | A 140 plate | "Assaulting an officer. Counted." | Plate against the crusher | Plate faces the core | Plate frosts brittle: thermal shock |
| Tether Raider | A rig with cable attached | "Hooked on his own cable." | Hooks you onto the rail | Hooks you toward the throat | Cable freezes rigid |
| Anchor | A 420 ring that keeps pulling 2 s | "His pull. Your aim." | Its well drags billets | Two wells fight | Its well gathers frozen shards |
| Tug | Its barge, still moving | "Salvage rights: yours." | Parks plates in the crusher lane | Drags wrecks out of the throat | Hauls warm wrecks as heaters |
| Stamp | An 18 clerk; the stamp is dead | "Paperwork's in order." | Stamps the billet crew | Drifts on the band; stamps whatever passes | Ink freezes: stamp 1 s slower |
| Scale | Its wreck at death mass, up to 280 | "Heavy is honest." | **The best thing to throw at the Bruisers** | The sling band makes 280 mass a meteor | Frozen Scale shatters into six heavy shards |
| Welder | A torch hull | "Free repairs. Don't tip." | Welds the billet crew | Its patient drifts into the throat mid-weld | Its torch warms frozen allies |

## 4 · The five new kinds, built

All four work kinds are Pitborn yard machines (`faction_pitborn`, the faction whose graffiti is "Heavy is honest.") on doctrine `escort_screen` (they stay inside the flight). Their verb runs from a new `SPECIALIST_PLANS` row and a branch in `applySpecialistCounterplay` (src/ai/specialistCounterplay.js:375). That function is reached from `publishDoctrine` (src/systems/tacticalAI.js:505) on each hull's think ticks, and only for hulls that `swarmSpecialistKind` names, so every rate is scaled by the ticks elapsed. Each writes `data.swarmSpecialist = { kind, phase: 'idle'|'windup'|'active'|'recovery', phaseStartedAt, phaseEndsAt, targetId, targetX, targetZ }`, the view that `swarmSpecialistVisuals.js` already reads. A roped hull does not think (src/ai/core/brain.js gives it the `grip` owner), so the three kinds whose abuse happens while roped carry `whileHeld: true` on their plan row and run through SIM-HELD-SPECIALIST-THINKS. Existing specialists keep "held means stunned". It reaches the renderer through src/data/swarmSpecialistPresentation.js, which FX-WORK-KIND-LOOKS widens. Each kind emits two events: its tell start and its abuse moment. Every clock is a `state.tick` count. No `Math.random`.

The hulls are sized so that each kind lives long enough to be seen doing its job without becoming a sponge. They sit on today's ladder: the Stamp (50) is the paper one, beside the Zealot (55). The Scale (110) matches the Jackal (110). The Welder (130) sits just above the Reaver (120). The Tug (160) is the tough one, still far under the Warden (420) and the Bruiser (280).

| Kind | Numbers | Its loop | The abuse |
|---|---|---|---|
| **Picket** `picket` | Base hull 60, armor 8, no shield, mass 30, radius 15, Swarm speed 55. Front 160° takes 0.5× damage and rear 120° takes 3×. `faction_reach`, `ranged_disengager`, `wpn_missile_rack_m`. | The ordinary 360 WU post is outside the arena view. Swarm uses the 120 × 70 WU waiting ellipse and the 150 × 80 WU firing ellipse. Two lit cells share a 36-tick warning. The second still needs a clear lane and a lock 15 ticks later. A fresh pair takes at least six seconds. | Break the line with cover, roll, shoot the missile, Shove the pair back or close on the bare stern. |
| **Tug** `tug` | hull 160, armor 40, shield 40, mass 90, radius 19, sheet speed 70 | 240 ticks after each recovery: picks the nearest wreck or asteroid within 260 WU, mass 20-400, speed under 60 wu/s, not held by the pilot (ties to the lower id). Windup 48 ticks, then `active` for at most 600 ticks. While active it pushes the barge toward the cover point (80 WU from the Tug toward the pilot): desired velocity = error x 2, clamped to 90 wu/s; impulse = barge mass x (desired - velocity) x 0.08 x min(4, ticks since the last push). | The moment the pilot holds the barge (Rope or telekinesis), the Tug lets go and stalls in `recovery` for 90 ticks (`swarm:tugBargeLost`). The pilot is now holding a ready-made throw at the Tug. |
| **Stamp** `stamp` | hull 50, armor 6, shield 30, mass 18, radius 11, sheet speed 85 | Every 420 ticks: windup 54 ticks (arm raises), then stamps the packmate within 240 WU that has the highest `hullMax`: `data.validStamp = { until: tick + 600 }`. While stamped, that hull's guns deal x2 (`swarmWeaponDamageScale`). | Rope it or hold it in telekinesis and it stamps the pilot every 54 ticks instead (`until: tick + 600`). The pilot's guns deal x2 while stamped (`swarm:stampStolen` the first time). |
| **Scale** `scale` | hull 110, armor 28, shield 40, mass 40, radius 14, sheet speed 75 | 360 ticks after each recovery: windup 48 ticks (pan drops), then hangs ballast on the packmate within 200 WU with the highest `hullMax` (never a boss): that hull's mass +120 for at most 480 ticks. Ballast drops when the Scale is held, when its speed changes by 30 wu/s or more between two thinks (a Shove or a hit), or when it dies (`expireScaleBallast` runs on the client). | Held by the pilot (Rope, telekinesis orbit or `status_pinned`): its own mass grows 0.5 per tick (30/s) from 40 to 280, keeping its velocity. After release it holds that weight 360 ticks, then sheds 1 per tick back to 40 (`swarm:scaleFull` when it reaches 280). |
| **Welder** `welder` | hull 130, armor 30, shield 50, mass 44, radius 16, sheet speed 80 | Every 180 ticks after recovery: picks the most-damaged packmate within 260 WU (lowest `hull/hullMax`, under 0.95, never a boss), windup 48 ticks (torch flare), then repairs 6 hull/s for 240 ticks, never above `hullMax`. Breaks off if the patient leaves 300 WU. | Pilot ropes it: the Rope is the seam (no new attachment). It repairs the pilot 3 hull/s while roped, for at most 360 ticks (`swarm:welderSeam`, a white weld beam down the Rope), then its torches cool for 180 ticks. Meanwhile it is a live club on the end of your Rope. |

Debut packages (each replaces one body; the opening sum per round is unchanged):

| Round | Kind | Package | Taken from |
|---|---|---|---|
| 12 Delivery | Picket | `P('picket', 1, { debut: true, role: 'elite' })` on the tick 240 debut beat | Corsair 3 becomes 2. All three Reavers still ride the freight. |
| 16 Rush Hour | Tug | `P('tug', 1, { debut: true })`; stream `W('tug', 2)` | Dart 3 becomes 2 |
| 18 Highway Robbery | Stamp | `P('stamp', 1, { debut: true })`; stream `W('stamp', 2)` | Wasp 9 becomes 8 |
| 21 Overtime | Scale | `P('scale', 1, { debut: true })`; stream `W('scale', 3)` | front Wasp 6 becomes 5 |
| 24 Everything Must Go | Welder | `P('welder', 1, { debut: true })`; stream `W('welder', 2)` | Wasp 5 becomes 4 |
| 26 Return to Sender (planned) | Picket ×8 | The future paint round needs a launcher line and tested spent-missile handling. | The current Lancer and Warden encounter stays in place until that round is playable. |

Sheet rows (silhouette and hue pairs are unique): Picket `missile_rack` 0xc06bff light/light ['hull']; Tug `push_plate` 0x9a6a3a medium/medium ['hull','armor']; Stamp `stamp_arm` 0xff2d6f light/light ['hull']; Scale `weigh_pan` 0xc9a227 medium/medium ['hull','armor']; Welder `torch` 0xd8ff3a medium/medium ['hull','armor'].

## Jobs (group `enemy-bible`)

| Board | Jobs |
|---|---|
| art (7) | FX-PICKET-HULL p11, FX-TETHER-RAIDER-HULL p16, FX-PD-SCREEN-HULL p20, FX-TUG-HULL p30, FX-STAMP-HULL p31, FX-SCALE-HULL p32, FX-WELDER-HULL p33. They are chained because a Forge publish rewrites shared package files. Each registers its new body (a parts-manifest row and a render-package pilot) before its first publish, then regenerates the asset index and cooked places. The Picket has no moving parts; the four work kinds each have named motion groups. |
| engine (1) | SIM-HELD-SPECIALIST-THINKS p29: the event bus for the specialist verb, and a roped hull runs a verb marked `whileHeld` |
| design (8) | CONTENT-PICKET-DEF p12 (enemy row and job) → CONTENT-PICKET-KIND p12 (sheet, roster, round 12). The chain PLAY-TUG-BARGE p30 → PLAY-STAMP-VALID p31 → PLAY-SCALE-BALLAST p32 → PLAY-WELDER-SEAM p33 (they share specialistPlans.js and specialistCounterplay.js; the Tug row writes all four briefs in swarmSpecialists.js). Then, after the looks and sounds, CONTENT-WORK-KIND-DEFS p35 (enemy rows and jobs) → CONTENT-WORK-KINDS p35 (sheet, roster, debuts), so each kind debuts with its tell already drawn and heard. |
| art, render (1) | FX-WORK-KIND-LOOKS p34 (render file plus the presentation projection), after PLAY-WELDER-SEAM and FX-WELDER-HULL |
| sound (1) | FX-WORK-KIND-SOUNDS p34, after PLAY-WELDER-SEAM |
| ember (1) | CONTENT-KILN-KIND-LINES p36 (text rows in the Kiln bank) |

## Changes to existing rows (lead applies)

- **PLAY-ENEMY-TELLS:** the calls it asks the builder to make are made here. Reaver: skirmish, tell `pack_call` (mast strobe and two-note horn), answer "Kill the caller." Tether Raider: seize, `rope_shot`, "Tow it in." Patrol Lawman: wall in Swarm, a new tell `prow_lamps` (48 ticks), "Get behind it."; give the sheet row `tellId: 'prow_lamps'` and change the silent list in test/swarm-character.test.mjs:102 to `['wasp_swarmer']`. Customs Cutter: deny, the dish glow and whine over 60 ticks on the hull (not the ring), "Leave the cone." Foreman: DIRECT-BOSS-SHEETS. Every sheet `counter` and `counterHint` takes the section 2 favourite in player words. `ENEMY_JOB_WORDS.reach.answer` (src/data/enemyJobs.js:28) becomes 'Break its line with a rock, or close on the Rope'.
- **SIM-SEEKERS-ANSWERED** gives the Picket the sole enemy seeker rack in Swarm. Only arena loadouts drop the occasional missile racks on Reavers, Jackals and Zealots. Keep Adventure equipment, the Lancer’s rail, and player racks intact. Each missile clears the lid at 90 WU/s plus launch motion, accelerates to 240, turns at up to 1.4 radians/s and burns for four seconds. Limit active locks to three. Each strike deals 30 raw damage once. A returned kill pays the room rate once and emits `swarm:returnToSender`.
- **Play check** in round 12 with a starter Kestrel. Watch the rack close and charge before the pair leaves alternate cells. Track the first missile with one direct pulse and roll away from the second. A shot wide of the lane lets it through. The old two-hit rule let at least one missile through in seven of seven tracking trials because the alternating barrels cross a narrow target at different times. Shove once after the second launch to watch two cyan returns. Put a rock between the shots to block the first and cancel the second. Slip behind the launcher under thrust and compare engine damage to a nose hit. `test/picket-fight.test.mjs` exercises these controls with no upgrade needed.
- **Follow-ups** include catching live seekers with Pull, Pin and a telekinesis box, roping spent missiles, and heat-three Adventure pursuit. Give each its own flight check before teaching it.
- **CONTENT-KILN-LINE-BANK:** key the run's first-thrown-kill rows by the thrown body's enemy id (as the ledger's `by` field does, dir.rounds-foundry.md A4), so that CONTENT-KILN-KIND-LINES can add one row per kind. Subscribe once to every event key in the table, so that a row added later is heard without a code change.
- **CONTENT-ROUNDS-FOUNDRY-NEW-ROWS** should introduce eight Pickets only with the future round 26 paint rule. A line of missile racks needs cover and staggered locks before that change.
- **PLAY-ROUND-RETURN-TO-SENDER:** the flourish reads `k.loot === 'picket'`.
- The Foundry, Cryo and Lagrange briefs share the round 12 cast and the later round 26 proposal.
- **FX-49:** use section 1's shape and tell columns as the tell targets for the kinds it touches.

Disagreements, each built on the call anyway:
- R19 says kinds are few. This brief takes Swarm to 20 kinds because each new one fills a role nothing else fills, and no round grows.
- The Welder and the Stamp want an eighth job, support ("kill the helper first"). They are built on source.
- The packet seeds the Scale as "pinned". The Rope and telekinesis count as holds too, because a hold the pilot cannot see is not a mechanic.
- The job rule caps source files at 4. The enemy row and job (enemies, enemyJobs) land first in their own rows (CONTENT-PICKET-DEF, CONTENT-WORK-KIND-DEFS), because no test ties them to the roster. The sheet, roster and debut (swarmCharacter, swarmMode, swarmCourseCast) land together, because test/swarm-character.test.mjs:36 and test/enemy-job-tells.test.mjs:31 fail otherwise. PLAY-TUG-BARGE writes all four work-kind briefs in swarmSpecialists.js, so the Stamp, Scale and Welder rows stay at four source files.
