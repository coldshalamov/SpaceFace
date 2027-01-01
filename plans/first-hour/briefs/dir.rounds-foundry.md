# Round sheets · the Foundry

Use [the current first fight](../../../build_map.md#swarm-fight) to choose work. This sheet covers the ordinary Foundry. [Big swarm](../BLOOD_FOUNDATION.md#which-fight) replaces many ships with light fighters. The [staged level](dir.last-train.md) deals its own rooms. Label evidence with the stage setting, round and cast. Second Helpings puts the Reaver in round two, earlier than the ordinary round-three comparison. Compare those routes separately.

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
| Return the broadside · `maw` | On [98121a50ae](https://github.com/coldshalamov/SpaceFace/actions/runs/53113646721), the Rope held for 20 ticks. The pilot returned a shell for 95.2 damage, won at tick 3,009 with 135 hull and collected 25 Scrap. Both halves and the 40-tonne jaw appeared. Can the pilot spot the jaw and carry it into R6? |
| Carry a Bruiser · `charge` | [The R6 release](../../../test/helpers/swarmChargeFight.mjs) took strength from 99 to 174, cleared in 62.4 seconds and paid 30 bonus Scrap. The hull weighed 150 tons. Check a split hull on its own mass. |

[Repeat on `09c3f4c359`](https://github.com/coldshalamov/SpaceFace/actions/runs/53006713784) with `node scripts/ci/look.mjs rope bomb ace maw keelbreaker --run=53006713784`. Hold seed 73311 except where noted.

- **R2** • The Rope pilot finished in 3,418 ticks without firing, took 179 damage, kept all 260 hull and collected 10 Scrap.
- **Bomb** • A short sidestep put Wasp 340 in the preview. Bomb stuck to it at tick 370 and burst at 382. Nine kills, zero shots. The long sidestep still caught rock 334 and the preview showed that rock.
- **R5** • The missed catch on this revision was fixed by the [newer pilot run](https://github.com/coldshalamov/SpaceFace/actions/runs/53113646721). On seed 4242 the Mule peaked at 347 WU/s meeting the charge and 351 WU/s on the longer run. Check the contact and the separate staged picture independently.
- **R10** • After 22 shots and a throw, the opening press killed ace 342 at 6.9 seconds. The later full flight on cafa3dc138 cleared with 50 Scrap.

For a new play session, let someone choose the move. Watch where they look, whether they notice the other pack and whether they can tell what landed the kill. A repeatable input sequence measures the opportunity. Only a pilot can say if it was worth taking.

---

### What to try after the first complete comparison

[All 48 questions on f6b6eafbbd](https://github.com/coldshalamov/SpaceFace/actions/runs/53140886850) used the same build. Run `node scripts/ci/look.mjs umbrella anchor law yardmaster wasp-wall sale tailgate --run=53140886850 --json` for the seven missing payoffs. A finished report can contain a lost fight.

- **Find the fight.** The first Warden was 1,010 units away at 2.52 seconds. Three other ships died first. Both Anchor pilots died. Check the opening sightline and the route to cover before adding enemies.
- **Make the crossing count.** The Law pilot tried 29 shoves without a lethal train hit. A waiting Lawman is 70 units off the rail, still outside contact. The Yardmaster pilot never attempted a cast. The Round 27 Bruiser rode from tick 1,200 to 3,553 and stepped down alive. Check the approaches to the train before changing freight damage.
- **Survive the trick.** A packed Wasp killed a Bruiser in Round 21. The Hornet then died. In Round 24, the early buyer fitted a Gravity Marker at 8.88 seconds and died. The late buyer survived with one paid stop after starting at 60 seconds. Try starting at 45.
- **Compare intent with outcome.** Guns alone paid 130 in Round 26 and 140 in Round 28. The deliberate routes died. In Round 29 both earned 145 without a confirmed detonation. On the same seed the thrown asteroid, returned crown and stern hit each earned their own bonuses. Keep these as controls when changing the room.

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
| `module.mawFed` | A round 5 champion swallowed a load for positive hull damage and full pilot credit. Check the hull as well as the score. The Tidal Engine has an intake. Cryo’s Warden has none. |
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

**Bowled one Bruiser with another.** The 30-Scrap award needs a Bruiser in the lethal release or the direct blow. A released core can carry the identifying wreck. An accidental scrape and a wreck shaken off earlier buy nothing. The original mass belongs to the wreck’s own life. The held load still steers at its normal weight. [The matched release](https://github.com/coldshalamov/SpaceFace/actions/runs/53119140001) cleared 26 ships in 69.6 seconds and paid 30 Scrap. Look at the 24 seconds between kills starting at 36.1 seconds before changing the charge.

### 7 · Long Shots

**28 ships** • Wasps open in front and behind. The first sniper gets a solo introduction. Other Lancers follow on the diagonals. There must be room to move a rock between the ship and the painted line.

**Fed the sniper a rock.** An ordinary or elite Lancer broken by a rock in a pilot-owned collision earns 35. Check both a full ship and a light fighter. A gun, a wall and an old occupant of the rock’s slot are separate controls. Seeing the kill class alone cannot tell us what struck it.

Read `node scripts/ci/look.mjs long-shots` for the gun and rock approaches. If the held rock misses, the pilot also tries Pin and a cut. Compare cover, kill and payment separately.

### 8 · Breadcrumbs

**60 seconds** • Wasps arrive before the Jackal’s introduction. Other Jackals and Darts follow. The [last surge](../../../src/data/swarmEvents.js) switches the ordinary quota to a clock in [the planner](../../../src/systems/survivalWavePlanner.js). That also keeps the enemies in full bodies under Big. Survivors can cross into round 9. Keep their original rewards.

**Swept three mines.** Sweep three distinct armed enemy mines with a moving, loaded Rope or its release for 40. A wreck can brush a fuse without spending its weight. The mine snaps once and deals zero damage to the load. The friendly drift field belongs to the pilot. It shares six mine slots with the room. If four mines are still up, leave one flank open. On seed 73311 [the split pair](https://github.com/coldshalamov/SpaceFace/actions/runs/53127200368) left 9 hull and one sweep against [245 hull and eight sweeps](https://github.com/coldshalamov/SpaceFace/actions/runs/53123102553) with the pair together. Both GitHub layouts repeated the eight sweeps, 245 hull and 40 Scrap after restoring the opening. The card reported two new mines, matching both placements. Compare the placements in `mines` and `mines-big`. Keep friendly mines, Dart explosions and loose rocks out of the sweep count. Check a real Jackal trail and the gap between launch and arming before tuning the number.

### 9 · Tug of War

**32 new ships** • Four Wasps start the round. The solo Raider arrives at four seconds, followed by a group of four Raiders and three Bruisers. Another Bruiser closes. Allow for the previous round’s survivors when judging pressure.

**Bowled a Bruiser with a Raider.** A 78-ton Raider on its own is light for a fresh 150-ton bow. Bring extra weight or find a target that has already taken a hit. Earn 45 for the lethal pilot release or redirected blow. Follow the Raider’s own generation through wreckage on a flying core. A Bruiser touching a stray Raider or dying to the gun is an ordinary kill. The Raider pilot used to lose 46 shots against stations. Changing to an exposed flank and finishing the pass cleared 32 ships in 103.9 seconds for 45 Scrap in [the stock Hornet comparison](https://github.com/coldshalamov/SpaceFace/actions/runs/53131475502).

### 10 · Corsair Wing

**22 ships** • Follow five Corsair aces through their break and reform. Three Wasps enter in front and three Choir Zealots behind. Read individual wing members, with no shared health bar or generic half-health call.

**Put an ace through the press.** Only a pilot-owned lethal jaw hit on this wave’s stamped ace pays 50. Try the same shove just after the closing stroke. A wall kill, an escort and a wingman that flies in on its own should stay separate. Cryo and Lagrange have no shop press bonus.

Use [the course](../../../src/data/swarmCourse.js) for the actual opening, turn and clear lines. A new line belongs there when the pilot has a different decision to make. Preserve the sound team’s score map separately.

### 11 · The Umbrella

**30 ships** • Six Wasps approach on the diagonal. The Warden covers four Lancers in front and three more arrive from the northeast. Can the pilot pick out the shield source before firing through the Wasps?

**Closed the umbrella early.** Kill a Warden with guns or an object before the fourth ship falls for 55 Scrap. The first three losses include accidents. A stray Warden death earns nothing. On Big, check the order against the light fighters too.

### 12 · Delivery

**32 ships** • Five Wasps, four Choir and two Corsairs cover the approach. A Picket is due at four seconds. The three Reavers have seats on the freight. The first loaded departure starts Kiln’s call. Compare the [missile defenses](../../../docs/GAME_EVIDENCE.md) under `picket` separately from the delivery.

**Returned the parcel unopened.** Pull a loaded container off the line before its rider steps down. Keep it moving until it carries the rider out for 60 Scrap. A stalled box puts the passenger back in the fight. A cut alone, someone else’s pull or a replacement rider earns nothing. Follow the marked lane into the tunnel. A box driving into the side wall does not count. Get onto the track before turning west. Keep the line through the turn. Releasing on the first clean heading lost the passenger. In [the stock Hornet comparison](https://github.com/coldshalamov/SpaceFace/actions/runs/53131475502) both towing and reeling caught box 438 at tick 1,382, pulled for 30 ticks and returned one rider for 60 Scrap with 156 hull left. The previous mark was 424. Check the displayed mark during the turn before judging the aim. Compare both flights with `node scripts/ci/look.mjs delivery --run=53131475502`. The [freight test](../../../test/swarm-course-twists.test.mjs) supplies tension directly. Only the pilot run checks whether the controls can produce it. Check the [award at clear](../../../test/swarm-round-ledger.test.mjs) separately.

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

**Clean through traffic.** Watch a loaded train leave, then clear without getting hit by freight for 80 Scrap. Kiln calls the first departure. A warning, an empty lane or a train from another round cannot qualify. The [stock Hornet](https://github.com/coldshalamov/SpaceFace/actions/runs/53119140001) cleared after one departure with no freight collisions and earned 80 Scrap. Compare later runs with `node scripts/ci/look.mjs passage`.

### 17 · No Small Change

**Paid in large bills.** Send a Bruiser or Anchor through a point defence Screen for 85 Scrap. The heavy must land the killing blow with credit to the pilot. Compare a glancing hit followed by gunfire. In `node scripts/ci/look.mjs large-bills`, check the gun pass against the tow. A released load needs its own proof even when a direct hit would also pay. In [the stock Hornet comparison](https://github.com/coldshalamov/SpaceFace/actions/runs/53131475502) the tow cleared after 35 kills and earned 85 Scrap with a packed throw. The gun pass was still fighting with 18 kills.

### 18 · Highway Robbery

**Robbed the robbers.** Survive a minute. Let a Reaver steal real Scrap, chase it down and recover every credit before the bell for a tenth of the timed purse. A thief still carrying money at the bell costs the bonus, even if nobody escaped. A refund must leave the crowd gift unchanged. With 30 earned and 150 recovered the four pickups total 50, just as they do with 30 earned and no theft.

### 19 · The Law

**Booked the law under freight.** Lead a Lawman or Cutter into the train for 95 Scrap. The train must finish the job. Check a freight graze followed by a gun kill against the same crossing.

### 20 · The Yardmaster

**Delivered the Yardmaster.** Watch for the actual reversal. Put the boss under a train, or hit him with a container and finish him in the three seconds he staggers, for 100 Scrap. Compare the next tick outside the window.

The [round ledger](../../../test/swarm-round-ledger.test.mjs) and [twist checks](../../../test/swarm-course-twists.test.mjs) cover scoring and event order. A player still has to find and pull off each move.

### 21 · The Wall

**Punched through with a Wasp.** The Bruisers step forward. Use a Wasp from the loose line against a Bruiser or a flank Anchor for 105 Scrap. A Lawman makes a useful comparison target. Compare the gun and sling in `wasp-wall`. On cafa3dc138 core 342 left at tick 2,324 and broke Bruiser 376 one tick later. The pilot died at tick 4,335. Test survival after release before changing the load.

### 22 · Chain Gang

**Swung one into the other.** Kill a ship with its own assigned partner for 110 Scrap. Try both ends, including the third ship that can join a pair. A new ship reusing the old partner’s number must fail. Both passes on cafa3dc138 paid 110. Only the swing showed a Rope kill. Check whether players can tell the partner did the damage.

### 23 · The Choir

**Shot the conductor.** Follow the guard link. Make the singer the first Choir kill for 115 Scrap. Any earlier Choir death spoils the attempt. The pilot must earn the kill, by gun or by using the room. On seed 73311 both the nearest target and the deliberate hunt paid 115. Compare a seed with a guard closer than the singer before tuning the song.

### 24 · Everything Must Go

**Bought low under fire.** Spend Scrap at two different pads before the ninety-second sale closes. The floor must have applied its discount. Buying twice at one pad or taking a free swap counts at most once. Check both sides of the deadline.

### 25 · The Anvil

**Split the seam.** Watch for recovery after the rivet sweep. Throw mass into the exposed stern for 125 Scrap. Check the hit for an open seam, the pilot’s throw and actual damage. A drifting rock can hurt the Anvil without earning the bonus.

### 26 · The Umbrella, Again

Drop both Wardens within ten seconds of each other for 130 Scrap. Either wing can go first. Compare a pilot kill on each wing with a stray kill on one.

### 27 · Tailgate

**Caught him in his seat.** Kill the Bruiser while he is still riding live freight for 135 Scrap. Compare the same shot just after he steps down.

### 28 · Black Friday

**Three kinds of scrap.** Use the room to kill three distinct enemy types for 140 Scrap. Another Wasp cannot stand in for the third type. Try a mix of slings and machinery.

### 29 · Quiet

**Dropped ten in ten seconds.** Use the quiet to set up the first swing. Count ten pilot kills in the ten seconds starting at the actual turn for 145 Scrap. Check a missing turn and an accidental kill among the ten.

### 30 · The Forge Regent

**Returned the crown.** In the last act, take the crown plate from this fight and drive it back into the Regent for 150 Scrap. Check that it did damage. An ordinary plate and a rejected collision both miss.

For these ten rounds, check [the scoring tests](../../../test/swarm-round-ledger.test.mjs) first. The tests supply events. Verify each move with ordinary controls before calling it practical.

## Part C · Who owns the result

- **What the pilot did** • [Round facts](../../../src/systems/swarmRoundLedger.js) count damage, contact partners, returned ordnance and kills. [The twist system](../../../src/systems/swarmCourseTwists.js) publishes the facts at clear. A kill attributed to the room can be a ram, a blast or a throw. Zero gun kills alone cannot prove the pilot never fired.
- **What pays** • [Survival rewards](../../../src/systems/survivalRewards.js) already grants one tenth of the round’s base pay for a proven flourish. [Exercise both signs of the rule](../../../test/swarm-round-ledger.test.mjs) before adding a line to the [course](../../../src/data/swarmCourse.js). Check that clear, the break and results say the same thing.
- **What can be returned** • A [Picket arrives with the freight](../../../test/picket-fight.test.mjs) in round 12. Keep three riders. Test shooting down a seeker, shoving the pair back and missing. Only an actual returned missile kill earns that description.
- **Which room speaks** • Resolve [room overrides](../../../src/data/swarmRoomCourses.js) before checking the turn, the clear or a signature trick. Leave cast, twist and music experiments in their respective files. The [board](../fh2-jobs.json) holds dependencies and the owner’s pending decisions.
