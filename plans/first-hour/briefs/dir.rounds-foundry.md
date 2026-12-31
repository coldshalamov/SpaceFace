# Round sheets · the Foundry

Use [the current first fight](../../../build_map.md#swarm-fight) to choose work. This sheet covers the ordinary Foundry. [Big swarm](../BLOOD_FOUNDATION.md#which-fight) replaces many ships with light fighters. The staged level deals its own rooms. Compare those routes separately.

## The first six decisions

1. **Ten Wasps** • Shoot a hole through the gate, hit the pack with Plow or take a Wasp on the Rope. Can you carry the fire through the gap?
2. **Second Helpings** • Read the second flare and turn. A late turn should cost shield and still leave room for recovery in ordinary Swarm.
3. **Hot Potato** • Send a Dart into the line behind it. Break the Reaver’s call before its Wasps arrive or let them in and scatter its pack.
4. **Mind the Gap** • Fight at the bare stern or take eight Wasps through the bow. Let the moving sled pass before releasing.
5. **Iron Maw** • Take the opening at the hot barrel. After the broadside, box a spent shell and throw it into the moving jaw. Can you spot both openings with the Rope attached?
6. **The Charge** • Dodge off the painted line. Put a bank or another Bruiser behind you. Can you see why the wreck becomes heavy again when you let go?

### Compare the same pilot

Run `node scripts/ci/look.mjs hold aim delay rope` to read four [pilots](../../../docs/GAME_EVIDENCE.md) from one capture. Add `--json` for controls, tracking onset, damage, cards and any surviving enemies. For the measurements below add `--run=53000267826` while the [archive](https://github.com/coldshalamov/SpaceFace/actions/runs/53000267826) lasts. A fresh checkpoint starts clean. Continuous flight carries cards, damage and loose bodies.

| Question and evidence key | What happened on `1e56957a34` with seed 73311 unless noted |
| --- | --- |
| Keep holding or track? · `hold`, `aim`, `delay` | All three [Hornets](../../../test/helpers/swarmOpeningFlight.mjs) cleared R1 in 153 ticks. After 50 seconds of R2 the pilot holding one line had taken 255 damage and an unhurt Raider was still 84 WU away. Tracking immediately cleared R2 in 1,398 ticks without damage. Waiting 23 seconds cost 97 damage and took 1,797 ticks to clear. Both turns survived R3. Repeat with the same starting aim. |
| Is there time to recover? · `big`, `big-recover`, `big-delay` | Same revision. Immediate tracking cost 256 damage in R2. Waiting two seconds cost 271 and left 163 hull. The 23-second pilot died in R2 after just 267 ticks, before turning. Judge the warning against the short delay. |
| Does the fight follow? · `gate`, `approach` | On seed 4242 the parked pot did zero damage for eight seconds even after a tap or a crate catch. On 73311 eight of ten Hitch routes met all six checks. North saw the pack at 4.90 seconds. South waited 7 seconds. Northeast saw one ship at 4.88 but no dive by eight. Check the last two paths against the pack’s assigned crossing. Protect all ten from surprise spawns and offscreen fire. |
| Put the gun down in R2 · `rope` | Zero shots, 188 damage taken and a Corsair still fighting with 64 hull after 79 seconds. Only one of three blasts hit in the last duel. Compare when the pilot lets go against when the Raider crosses the blast radius. Two stuck Wasps moved 40 and 58 WU. Watch for a visible jump when a Wasp gets free. |
| Stick Bomb to the moving core · `bomb` | The [loaded throw](../../../test/helpers/swarmBombCarry.mjs) predicted and stuck to rock 327 at tick 698. It launched with three wrecks at 968 and burst at 975. The straight crate and pot throws also stuck where predicted. Six of nine attempts to catch a moving ship stuck to asteroid 334. Try a shorter sidestep and compare the first thing to reach the cable against the preview. |
| Wait, track or throw · `bruiser` | The [R4 pilot](../../../test/helpers/swarmBruiserFight.mjs) cleared with the gun in 42.7 seconds. An early eight-wreck release hit the Loose Cannon first. Waiting for the charge put all eight on the line and the Bruiser in front. The first impact at 84 WU/s broke its bow, clearing in 46.2 seconds for 20 bonus Scrap. Can a new pilot see when to release without knowing the timing? |
| Return the broadside · `maw` | At tick 875, [the R5 pilot](../../../test/helpers/swarmMawFlight.mjs) sent a shell back for 95.2 damage before using the gun. Casting off the next catch and changing sides three times won at tick 3,194 with 20 hull left and 25 bonus Scrap. The kill paid. Both halves and the [jaw](../../../src/data/swarmMawOffcut.js) were absent at the instant of death. Check `maw` for the split and `maw-jaw` for the staged view half a second after a separate kill. Can the pilot spot the loose jaw and carry it into R6? |
| Carry a Bruiser · `charge` | [The R6 release](../../../test/helpers/swarmChargeFight.mjs) took strength from 99 to 174, cleared in 62.4 seconds and paid 30 bonus Scrap. The hull weighed 150 tons. Check a split hull on its own mass. |

[Repeat on `09c3f4c359`](https://github.com/coldshalamov/SpaceFace/actions/runs/53006713784) with `node scripts/ci/look.mjs rope bomb ace maw keelbreaker --run=53006713784`. Hold seed 73311 except where noted.

- **R2** • The Rope pilot finished in 3,418 ticks without firing, took 179 damage, kept all 260 hull and collected 10 Scrap.
- **Bomb** • A short sidestep put Wasp 340 in the preview. Bomb stuck to it at tick 370 and burst at 382. Nine kills, zero shots. The long sidestep still caught rock 334 and the preview showed that rock.
- **R5** • At 20 ticks the pilot was missing the required hold on the Maw. The earlier paid return needs another check. In the separate Mule charge on seed 4242, the Maw hit body 366 two ticks before it hit the pilot. That blow added 588 WU/s before the bow arrived. Compare direct and indirect hits against the same speed limit.
- **R10** • After 22 shots and a throw, the opening press killed ace 342 at 6.9 seconds. The pilot stopped there. Check the 50 Scrap separately at clear.

For a new play session, let someone choose the move. Watch where they look, whether they notice the other pack and whether they can tell what landed the kill. A repeatable input sequence measures the opportunity. Only a pilot can say if it was worth taking.

---

## Part A · Conventions every room uses

### A1. What a round row carries

A round is **room law × cast × one verb**. Every row in all three sheets fills the same fields. Foundry rows live in
`SWARM_COURSE` (`src/data/swarmCourse.js`); Lagrange and Cryo rows are sparse overrides in
`SWARM_ROOM_COURSES` (`src/data/swarmRoomCourses.js`), merged by `bindRound`; built by STRUCT-ROOM-COURSE-TABLES.

| Field | Meaning | Limit |
|---|---|---|
| `name` | what the round is; a stranger shown the clip matches it | 4 words |
| `twist` | Kiln line 1, **Open**: shown and said at round start (exists today) | 8 words |
| `kiln.turn` | Kiln line 2, **Turn**: said once when the round's turn fires | 8 words |
| `kiln.clear` | Kiln line 3, **Clear**: said on round clear, replacing the generic cleared line | 8 words |
| `turnOn` | which moment is the turn: `twist`, `half`, `lastFive`, `bossHalf` (A3); absent means no turn and no turn line | one id |
| `flourish` | `{ line, test }`: the stamp line (past tense) and a pure test over the round facts (A4) | 6 words |
| `music` | `{ open, turn, cut, mute }` layer plan (A5) | |

Line budget per round stays inside `MAX_LINES_PER_WAVE` 5 (`src/systems/survivalAnnounce.js:59`): Open + question (if
the row has one) + Turn + Clear + level-up. The Turn line takes the slot the arrival line used. When a round has no
question, the arrival line still speaks.

### A2. The debut ladder is shared by all three rooms

Each enemy debuts on the same round in every room, so the enemy lessons and the `debut` flag rule
(`swarmCourseCastIssues`, `src/data/swarmCourseCast.js:589`) hold without a per-room first-wave table.
**A room cast may field an enemy only on or after its Foundry first round, and may mark `debut: true` only on that round.**

| Round | Debut |
|---|---|
| 1 | Wasp |
| 2 | Corsair Raider (the last ship) |
| 3 | Detonator Dart, Reaver Pirate (the last ship) |
| 4 | Tug, Bruiser (the last ship) |
| 6 | Choir Zealot |
| 7 | Lancer |
| 8 | Mine-Layer Jackal |
| 9 | Tether-Control Raider |
| 11 | Warden Escort |
| 12 | Picket (the seeker pair) |
| 13 | Quiet Ghost |
| 14 | Anchor Controller |
| 17 | Point-Defense Screen |
| 18 | Stamp |
| 19 | Patrol Lawman, Customs Cutter |
| 21 | Scale |
| 24 | Welder |

Boss rounds are shared: 5 (the room champion: Iron Maw, Tidal Engine, Manifold Warden), 10 Corsair Wing, 15 Mirrorjaw
Foreman, 20 The Yardmaster, 25 The Anvil, 30 The Forge Regent. A boss's phases, tells and spoils belong to
DIRECT-BOSS-SHEETS; these sheets give a boss round its chaff, first two seconds, flourish, lines and music only.

### A3. The turn

Each round can turn once. [The course](../../../src/data/swarmCourse.js) chooses the moment. [The twist owner](../../../src/systems/swarmCourseTwists.js) publishes `swarm:roundTurn` with the round, arena, trigger and elapsed seconds.

| Trigger | When it happens |
|---|---|
| `twist` | The room’s own rule calls `host.turn()`. |
| `half` | The kill count reaches half the field, rounded up. |
| `lastFive` | At most five of the original total remain. |
| `bossHalf` | The boss bar first reports half strength or less. |

Use the same population the player sees. On a quota round, `run:waveProgress` gives the combined total after light substitutions and arrivals carried from the last round. The planned kill target is the starting estimate. Keep timed and Circuit objectives separate. In the opening Foundry on seed 73311 the ordinary first round has ten ships. Big swarm sends sixty light fighters, so its halfway point is the thirtieth kill.

The [score](../../../src/audio/bandScore.js) can follow the turn even when Kiln stays quiet. A turn on the radio uses the host’s one reaction for the round. An earned call, a warning, the first minute, or a live haul can keep it silent. Never play a missed line late.

### A4. Round facts and the flourish

The [round ledger](../../../src/systems/swarmRoundLedger.js) starts on `run:wavePlanned`. The clock starts on `run:waveStarted`. A clear publishes `swarm:roundFacts` once. A retry discards the record. These facts last one round.

| Fact | What counts |
|---|---|
| `budget`, `kills` | Count each owed hostile once. Full ships use `entity:killed`. Light fighters use the live battle batch in `light:killed`. Brood have their own count. |
| `gunKills`, `roomKills` | The two paid classes used by [Survival rewards](../../../src/systems/survivalRewards.js). The gun class includes other paid kills without a physical cause. An unowned death cannot earn either. |
| `killOrder` | Keep each victim’s kind, class, known impactor and elapsed time. On a full hull also keep boss, singer, elite and status facts. A light bank can read “thrown” without an F press. Require the matching release before promising a throw. |
| `pilotFired`, `creditedKills` | A miss and a beam count as firing. Detonating an explosive or hearing an ally shoot leaves the pilot’s gun quiet. Use the actual kill pay for both ship types. |
| `hullHits`, `padsBought` | An applied hit on the pilot and a completed floor purchase each count once in their own column. |
| `freightStruck`, `freightKills` | Count the pilot’s contact with freight and attacks on a car. A lethal contact and a death receipt can describe one victim. |
| `ordnanceKills` | Count returned missiles, lethal Dart packets and victims lost within one tick of an enemy blast. A fresh occupant cannot inherit damage from a recycled slot. |
| `returnedDartKills` | Count a kill from the pilot redirecting a Dart into a ship or the resulting blast. Gun collateral alone cannot prove a return. |
| `module.mawFed` | The Foundry’s own Maw swallowed a load for positive hull damage and full pilot credit in round 5. |
| `crusherKills` | A lethal crush can reach the ledger before or after the kill. Look for the matching hull. |
| `timeS`, `turnAtS`, `module` | The simulation clock gives the clear and turn times. Each twist supplies its own extra facts. |

For physical kills, `by` can identify a ship, freight, a billet, a missile or the crusher. An unknown cause stays empty. The full hull’s burn flag comes from its live combat status. Leave proposed room counters such as slingshot and thermal shock with `SIM-ROUND-LEDGER-ROOMS` until the corresponding event has a working test.

A flourish pays one tenth of the base clear award in Scrap. Put the proof in the row’s `flourish.test`. The breath stamps the line once and Run Over keeps it under **Clean**. Check the [positive and near miss](../../../test/swarm-round-ledger.test.mjs) and the actual payout. A clever win earns extra. A straightforward clear keeps its full value.

### A5. Music

Four layers per room (FX-MUSIC-ARRANGEMENT): pulse, bass, harmony, lead, driven by facts. A row's `music` only forces:

| Key | Effect |
|---|---|
| `open` | layers on from the round's first downbeat until clear. `[]` mutes even the pulse until the turn |
| `turn` | layers forced on at the turn, bar-quantised, until clear |
| `cut` | one layer forced off at the turn (the Choir's song stops) |
| `mute` | layers that never play this round |

Default when a row omits a key: `open: ['pulse']`, `turn: []`, `cut: null`, `mute: []`. Boss rounds open
`['pulse', 'bass']`; the boss's four-note figure on the lead is FX-MUSIC-ARRANGEMENT's.

### A6. Words

In an ordinary round, leave the name on the run display. Put the move on the break decision and repeat it briefly on the incoming title for pilots who flew straight through the hand. Three rounds out, the break also shows the local champion's tell. With arcade effects off, the radio carries the move. A first lesson, a named champion and the staged Foundry have their own openings. See [round voice](../../../test/round-voice.test.mjs).

Two checks belong with round writing. A [final Bruiser](../../../test/swarm-bruiser-charge.test.mjs) still charges, fires and exposes its flank. A [living ship carried through a timed clear](../../../test/swarm-survivor-credit.test.mjs) can count for the next round only if it also pays the pilot there, once. Recheck these before changing health or quota.

Kiln: a fight promoter who has seen everything; dry, never cheering, never explaining; eight words or fewer. Flourish
lines: six words or fewer, past tense, what you did. Glossary: round, Scrap, the Rope, rope it, Pull, Shove, Pin, Bomb,
Plow, Telekinesis, the breath. Never a key name, never "wave", "Line", "Well", never capitals for shouting.

---

## Part B · The Foundry's thirty rounds

[Planned groups](../../../src/data/swarmCourseCast.js) and [the wave planner](../../../src/systems/survivalWavePlanner.js) give the starting figures below. They describe ordinary pressure before any wager or build adjustments. Where a weight is listed it describes a draw for reinforcement, so a single run can vary. Closers are included in the quota. Bosses break the remaining pack when they fall. The timed rounds carry surviving ships into the next fight. Brood adds targets and paid kills outside the full-ship count.

The [course rows](../../../src/data/swarmCourse.js) decide which prompts, flourishes and turns are live. A halfway line uses the host’s one reaction for the round. Leave the first minute quiet and let an earned reaction, a live haul or a warning take priority. The lines and cues below are design options where the row is still silent. Give a flourish only when the round facts prove its wording. Leave the working rounds in place while comparing later proposals.

### 1 · Ten Wasps
- **10 ships** • Three Wasps wait at the bay. Seven follow the opening beat.
- **Idea:** a ship is something you throw.
- **First two seconds:** three Wasps idle in the gatehouse door ahead; a glowing slag rock 120 WU off the nose; the crane trolley clanks overhead.
- **Law:** a thrown Wasp dies on the wall.
- **Flourish** • “The room drew first blood.” The first enemy goes down to a physical move the pilot gets credit for. A ram, a direct throw and a bank off the wall can each earn it. Include the light fighters in order.
- Kiln calls “Ten Wasps. One crate.” The halfway call counts the actual field. Big swarm opens with “Wasps. One crate.” and uses the unnumbered call. Keep the first minute quiet.
- **Music:** open pulse · turn bass.

### 2 · Second Helpings
- **16 ships** • Five Wasps come from each side. The Corsair is due at ten left. The other five Wasps travel as a pack.
- **Idea:** one dead Wasp catches the next.
- Five Wasps open at the gatehouse. When the second flare lights on the opposite partition, turn to meet that pack or swing a survivor across its path. If the pilot has left the court, the local doors take over. The flare follows the actual arrival.
- **Law:** shots stop on what you are swinging.
- **Flourish** • “Never fired a shot.” Clear without firing and earn at least one kill. Compare a miss, a thrown Wasp and an allied cannon.
- Kiln calls “Go back for more. A Corsair is coming.” At halfway, “Leave room for the ones behind.” At clear, “Second helping. Still hungry?”
- **Music:** open pulse · turn bass.

### 3 · Hot Potato
- **20 ships** • One Dart opens. Two files of three Wasps and three more Darts follow. A Reaver arrives at ten left. The last nine positions can draw Darts and Wasps at weights 7 and 3. Its horn can bring a pack.
- **Idea:** an enemy bomb is your ammunition.
- The first Dart has the floor alone. The file behind it is a target for Shove. Watch for three more Wasps approaching the other side of the hearth.
- **Law:** a Dart thrown into the wall still blows.
- **Flourish** • “Returned their own bomb.” One lethal Dart return earns the line. A Shove can crush one Wasp on impact and blast another a tick later. Each victim pays once.
- Kiln calls “Darts. Shove them back.” At halfway, “Hear a horn? Cut it short.” At clear, “Nobody lost a finger. Today.”
- **Music:** open pulse · turn lead.

### 4 · Mind the Gap
- **24 ships** • Five Wasps enter by one press approach, four by the other. The Tug follows. Thirteen more Wasps can join. The Bruiser comes at ten left.
- **Decision** • Dodge across the charge and aim at its bare stern, or collect eight Wasps and release through the bow. A full line at the wrong angle can hit a passing sled instead. A pilot who leads it into the press has a third option.
- **Flourish** • “Moved the immovable.” Break the Bruiser with a physical kill credited to the pilot. A scratch followed by a gun kill misses the bonus.
- Kiln calls “One Bruiser. Bring eight.” At halfway, “That plate only covers the bow.” At clear, “Big ones fall loud. Noted.”
- The Bruiser can cross low scraps and shove loose Wasp wrecks aside at flight height. A heavy load or a pilot holding a wreck still changes the approach. Keep the charge readable through the doorway.

### 5 · Iron Maw
- **18 ships** • The boss opens with four Darts in an arc and a fifth within reach of the Rope. Four Wasps follow. Reinforcements favor Darts over Wasps by 6 to 4. Check that the remaining pack breaks when the boss falls.
- **Decision** • Fire on the hot barrel after the first volley for 1.5 times the damage. After the broadside, keep a Dart alive for the jaw or return a spent shell. The hint follows the actual controls available. A shell touching a shut plate is a miss.
- **Flourish** • “Fed the Maw its supper.” Get a full-credit bite that takes hull off this Maw. A load on the line counts. Drifting debris, a shot that nudges a body in, and a ram kill that misses the mouth all miss the bonus. Finish with guns if needed.
- Kiln calls “Throw right after its broadside.” The live boss bar at half strength marks the turn. Leave the jaw cue clear, especially through the last quarter. At clear, “The yard wants those teeth back.”
- Compare the [intake and its damage](../../../test/rc-02-iron-maw-boss-score.test.mjs) with the [award](../../../test/swarm-round-ledger.test.mjs). A lethal bite can reach the ledger after the boss dies. Pay it once. Keep the Tidal Engine and Manifold Warden on their own rules.

### 6 · The Charge

**26 ships** • Three Wasps enter first. The shutter advances across the dodge line. Bruisers come through the diagonal and southeast entrances. A Choir escort can turn a good approach into a costly one.

Use the 36-tick flare. A pilot who breaks away early can miss the guns. A late dodge puts the bank or a trailing ship on the advertised bearing. A direct hit still hurts. Check the contact speed against the bank as well as the closest approach to the pilot.

**Bowled one Bruiser with another.** The 30-Scrap award needs a Bruiser in the lethal release or the direct blow. A released core can carry the identifying wreck. An accidental scrape and a wreck shaken off earlier buy nothing. The original mass belongs to the wreck’s own life. The held load still steers at its normal weight.

### 7 · Long Shots

**28 ships** • Wasps open in front and behind. The first sniper gets a solo introduction. Other Lancers follow on the diagonals. There must be room to move a rock between the ship and the painted line.

**Fed the sniper a rock.** An ordinary or elite Lancer broken by a rock in a pilot-owned collision earns 35. Check both a full ship and a light fighter. A gun, a wall and an old occupant of the rock’s slot are separate controls. Seeing the kill class alone cannot tell us what struck it.

Read `node scripts/ci/look.mjs long-shots` for the gun and rock approaches. If the held rock misses, the pilot also tries Pin and a cut. Compare cover, kill and payment separately.

### 8 · Breadcrumbs

**60 seconds** • Wasps arrive before the Jackal’s introduction. Other Jackals and Darts follow. The [last surge](../../../src/data/swarmEvents.js) switches the ordinary quota to a clock in [the planner](../../../src/systems/survivalWavePlanner.js). That also keeps the enemies in full bodies under Big. Survivors can cross into round 9. Keep their original rewards.

**Swept three mines.** Sweep three distinct armed enemy mines with a moving, loaded Rope or its release for 40. A wreck can brush a fuse without spending its weight. The mine snaps once and deals zero damage to the load. The friendly drift field belongs to the pilot. Keep it out of this count, along with Dart explosions and loose rocks. Check a real Jackal trail and the gap between launch and arming before tuning the number.

### 9 · Tug of War

**32 new ships** • Four Wasps start the round. The solo Raider arrives at four seconds, followed by a group of four Raiders and three Bruisers. Another Bruiser closes. Allow for the previous round’s survivors when judging pressure.

**Bowled a Bruiser with a Raider.** A 78-ton Raider on its own is light for a fresh 150-ton bow. Bring extra weight or find a target that has already taken a hit. Earn 45 for the lethal pilot release or redirected blow. Follow the Raider’s own generation through wreckage on a flying core. A Bruiser touching a stray Raider or dying to the gun is an ordinary kill.

### 10 · Corsair Wing

**22 ships** • Follow five Corsair aces through their break and reform. Three Wasps enter in front and three Choir Zealots behind. Read individual wing members, with no shared health bar or generic half-health call.

**Put an ace through the press.** Only a pilot-owned lethal jaw hit on this wave’s stamped ace pays 50. Try the same shove just after the closing stroke. A wall kill, an escort and a wingman that flies in on its own should stay separate. Cryo and Lagrange have no shop press bonus.

Use [the course](../../../src/data/swarmCourse.js) for the actual opening, turn and clear lines. A new line belongs there when the pilot has a different decision to make. Preserve the sound team’s score map separately.

### 11 · The Umbrella

**30 ships** • Six Wasps approach on the diagonal. The Warden covers four Lancers in front and three more arrive from the northeast. Can the pilot pick out the shield source before firing through the Wasps?

**Closed the umbrella early.** Kill a Warden with guns or an object before the fourth ship falls for 55 Scrap. The first three losses include accidents. A stray Warden death earns nothing. On Big, check the order against the light fighters too.

### 12 · Delivery

**32 ships** • Five Wasps, four Choir and two Corsairs cover the approach. A Picket is due at four seconds. The three Reavers have seats on the freight. The first loaded departure starts Kiln’s call. Compare the [missile defenses](../../../docs/GAME_EVIDENCE.md) under `picket` separately from the delivery.

**Returned the parcel unopened.** Pull a loaded container off the line before its rider steps down. Keep it moving until it carries the rider out for 60 Scrap. A stalled box puts the passenger back in the fight. A cut alone, someone else’s pull or a replacement rider earns nothing. Compare ordinary towing and reeling with `node scripts/ci/look.mjs delivery`. The [freight test](../../../test/swarm-course-twists.test.mjs) supplies tension directly. Only the pilot run checks whether the controls can produce it. Check the [award at clear](../../../test/swarm-round-ledger.test.mjs) separately.

### 13 · Lights Out

**33 ships** • The hall dims to a quarter over two seconds. Nine Wasps arrive before the Ghosts. Look for a single shimmer near the lane lights before the pack closes from two directions.

**Caught the first Ghost early.** The first Ghost to die must be the pilot’s kill within 15 seconds of the start for 65 Scrap. Check the last legal tick and the next. A light fighter counts. An empty room, an accident followed by a good shot or waiting for a particular equipment roll cannot win it.

### 14 · Pinned Down

**60 seconds** • Corsairs lead. A lone Anchor gives away the pin before four more arrive and Wasps join the pursuit. Throw loose mass across the shutters while the lane is open. Survivors can join the Foreman fight.

**Dropped an Anchor early.** Kill an Anchor with a physical hit by 30 seconds. A gun kill misses. The bonus is a tenth of the actual timed clear purse. Compare one credited kill out of two due with a full clear. The clock decides the halfway point, so there is no kill-count call.

### 15 · Mirrorjaw Foreman

**24 ships** • Four Wasps, three Choir and three Darts cover the boss. Try a banked rock when the mirror sends shots back. The live boss bar marks half strength.

**Rocked the Foreman to sleep.** Land the killing blow with a rock for 75 Scrap. A wreck, an escort or a boss stamp from an earlier wave must fail the same check. Compare the impactor’s identity at contact with the one recorded at death.

Each remaining round should give the pilot a new use for something they already know.

### 16 · Rush Hour
- **New relation:** freight (12) × Wasps: traffic is their cover and your weapon.
- **34 ships** • Five Wasps, four Choir, four Reavers, three Corsairs and three Darts. The weights are 4, 3, 3, 3 and 2.
- **Law:** freight in both lanes at twice the cadence.
- **First two seconds:** amber lights blink in both lanes; a horn from the west portal; five Wasps tucked behind the parked string.
- **Flourish:** `f => (f.module.strings || 0) > 0 && f.freightStruck === 0` · "Clean through traffic." (the Rush Hour module counts `strings` departed, so a round with no traffic never stamps)
- **Kiln:** Open "Both lanes run. Let traffic do it." · Turn (`twist`: first rush string departs) "Mind the gap. Or don't." · Clear "Traffic's moving. You're not under it."
- **Music:** open pulse · turn bass.

### 17 · No Small Change
- **New relation:** the size of a throw × point defence.
- **35 ships** • Five PD Screens, three Bruisers, three Anchors and eight Wasps. The weights are 5, 4, 3 and 2.
- **Law:** banks: a thrown heavy meets the wall at full speed.
- **First two seconds:** Bruisers and Anchors already in the room at north-west and north-east; a PD tracer stream test-fires at a pebble.
- **Flourish:** `f => f.killOrder.some(k => k.loot === 'pd_screen_escort' && (k.by === 'bruiser_brawler' || k.by === 'field_anchor_controller'))` · "Paid in large bills."
- **Kiln:** Open "Small things die. Throw something big." · Turn (`half`) "Their screen eats pebbles. Feed it furniture." · Clear "Big notes only. Good."
- **Music:** open pulse · turn bass.

### 18 · Highway Robbery
- **New relation:** Reavers × your Scrap: money on the glass becomes a target.
- **Timed** • Survive for 60 seconds. Ten Reavers and nine Wasps start the chase. Reaver and Wasp weights are 7 and 4. Track stolen Scrap separately from surviving ships.
- **Law:** alternating shutters cross the chase.
- **First two seconds:** four Reavers at the front door, call flares lit; your Scrap glowing on the glass.
- **Flourish:** `f => (f.module.thefts || 0) >= 1 && (f.module.scrapEscaped || 0) === 0` · "Robbed the robbers." (the highway robbery module sets `thefts` on each lift and `scrapEscaped` when a thief leaves the room carrying)
- **Kiln:** Open "They steal Scrap. Chase them down." · Turn (`twist`: first theft) "That was your money. Allegedly." · Clear "Recovered goods. Minus handling."
- **Music:** open pulse · turn lead.

### 19 · The Law
- **New relation:** the room's own rules × the enemy: Lawmen obey lane lights.
- **37 ships** • Seven Lawmen, six Cutters and six Wasps. The weights are 5, 5 and 2.
- **Law:** lane lights and freight.
- **First two seconds:** three Cutters at the north-west door, an EMP ring blooming; one Lawman brakes hard at an amber lane light.
- **Flourish:** `f => f.killOrder.some(k => k.loot === 'patrol_lawman' && k.by === 'freight')` · "Booked the law under freight."
- **Kiln:** Open "They stop for lane lights. Bait them." · Turn (`half`) "Officer. Lovely evening for a crossing." · Clear "No witnesses. No paperwork."
- **Music:** open pulse · turn bass.

### 20 · The Yardmaster (boss)
- **New relation:** the room's freight becomes the boss's weapon.
- **26 ships** • The Yardmaster, four Wasps, three Corsairs and three Choir. The fighter weights are 5, 3 and 3.
- **Law:** freight lanes the boss reverses, and shutters.
- **First two seconds:** the lights drop; the crane hook swings on its rail; both lanes' lights flick red.
- **Flourish:** `f => f.killOrder.some(k => k.boss && k.by === 'freight')` · "Delivered the Yardmaster."
- **Kiln:** Open "Watch the lanes. They'll turn mid-fight." · Turn (`twist`: first lane reversal) "He's rerouted you. Reroute him." · Clear "Yard's closed. Lights off behind you."
- **Music:** open pulse, bass · turn lead.

### 21 · The Wall
- **36 ships** • Seven Wasps, four Bruisers, four Lawmen and four Anchors. Reinforcements favor Bruisers, then Anchors and Lawmen. Try the exposed flank before taking the wall head on.

#### Trial only • Overtime

Try the existing exposed side and a sling first. Keep the crane race as a separate experiment only if pilots need another reason to race.

- **New relation:** speed buys a weapon. The round's clock is the crane lowering a billet, and killing fast wins it.
- **Proposed group (36):** opening Wasp 6 (front, tick 0), Wasp 6 (rear, tick 12), Reaver 6 (nw, tick 24), Corsair 1 (ne, tick 36, `role: 'pressure'`) = 19 (the round's opening pressure); stream Corsair 5 : Bruiser 6 : Choir 6 for the last 17 (about 5 / 6 / 6). One Reaver package of the six is `count: 1, role: 'elite'`; the other five follow as one package.
- **The rule:** at round start the crane runs one billet to the drop (2.5 s) and **holds it 40 s** with the floor stencil lit the whole hold. A chip on the glass counts it down: `OVERTIME` with 40 s. When owed kills reach **24**, the clamp trips at once and the billet falls free: an ordinary billet (`FOUNDRY_BILLET`: one strike flattens any non-boss hull). If the 40 s run out first, the trolley carries the billet back to the hoist house and melts it: no billet this round. No other crane load runs this round.
- **Law:** the bridge crane's billet: one strike flattens any hull but a boss.
- **First two seconds:** a billet hangs from the crane 60 WU above mid-rail, its stencil ring lit on the deck; the `OVERTIME 40` chip; six Wasps at the front door.
- **Flourish:** `f => f.killOrder.filter(k => k.by === 'billet').length >= 2` · "Paid the late shift in steel."
- **Kiln:** Open "Clear the floor before the billet drops." · Turn (`twist`: clamp trips or the billet is reclaimed) "Late shift's in. Clock's off." · Clear "Overtime paid. Don't expect it twice."
- **Music:** open pulse, bass · turn lead.

### 22 · Chain Gang
- **New relation:** their tethers × mass: swing one body and its partner comes too.
- **37 ships** • Six Wasps, five Choir, four Tether Raiders and four Reavers. The weights are 4, 4, 4 and 3.
- **Law:** loose plate cover and the walls.
- **First two seconds:** pairs joined by red tethers drift through the front door; a heavy Tether Raider anchors a light Wasp.
- **Flourish:** `f => (f.module.pairsTogether || 0) >= 1` · "Bagged a pair in one swing." (the chain gang module sets `pairsTogether` when both ends of one tether die within 0.5 s)
- **Kiln:** Open "Swing one. You'll swing them all." · Turn (`half`) "Chained together. Dying together. Romantic." · Clear "Chain's broken. Gang's buried."
- **Music:** open pulse · turn bass.

### 23 · The Choir
- **New relation:** one hidden body's life is the whole pack's armour.
- **38 ships** • One singer and eighteen more Zealots. Choir and Wasp weights are 8 and 2. Check who died first before awarding the trick.
- **Law:** the absorbent screen keeps the pack bunched.
- **First two seconds:** Zealots step out of every door at once in a ring; a teal guard link threads from one of them to six packmates.
- **Flourish:** `f => f.killOrder.find(k => k.loot === 'choir_zealot')?.singer === true` · "Shot the conductor."
- **Kiln:** Open "Find the singer. Break the song." · Turn (`twist`: the singer dies) "Silence. Finally. Carry on." · Clear "No encore."
- **Music:** open pulse, harmony (the song) · cut harmony at the turn.

### 24 · Everything Must Go
- **New relation:** the shop × a siege: half price while the room doubles.
- **Timed** • Survive for 90 seconds. Shop under fire from Wasps, Choir, Reavers, Corsairs and Darts. Surviving ships follow into the Anvil fight.
- **Law:** the furnace takes what you throw.
- **First two seconds:** every pad lamp flips to a red half-price stencil; a till bell; the crowd already through three doors.
- **Flourish:** `f => f.padsBought >= 3` · "Bought low under fire."
- **Kiln:** Open "Half price. Double trouble. Ninety seconds." · Turn (`half`) "Stock's moving. So are they." · Clear "Sale's over. Receipts in the furnace."
- **Music:** open pulse, bass · turn lead.

### 25 · The Anvil (boss)
- **New relation:** the thing that will not move is your anchor.
- **28 ships** • The Anvil has a PD Screen, a Bruiser, three Wasps, two Choir and two Darts. Wasps, Darts and Choir continue at weights 5, 4 and 3.
- **Law:** the crusher's jaws.
- **First two seconds:** the Anvil sits dead centre, unmoved by the crusher's first bite; Wasps at three gates.
- **Flourish:** `f => f.killOrder.some(k => k.boss && k.by === 'crusher')` · "Fed the Anvil to the crusher."
- **Kiln:** Open "It won't move. Feed it everything else." · Turn (`bossHalf`) "Dented. Barely. Keep hammering." · Clear "Anvil's scrap. Scrap's mine."
- **Music:** open pulse, bass · turn lead.

### 26 · The Umbrella, Again
- **38 ships** • Two Wardens split the lane. Eight Lancers and nine Wasps arrive with them. Lancer, Warden and Wasp weights are 5, 4 and 3.

#### Trial only • Return to Sender

Use the working Picket in Delivery to judge a returned missile. Eight racks need a readable way to intercept or reuse their ordnance even after a miss.


- **New relation:** their ordnance is your only damage.
- **The rule:** for this round the pilot's guns fire paint: player gun projectiles deal 0 damage and 0 impulse, and each hit leaves a pink (#ff3fd4) spray-smiley splat for 1.2 s. Paint cannot shoot a missile down either. The Rope, Telekinesis, the powers, thrown bodies and the room kill as normal. This proposal needs a spent missile that the pilot can rope and throw as a bomb.
- **Proposed group (38):** the picket: 8 Pickets staged at tick 0 in a line on the front gate, `distance: 600`, one package each, the first `role: 'elite'`; each carries its own seeker pair. Opening also Wasp 7 (rear, tick 12) and Dart 4 (diagonal_b, tick 24) = 19 (the round's opening pressure). Stream Wasp 7 : Bruiser 2 (about 15 / 4).
- **Law:** banks: a redirected missile blows on whatever it meets.
- **First two seconds:** eight Pickets along the north wall, two missile pods glowing on each; your first trigger pull splashes pink smileys on the deck.
- **Flourish:** `f => f.killOrder.filter(k => k.loot === 'picket' && k.by === 'missile').length === 8` · "Returned the picket's mail." (`by: 'missile'` when the impactor is an enemy seeker body)
- **Kiln:** Open "Guns fire paint tonight. Use their mail." · Turn (`twist`: the first `swarm:returnToSender`) "Return to sender." · Clear "All post delivered. None signed for."
- **Music:** open pulse · turn lead.

### 27 · Tailgate
- **New relation:** a heavy rides the traffic; cover that moves with the lane.
- **39 ships** • Twelve Wasps, six Corsairs and a Bruiser on the freight string. The stream favors Bruisers, then Wasps and Corsairs.
- **Law:** the freight lane.
- **First two seconds:** a plated Bruiser crouched on the third container of the west string; Wasps fanning from two gates.
- **Flourish:** `f => (f.module.riderKilledSeated || 0) >= 1` · "Knocked him off his ride." (the tailgate module sets `riderKilledSeated` when the seated heavy dies before stepping off)
- **Kiln:** Open "He rides freight. Hit him from the lane." (replaces the nine-word line) · Turn (`twist`: the string departs) "Fare dodger, third carriage." · Clear "Ticket inspected. Passenger discarded."
- **Music:** open pulse · turn bass.

### 28 · Black Friday
- **40 ships** • Four Wasps and one of each of fifteen other ship types. The stream gives each type equal weight before build pressure. Test using the falling objects to screen a throw.

#### Trial only • Last Orders

Try the existing falling cargo before building a timed lighting puzzle. Keep the player’s purchased pads intact in the live round.

- **New relation:** the shop's lamps × Ghosts × the dark: light is cover, and it is running out.
- **The rule:** the room falls to a quarter light over 2 s (`swarm:arenaLights` 0.25, as Lights Out). Every Foundry pad lamp is a pool of cover the size of its light range (wall gun 190 WU, the Crate 160, the Forge 250, Tap 150, repair rack 160): a cloaked body inside a lit pool loses its cloak for 2 s, renewed every tick it stays. A bell rings and one pad goes dark every 6 s from 10 s in, in this order: Tap west (10 s), Tap east (16 s), wall gun north-east (22 s), wall gun south (28 s), repair rack (34 s), the Crate (40 s). The Forge pad stays lit to the end. A dark pad cannot be bought. All pads relight at round clear.
- **Proposed group (40):** Ghost 16, Wasp 14, Lancer 6, Reaver 4. Opening: Ghost 1 (`role: 'elite'`, front, tick 0), Wasp 6 (rear, tick 0), Ghost 5 (nw, tick 12), Wasp 4 (ne, tick 24), Lancer 3 (diagonal_a, tick 36) = 19 (the round's opening pressure). Stream Ghost 10 : Wasp 4 : Lancer 3 : Reaver 4 (about 10 / 4 / 3 / 4).
- **Law:** the dark and the pad lamps.
- **First two seconds:** the hall at quarter light; seven amber pad lamps the only colour; a bell rings twice; shimmer ripples at two doors.
- **Flourish:** `f => (f.module.ghosts || 0) > 0 && f.module.ghostsInLight === f.module.ghosts` · "Served every one under the lamp." (the module counts Ghost kills and those whose victim stood inside a lit pool)
- **Kiln:** Open "Last orders. Stay where the lamps are." · Turn (`twist`: the Crate's lamp goes dark) "One lamp left. Drink up." · Clear "Closing time. Out you go."
- **Music:** open pulse · turn bass · mute harmony.

### 29 · Quiet
- **New relation:** time × every gate at once: nerve.
- **40 ships** • Nine Wasps, four Choir, four Reavers and two Corsairs. The weights are 5, 3, 3 and 2.
- **Law:** all eight gates at once.
- **First two seconds:** silence; the `QUIET 40` chip; eight gate lamps lit; only the Escapement ticks.
- **Flourish:** `f => f.killOrder.filter(k => k.t >= f.turnAtS && k.t <= f.turnAtS + 10).length >= 10` · "Dropped ten in ten seconds."
- **Kiln:** Open "Forty quiet seconds. Then every gate opens." · Turn (`twist`: the gates open) "Now." · Clear "Peace was nice while it lasted."
- **Music:** open none (pulse muted) · turn pulse, bass, lead.

### 30 · The Forge Regent (boss)
- **New relation:** every machine in the room at once.
- **30 ships** • The Forge Regent, four Wasps, three Darts and three Choir. The fighter weights are 4, 3 and 3.
- **Law:** furnace and crusher together.
- **First two seconds:** the lights drop; furnace and crusher both lit; the Regent's crown glows over the furnace mouth.
- **Flourish:** `f => f.killOrder.some(k => k.boss && k.burn)` · "Crowned the Regent in slag."
- **Kiln:** Open "Feed furnace. Dodge furnace. Kill Regent." · Turn (`bossHalf`) "Half a crown. Take the rest." · Clear "Thirty. Somebody fetch my good pen."
- **Music:** open pulse, bass · turn lead.

---

## Part C · Who owns the result

- **What the pilot did** • [Round facts](../../../src/systems/swarmRoundLedger.js) count damage, contact partners, returned ordnance and kills. [The twist system](../../../src/systems/swarmCourseTwists.js) publishes the facts at clear. A kill attributed to the room can be a ram, a blast or a throw. Zero gun kills alone cannot prove the pilot never fired.
- **What pays** • [Survival rewards](../../../src/systems/survivalRewards.js) already grants one tenth of the round’s base pay for a proven flourish. [Exercise both signs of the rule](../../../test/swarm-round-ledger.test.mjs) before adding a line to the [course](../../../src/data/swarmCourse.js). Check that clear, the break and results say the same thing.
- **What can be returned** • A [Picket arrives with the freight](../../../test/picket-fight.test.mjs) in round 12. Keep three riders. Test shooting down a seeker, shoving the pair back and missing. Only an actual returned missile kill earns that description.
- **Which room speaks** • Resolve [room overrides](../../../src/data/swarmRoomCourses.js) before checking the turn, the clear or a signature trick. Leave cast, twist and music experiments in their respective files. The [board](../fh2-jobs.json) holds dependencies and the owner’s pending decisions.
