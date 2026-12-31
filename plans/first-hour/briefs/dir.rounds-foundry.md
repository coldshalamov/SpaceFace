# Round sheets · the Foundry

> **21 December 2026.** The numbers, words and order in [the hit game](dir.hit-game.md) win over this sheet. Round 2 is fodder and then one Corsair, round 3 ends with one Reaver, Lancers debut in round 7, and the heaviest ship of a round arrives last, when ten are left.

**What the player gets.** Every Foundry round is a situation you could name to a friend: a setup you read in two
seconds, one twist, and one clever way through. The game stamps the clever way in the breath, Kiln has three lines per
round, and the music knows where the round turns.

**Files it touches.** `src/data/swarmCourse.js`, `src/data/swarmCourseCast.js`, `src/data/swarmTwists.js`,
`src/systems/swarmCourseTwists.js`, `src/systems/survivalAnnounce.js`, `src/audio/scoreDirector.js`,
`src/systems/survivalArena.js` (crane), `src/systems/swarmFloor.js` and `src/systems/cloak.js` (pad lamps),
`src/systems/weapons.js` (paint), `src/render/vfx/weaponImpactVfx.js`. Rooms: `dir.rounds-lagrange.md`, `dir.rounds-cryo.md`.

**Check in play.** Rounds 1, 16, 21, 23, 26 and 28: read the first two seconds without help, hear the turn line at the
turn, and see the flourish stamp in the breath when you beat the round the clever way.

Designed by DIRECT-ROUND-SHEETS, 20 December 2026. Recipe: fight recipe 4 (named round), recipe 10 (Kiln line),
world recipe 10 (music). Owner rulings and build_map.md win over anything here.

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

The turn is the one moment a round changes. The round ledger (SIM-ROUND-LEDGER, in `swarmCourseTwists`) emits
`swarm:roundTurn { wave, arenaId, turnOn, atS }` once per round, the first time the row's `turnOn` holds:

| `turnOn` | Fires when |
|---|---|
| `twist` | the round's twist module calls `host.turn()` (each module below names its moment) |
| `half` | owed kills reach `Math.ceil(swarmRoundBudget(wave) / 2)` |
| `lastFive` | `swarmRoundBudget(wave) - kills <= 5` |
| `bossHalf` | the first `swarm:bossHp` this round whose hull fraction is `<= 0.5` |

The [score](../../../src/audio/bandScore.js) follows `swarm:roundTurn`. Keep that beat clear of extra radio chatter.
The earlier `kiln.turn` lines below are alternate writing. The [live plan](../../../src/data/swarmCourse.js)
gives Kiln one remark on entry and a signed tally on the way out.

### A4. Round facts and the flourish

SIM-ROUND-LEDGER keeps one facts object per round inside `swarmCourseTwists` (it already owns the round boundary). It is
reset on `run:wavePlanned`, counted from the events below, and published as
`swarm:roundFacts { wave, arenaId, facts }` on `run:waveCleared`, before the twist module tears down. Never saved.

| Fact | Counts | Producer |
|---|---|---|
| `budget` | `swarmRoundBudget(wave)` | `src/data/swarmCourseCast.js` |
| `kills` | owed hostiles killed (`entity:killed`, victim `data.runCohort === 'survival'`, `targetHostileToPlayer`) | `entity:killed` |
| `gunKills`, `roomKills` | kills by `swarmKillClass(payload, victim, state)` `'gun'` / `'room'` | `src/systems/survivalRewards.js:147` |
| `killOrder` | one entry per kill, in order: `{ loot, cls, elite, singer, by, sling, shock, shattered, swallowed, burn, t }` | below |
| `hullHits` | `combat:damage` with `targetId === state.playerId` and `applied > 0` | `src/combat/damage.js:859` |
| `freightStruck` | `freight:contact` with `player: true`, plus `combat:damage` from the pilot whose target has `data.freightString != null` | `src/systems/freightLane.js:379` |
| `padsBought` | `swarm:floorPadBought` | `src/systems/swarmFloor.js:714` |
| `ordnanceKills` | `swarm:returnToSender`, plus each hostile kill whose victim id is in the `hits` of a `charge:detonated` that fired in the same or previous tick and is enemy ordnance: `trigger === 'detonator_dart'` (`src/systems/impulseCharges.js:907`) or a charge whose placing owner is a hostile ship (the Jackal's mines, `src/ai/mineLayerVerb.js:272`) | impulse charges + seekers |
| `crusherKills` | kills with `cause === 'crusher'` | `src/systems/combat.js:1059` |
| `freightKills` | kills whose victim has `data.freightCrushedBy != null` or a `freight:contact` with `killed: true` | `freightLane.js:316,379` |
| `timeS`, `turnAtS` | seconds from `run:waveStarted` to clear, and to the turn | sim clock |
| `module` | facts the twist module sets with `host.fact(name, value)` | each module |

Room facts (SIM-ROUND-LEDGER-ROOMS): `slingKills` (victim or its `impactorId` had `lagrange:slingshot` in the last 3 s),
`swallowed` (`lagrange:swallowed` on a hostile ship), `shockKills` (victim id in `swarm:cryoWeather` cue
`thermal_shock` within 2 s before death), `shatterKills` (`entity:killed` with `shattered: true`), `burnKills` (kills with
`burn` true), `burn` (any room): on `entity:killed`, the victim's
`state.combat.entities[id].statuses.status_burning` is set (read the way `src/systems/survivalArena.js:1873` reads it;
false if the runtime is gone). The Foundry furnace and Lagrange's re-entry burn both set that status.

`killOrder` entry: `loot` victim `lootTableId`; `cls` its `swarmKillClass`; `elite` victim has a string
`data.swarmAffix`; `singer` victim `data.swarmChoirSinger === true`; `boss` victim has `data.boss?.kind === 'swarm'` and `data.boss.wave === wave` (the boss bar's own test, `src/systems/swarmJuice.js:1256`); `by` is
one of: the impactor's `lootTableId` (from `entity:killed` `impactorId`); `'freight'` (impactor has
`data.freightString != null`, or the victim has `data.freightCrushedBy`); `'billet'` (impactor `data.propRole === 'billet'`);
`'missile'` (impactor `data.seeker === true`); `'crusher'` (cause `'crusher'`, or a lethal `combat:crushed`
naming the victim, `src/systems/survivalArena.js:2581`); `'throat'` (`lagrange:swallowed` on the victim; the throat kills through the crusher path, so `'throat'` wins over `'crusher'`); else `null`.
`sling`, `shock`,
`shattered`, `swallowed`, `burn` are booleans as above; `t` is seconds since round start.

**The flourish** (PLAY-TRICK-RECEIPT evaluates it): `flourish.test` is a pure function `(f) => boolean` written inline on
the row. True at round clear: the breath stamps `flourish.line` once and pays a tenth of the round's base pay in Scrap
(PLAY-TRICK-RECEIPT's call). False: nothing shows. Run Over lists stamped lines under **Clean**. A flourish never
penalises. A boss round's flourish reads the boss's own `killOrder` entry (`loot === 'dreadnought_boss'` or the boss
score's hull id; the ledger marks it `boss: true`).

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

Room law: **banks**. Walls, the press, the furnace, the crusher (rounds 10, 20, 30), the bridge crane's billet (one drop
every 20 s), the freight lane at z 800 and the shutters kill what you throw into them; a room kill pays 2.5×. Gates:
the eight Foundry bearings. Lead instrument: struck metal.

Cast counts are whole-round bodies and sum to `SWARM_ROUND_BUDGET`. A non-boss round's opening packages sum to `swarmPressureAt(round, 0)` (19 from round 16 on; `test/swarm-course-cast.test.mjs:159` pins it), and the stream fills the rest; room casts keep the same rule. "Built" means the cast in
`src/data/swarmCourseCast.js` stands; stream rounds give the stream weights and the resulting share.

### 1 · Ten Wasps
- **Cast (10):** Wasp 10 (3 hold, 7 follow). Built.
- **Idea:** a ship is something you throw.
- **First two seconds:** three Wasps idle in the gatehouse door ahead; a glowing slag rock 120 WU off the nose; the crane trolley clanks overhead.
- **Law:** a thrown Wasp dies on the wall.
- **Flourish:** `f => f.killOrder[0]?.cls === 'room'` · "Opened with a throw."
- **Kiln:** Open "One gate. Box and throw." · Turn (`half`) "Five left. Make it look easy." · Clear "Ten. The house has seen worse."
- **Music:** open pulse · turn bass.

### 2 · Second Helpings
- **Cast (16):** Wasp 15 in packs of five, Corsair 1 (last, with ten left). Built.
- **Idea:** one dead Wasp catches the next.
- Five Wasps open at the gatehouse. When the second flare lights on the opposite partition, turn to meet that pack or swing a survivor across its path. If the pilot has left the court, the local doors take over. The flare follows the actual arrival.
- **Law:** shots stop on what you are swinging.
- **Flourish:** `f => f.gunKills === 0` · "Never fired a shot."
- **Kiln:** Open "Go back for more. A Corsair is coming." · Turn (`half`) "Bigger. It should be bigger." · Clear "Second helping. Still hungry?"
- **Music:** open pulse · turn bass.

### 3 · Hot Potato
- **Cast (20):** Dart 14, Wasp 6 (one Dart alone first). Built.
- **Idea:** an enemy bomb is your ammunition.
- The first Dart has the floor alone. The file behind it is a target for Shove. Watch for three more Wasps approaching the other side of the hearth.
- **Law:** a Dart thrown into the wall still blows.
- **Flourish:** `f => f.ordnanceKills >= 3` · "Returned their own bomb."
- **Kiln:** Open "Catch the Dart. Throw it home." · Turn (`half`) "That one's lit. Hands, not guns." · Clear "Nobody lost a finger. Today."
- **Music:** open pulse · turn lead.

### 4 · Mind the Gap
- **Cast (24):** Wasp 22, Tug 1, Bruiser 1 (plated bow, gun damage ×0.08; last, by the front door, with ten left). Built, with the press approaches.
- **Idea:** plate shrugs guns; mass does not.
- **First two seconds:** nine Wasps fan in on both diagonals, a Tug behind them with a loose rock; the start press gapes to your left.
- **Law:** the press gap: throw the Bruiser into the press.
- **Flourish:** `f => f.killOrder.some(k => k.loot === 'bruiser_brawler' && k.cls === 'room')` · "Moved the immovable."
- **Kiln:** Open "One Bruiser. Bring eight." · Turn (`half`) "He's not getting lighter, darling." · Clear "Big ones fall loud. Noted."
- **Music:** open pulse · turn bass.

### 5 · Iron Maw (boss)
- **Cast (18):** Iron Maw 1; chaff Dart 10, Wasp 7. Built.
- **Idea:** feed the boss its own Darts after the broadside.
- **Law:** the furnace behind the Maw's jaw; a Dart thrown into the jaw after the broadside.
- **First two seconds:** the lights drop a third; the Maw's stencil plate; the furnace glowing behind its jaw.
- **Flourish:** `f => f.killOrder.some(k => k.boss && k.cls === 'room')` · "Fed the Maw its supper."
- **Kiln:** Open "Throw right after its broadside." · Turn (`bossHalf`) "Half a jaw. Keep feeding." · Clear "Iron, meet furnace. Furnace wins."
- **Music:** open pulse, bass · turn lead.

### 6 · The Charge
- **Cast (26):** Open with 3 Bruisers, 6 Wasps and 1 Choir Zealot. Stream 6 Wasps to 2 Bruisers and 2 Zealots. A Bruiser closes.
- **Idea:** Stick a dead Bruiser to the crate. Its full weight counts when you release, enough to break the next Bruiser.
- **First two seconds:** three Wasps at the front door; shutters sliding slow across the middle; no charge lines yet.
- **Law:** a Bruiser that misses you meets the wall at full speed.
- **Flourish:** `f => f.killOrder.some(k => k.loot === 'bruiser_brawler' && k.by === 'bruiser_brawler')` · "Bowled one Bruiser with another."
- **Kiln:** Open "Get a dead Bruiser stuck on. Let go." · Turn (`half`) "Halfway. The big ones still miss." · Clear "Walls are cheaper than you. Remember that."
- **Music:** open pulse · turn bass.

### 7 · Long Shots
- **Cast (28):** stream Lancer 6 : Wasp 4 (about 17 / 11). The run's first Lancer is met here, alone, before the others. Built.
- **Idea:** rocks are cover; close the distance behind them.
- **First two seconds:** Wasps front and back; cover rocks sit on the loose plate. Four seconds in, the first Lancer's aim beam paints a line across the floor.
- **Law:** bolts stop on rock and plate.
- **Flourish:** `f => f.killOrder.some(k => k.loot === 'lancer_sniper' && k.elite && k.cls === 'room')` · "Fed the sniper a rock."
- **Kiln:** Open "Snipers at the edges. Rocks stop them." · Turn (`half`) "That beam has your name on it." · Clear "Long shots. Short careers."
- **Music:** open pulse · turn bass.

### 8 · Breadcrumbs
- **Cast (30):** stream Jackal 6 : Dart 3 : Wasp 3 (about 15 / 7 / 8). The Jackal teaches mines here.
- **Idea:** their mines are yours.
- **First two seconds:** one Jackal alone lays a blinking mine trail across the lane-close shutters.
- **Law:** Each wreck on a held or thrown haul can set off a mine it touches. The haul keeps its ships and speed.
- **Flourish:** `f => f.ordnanceKills >= 4` · "Swept them with their own mines."
- **Kiln:** Open "Swing your haul through their mines." · Turn (`half`) "Mind the crumbs, darling. They bite." · Clear "Floor's clean. Mostly."
- **Music:** open pulse · turn bass.

### 9 · Tug of War
- **Cast (32):** stream Tether Raider 6 : Bruiser 2 : Wasp 3 (about 17 / 6 / 9). Built.
- **Idea:** hooked? pull harder, then throw them.
- **First two seconds:** one Tether Raider alone, its red rope-shot tell aimed at you from 400 WU.
- **Law:** the absorbent screen keeps hooked bodies close.
- **Flourish:** `f => f.killOrder.some(k => k.loot === 'bruiser_brawler' && k.by === 'tether_control_raider')` · "Swung the Raider into his Bruiser."
- **Kiln:** Open "Latched on? Let your haul go at him." · Turn (`half`) "He thinks he's towing you. Sweet." · Clear "Rope goes both ways. They learn slowly."
- **Music:** open pulse · turn bass.

### 10 · Corsair Wing (boss)
- **Cast (22):** Corsair aces 5; chaff Wasp 10, Choir 7. Built.
- **Idea:** pin one Corsair mid-pass and the wing breaks.
- **Law:** the crusher: a pinned ace thrown into its jaws.
- **First two seconds:** five red blades in a V along the far wall; the lights drop a third; the crusher's jaws grind awake.
- **Flourish:** `f => f.killOrder.some(k => k.loot === 'corsair_raider' && k.by === 'crusher')` · "Put an ace through the crusher."
- **Kiln:** Open "Break the wing. Then mind the crusher." · Turn (`bossHalf`) "Formation's ragged. Pull another thread." · Clear "Five aces. Zero pensions."
- **Music:** open pulse, bass · turn lead.

### 11 · The Umbrella
- **Cast (30):** stream Lancer 5 : Wasp 4 : Warden 3 (about 13 / 10 / 7). Built.
- **Idea:** kill the Warden and the battery goes bare.
- **First two seconds:** an amber dome over a Lancer line at the front door; six Wasps strung out on the west diagonal.
- **Law:** bait the umbrella under the crane; a billet flattens it.
- **Flourish:** `f => f.killOrder.slice(0, 3).some(k => k.loot === 'warden_escort')` · "Closed the umbrella first."
- **Kiln:** Open "Kill the Warden. The rest go bare." · Turn (`half`) "Nice umbrella. Shame about the weather." · Clear "Bare and broke. Lovely."
- **Music:** open pulse · turn bass.

### 12 · Delivery
- **Cast (32)** opens with five Wasps, four Choir, two Corsairs, three Reavers on freight and a solo Picket due at tick 240. The stream keeps its Wasp 5 / Choir 4 / Corsair 3 / Reaver 3 weights. The missile rack replaces a free escort and never takes a rider’s seat.
- **Idea:** freight carries riders; cut the container loose before it stops.
- **First two seconds:** the freight horn; amber lane lights rolling along the lane; three Reavers seated on containers.
- **Law:** freight.
- **Flourish:** `f => (f.module.ridersCarried || 0) >= 1` · "Sent the riders back unopened." (the delivery module sets `ridersCarried` when a cut container carries its rider out of the room)
- **Kiln:** Open "Cut the container loose before it stops." · Turn (`twist`: first `freight:departed`) "Special delivery. Signature required." · Clear "Return to depot. No tip."
- **Music:** open pulse · turn bass.

### 13 · Lights Out
- **Cast (33):** stream Ghost 7 : Wasp 3 (about 23 / 10). Built.
- **Idea:** follow the lane lights; Ghosts strike from the dark.
- **First two seconds:** the room falls to a quarter light over two seconds; the lane lights stay amber; one shimmer ripples at the far door.
- **Law:** lane lights.
- **Flourish:** `f => f.killOrder.findIndex(k => k.loot === 'quiet_ghost') === f.killOrder.findIndex(k => k.loot === 'quiet_ghost' && k.elite)` · "Caught the first ghost early."
- **Kiln:** Open "Follow the lane lights. Fear the dark." · Turn (`half`) "Something in here owes me money." · Clear "Lights on. Nobody screamed. Disappointing."
- **Music:** open pulse · mute harmony.

### 14 · Pinned Down
- **Cast (34):** stream Anchor 6 : Wasp 3 : Corsair 2 (about 18 / 10 / 6). Built.
- **Idea:** Anchors pin your toys; keep throwing.
- **First two seconds:** one Anchor Controller alone; a violet ring opens over the loose rocks nearest you.
- **Law:** shutters cross the throwing lanes.
- **Flourish:** `f => f.killOrder.some(k => k.loot === 'field_anchor_controller' && k.elite && k.cls === 'room' && k.t <= 30)` · "Dropped the anchor early."
- **Kiln:** Open "They pin your toys. Don't stop throwing." · Turn (`half`) "That ring is not jewellery." · Clear "Unpinned. Unbothered. Underpaid."
- **Music:** open pulse · turn bass.

### 15 · Mirrorjaw Foreman (boss)
- **Cast (24):** Foreman 1; chaff Wasp 12, Choir 6, Dart 5. Built.
- **Idea:** guns come back at you; hit it with a rock.
- **Law:** banks: a rock off the wall ignores the mirror.
- **First two seconds:** the lights drop; a chrome jaw reflects your own engine trail; three Darts circle the north-west door.
- **Flourish:** `f => f.killOrder.some(k => k.boss && k.cls === 'room')` · "Rocked the Foreman to sleep."
- **Kiln:** Open "Hit it with a rock, never guns." · Turn (`bossHalf`) "It's wearing your shots. Stop tailoring." · Clear "The Foreman's clocked off. Permanently."
- **Music:** open pulse, bass · turn lead.

Rounds 16 to 30 each add one **new relation** between things already met. None is an earlier round with bigger numbers.

### 16 · Rush Hour
- **New relation:** freight (12) × Wasps: traffic is their cover and your weapon.
- **Cast (34):** stream Wasp 4 : Choir 3 : Reaver 3 : Corsair 3 : Dart 2 (about 14 / 6 / 6 / 5 / 3). Built.
- **Law:** freight in both lanes at twice the cadence.
- **First two seconds:** amber lights blink in both lanes; a horn from the west portal; five Wasps tucked behind the parked string.
- **Flourish:** `f => (f.module.strings || 0) > 0 && f.freightStruck === 0` · "Clean through traffic." (the Rush Hour module counts `strings` departed, so a round with no traffic never stamps)
- **Kiln:** Open "Both lanes run. Let traffic do it." · Turn (`twist`: first rush string departs) "Mind the gap. Or don't." · Clear "Traffic's moving. You're not under it."
- **Music:** open pulse · turn bass.

### 17 · No Small Change
- **New relation:** the size of a throw × point defence.
- **Cast (35):** stream PD Screen 5 : Bruiser 4 : Anchor 3 : Wasp 2 (about 13 / 10 / 7 / 5). Built.
- **Law:** banks: a thrown heavy meets the wall at full speed.
- **First two seconds:** Bruisers and Anchors already in the room at north-west and north-east; a PD tracer stream test-fires at a pebble.
- **Flourish:** `f => f.killOrder.some(k => k.loot === 'pd_screen_escort' && (k.by === 'bruiser_brawler' || k.by === 'field_anchor_controller'))` · "Paid in large bills."
- **Kiln:** Open "Small things die. Throw something big." · Turn (`half`) "Their screen eats pebbles. Feed it furniture." · Clear "Big notes only. Good."
- **Music:** open pulse · turn bass.

### 18 · Highway Robbery
- **New relation:** Reavers × your Scrap: money on the glass becomes a target.
- **Cast (36):** stream Reaver 7 : Wasp 4 (about 23 / 13). Built.
- **Law:** alternating shutters cross the chase.
- **First two seconds:** four Reavers at the front door, call flares lit; your Scrap glowing on the glass.
- **Flourish:** `f => (f.module.thefts || 0) >= 1 && (f.module.scrapEscaped || 0) === 0` · "Robbed the robbers." (the highway robbery module sets `thefts` on each lift and `scrapEscaped` when a thief leaves the room carrying)
- **Kiln:** Open "They steal Scrap. Chase them down." · Turn (`twist`: first theft) "That was your money. Allegedly." · Clear "Recovered goods. Minus handling."
- **Music:** open pulse · turn lead.

### 19 · The Law
- **New relation:** the room's own rules × the enemy: Lawmen obey lane lights.
- **Cast (37):** stream Lawman 5 : Cutter 5 : Wasp 2 (about 15 / 15 / 7). Built.
- **Law:** lane lights and freight.
- **First two seconds:** three Cutters at the north-west door, an EMP ring blooming; one Lawman brakes hard at an amber lane light.
- **Flourish:** `f => f.killOrder.some(k => k.loot === 'patrol_lawman' && k.by === 'freight')` · "Booked the law under freight."
- **Kiln:** Open "They stop for lane lights. Bait them." · Turn (`half`) "Officer. Lovely evening for a crossing." · Clear "No witnesses. No paperwork."
- **Music:** open pulse · turn bass.

### 20 · The Yardmaster (boss)
- **New relation:** the room's freight becomes the boss's weapon.
- **Cast (26):** Yardmaster 1; chaff Wasp 11, Corsair 7, Choir 7. Built.
- **Law:** freight lanes the boss reverses, and shutters.
- **First two seconds:** the lights drop; the crane hook swings on its rail; both lanes' lights flick red.
- **Flourish:** `f => f.killOrder.some(k => k.boss && k.by === 'freight')` · "Delivered the Yardmaster."
- **Kiln:** Open "Watch the lanes. They'll turn mid-fight." · Turn (`twist`: first lane reversal) "He's rerouted you. Reroute him." · Clear "Yard's closed. Lights off behind you."
- **Music:** open pulse, bass · turn lead.

### 21 · Overtime (new; replaces The Wall)
- **New relation:** speed buys a weapon. The round's clock is the crane lowering a billet, and killing fast wins it.
- **Cast (36):** opening Wasp 6 (front, tick 0), Wasp 6 (rear, tick 12), Reaver 6 (nw, tick 24), Corsair 1 (ne, tick 36, `role: 'pressure'`) = 19 (the round's opening pressure); stream Corsair 5 : Bruiser 6 : Choir 6 for the last 17 (about 5 / 6 / 6). One Reaver package of the six is `count: 1, role: 'elite'`; the other five follow as one package.
- **The rule:** at round start the crane runs one billet to the drop (2.5 s) and **holds it 40 s** with the floor stencil lit the whole hold. A chip on the glass counts it down: `OVERTIME` with 40 s. When owed kills reach **24**, the clamp trips at once and the billet falls free: an ordinary billet (`FOUNDRY_BILLET`: one strike flattens any non-boss hull). If the 40 s run out first, the trolley carries the billet back to the hoist house and melts it: no billet this round. No other crane load runs this round.
- **Law:** the bridge crane's billet: one strike flattens any hull but a boss.
- **First two seconds:** a billet hangs from the crane 60 WU above mid-rail, its stencil ring lit on the deck; the `OVERTIME 40` chip; six Wasps at the front door.
- **Flourish:** `f => f.killOrder.filter(k => k.by === 'billet').length >= 2` · "Paid the late shift in steel."
- **Kiln:** Open "Clear the floor before the billet drops." · Turn (`twist`: clamp trips or the billet is reclaimed) "Late shift's in. Clock's off." · Clear "Overtime paid. Don't expect it twice."
- **Music:** open pulse, bass · turn lead.
- **Deletes:** the course row 'The Wall' and its `reef_surge` reference (the card stays in `swarmEvents.js` for other callers). `fh2-backhalf-twenty-one` retires (see Changes).

### 22 · Chain Gang
- **New relation:** their tethers × mass: swing one body and its partner comes too.
- **Cast (37):** stream Wasp 4 : Choir 4 : Tether Raider 4 : Reaver 3 (about 10 / 10 / 10 / 7). Built.
- **Law:** loose plate cover and the walls.
- **First two seconds:** pairs joined by red tethers drift through the front door; a heavy Tether Raider anchors a light Wasp.
- **Flourish:** `f => (f.module.pairsTogether || 0) >= 1` · "Bagged a pair in one swing." (the chain gang module sets `pairsTogether` when both ends of one tether die within 0.5 s)
- **Kiln:** Open "Swing one. You'll swing them all." · Turn (`half`) "Chained together. Dying together. Romantic." · Clear "Chain's broken. Gang's buried."
- **Music:** open pulse · turn bass.

### 23 · The Choir
- **New relation:** one hidden body's life is the whole pack's armour.
- **Cast (38):** stream Choir 8 : Wasp 2 (about 31 / 7); the ring of 18 Zealots opens on every door. Built.
- **Law:** the absorbent screen keeps the pack bunched.
- **First two seconds:** Zealots step out of every door at once in a ring; a teal guard link threads from one of them to six packmates.
- **Flourish:** `f => f.killOrder.find(k => k.loot === 'choir_zealot')?.singer === true` · "Shot the conductor."
- **Kiln:** Open "Find the singer. Break the song." · Turn (`twist`: the singer dies) "Silence. Finally. Carry on." · Clear "No encore."
- **Music:** open pulse, harmony (the song) · cut harmony at the turn.

### 24 · Everything Must Go
- **New relation:** the shop × a siege: half price while the room doubles.
- **Cast (39):** stream Wasp 4 : Choir 3 : Reaver 3 : Corsair 3 : Dart 2 (about 11 / 8 / 8 / 8 / 4). Built.
- **Law:** the furnace takes what you throw.
- **First two seconds:** every pad lamp flips to a red half-price stencil; a till bell; the crowd already through three doors.
- **Flourish:** `f => f.padsBought >= 3` · "Bought low under fire."
- **Kiln:** Open "Half price. Double trouble. Ninety seconds." · Turn (`half`) "Stock's moving. So are they." · Clear "Sale's over. Receipts in the furnace."
- **Music:** open pulse, bass · turn lead.

### 25 · The Anvil (boss)
- **New relation:** the thing that will not move is your anchor.
- **Cast (28):** Anvil 1; chaff Wasp 11, Dart 9, Choir 7. Built.
- **Law:** the crusher's jaws.
- **First two seconds:** the Anvil sits dead centre, unmoved by the crusher's first bite; Wasps at three gates.
- **Flourish:** `f => f.killOrder.some(k => k.boss && k.by === 'crusher')` · "Fed the Anvil to the crusher."
- **Kiln:** Open "It won't move. Feed it everything else." · Turn (`bossHalf`) "Dented. Barely. Keep hammering." · Clear "Anvil's scrap. Scrap's mine."
- **Music:** open pulse, bass · turn lead.

### 26 · Return to Sender (planned replacement for The Umbrella, Again)

The live course still fields Lancers and Wardens here. Stage the proposed Pickets only when the paint rule and spent-missile handling work together.
- **New relation:** their ordnance is your only damage.
- **The rule:** for this round the pilot's guns fire paint: player gun projectiles deal 0 damage and 0 impulse, and each hit leaves a pink (#ff3fd4) spray-smiley splat for 1.2 s. Paint cannot shoot a missile down either. The Rope, Telekinesis, the powers, thrown bodies and the room kill as normal. This proposal needs a spent missile that the pilot can rope and throw as a bomb.
- **Cast (38):** the picket: 8 Pickets staged at tick 0 in a line on the front gate, `distance: 600`, one package each, the first `role: 'elite'`; each carries its own seeker pair. Opening also Wasp 7 (rear, tick 12) and Dart 4 (diagonal_b, tick 24) = 19 (the round's opening pressure). Stream Wasp 7 : Bruiser 2 (about 15 / 4).
- **Law:** banks: a redirected missile blows on whatever it meets.
- **First two seconds:** eight Pickets along the north wall, two missile pods glowing on each; your first trigger pull splashes pink smileys on the deck.
- **Flourish:** `f => f.killOrder.filter(k => k.loot === 'picket' && k.by === 'missile').length === 8` · "Returned the picket's mail." (`by: 'missile'` when the impactor is an enemy seeker body)
- **Kiln:** Open "Guns fire paint tonight. Use their mail." · Turn (`twist`: the first `swarm:returnToSender`) "Return to sender." · Clear "All post delivered. None signed for."
- **Music:** open pulse · turn lead.
- **Deletes:** the course row 'The Umbrella, Again'. `fh2-backhalf-twenty-six` retires (see Changes).

### 27 · Tailgate
- **New relation:** a heavy rides the traffic; cover that moves with the lane.
- **Cast (39):** stream Bruiser 5 : Wasp 4 : Corsair 3 (about 16 / 13 / 10); one staged Bruiser rides the freight. Built.
- **Law:** the freight lane.
- **First two seconds:** a plated Bruiser crouched on the third container of the west string; Wasps fanning from two gates.
- **Flourish:** `f => (f.module.riderKilledSeated || 0) >= 1` · "Knocked him off his ride." (the tailgate module sets `riderKilledSeated` when the seated heavy dies before stepping off)
- **Kiln:** Open "He rides freight. Hit him from the lane." (replaces the nine-word line) · Turn (`twist`: the string departs) "Fare dodger, third carriage." · Clear "Ticket inspected. Passenger discarded."
- **Music:** open pulse · turn bass.

### 28 · Last Orders (new; replaces Black Friday)
- **New relation:** the shop's lamps × Ghosts × the dark: light is cover, and it is running out.
- **The rule:** the room falls to a quarter light over 2 s (`swarm:arenaLights` 0.25, as Lights Out). Every Foundry pad lamp is a pool of cover the size of its light range (wall gun 190 WU, the Crate 160, the Forge 250, Tap 150, repair rack 160): a cloaked body inside a lit pool loses its cloak for 2 s, renewed every tick it stays. A bell rings and one pad goes dark every 6 s from 10 s in, in this order: Tap west (10 s), Tap east (16 s), wall gun north-east (22 s), wall gun south (28 s), repair rack (34 s), the Crate (40 s). The Forge pad stays lit to the end. A dark pad cannot be bought. All pads relight at round clear.
- **Cast (40):** Ghost 16, Wasp 14, Lancer 6, Reaver 4. Opening: Ghost 1 (`role: 'elite'`, front, tick 0), Wasp 6 (rear, tick 0), Ghost 5 (nw, tick 12), Wasp 4 (ne, tick 24), Lancer 3 (diagonal_a, tick 36) = 19 (the round's opening pressure). Stream Ghost 10 : Wasp 4 : Lancer 3 : Reaver 4 (about 10 / 4 / 3 / 4).
- **Law:** the dark and the pad lamps.
- **First two seconds:** the hall at quarter light; seven amber pad lamps the only colour; a bell rings twice; shimmer ripples at two doors.
- **Flourish:** `f => (f.module.ghosts || 0) > 0 && f.module.ghostsInLight === f.module.ghosts` · "Served every one under the lamp." (the module counts Ghost kills and those whose victim stood inside a lit pool)
- **Kiln:** Open "Last orders. Stay where the lamps are." · Turn (`twist`: the Crate's lamp goes dark) "One lamp left. Drink up." · Clear "Closing time. Out you go."
- **Music:** open pulse · turn bass · mute harmony.
- **Deletes:** the course row 'Black Friday', the `black_friday` module (`swarmCourseTwists.js:789-821`), its `SWARM_TWIST_BY_ID` row, and its test cases. `fh2-backhalf-twenty-eight` retires.

### 29 · Quiet
- **New relation:** time × every gate at once: nerve.
- **Cast (40):** stream Wasp 5 : Choir 3 : Reaver 3 : Corsair 2 (about 15 / 9 / 9 / 7). Built.
- **Law:** all eight gates at once.
- **First two seconds:** silence; the `QUIET 40` chip; eight gate lamps lit; only the Escapement ticks.
- **Flourish:** `f => f.killOrder.filter(k => k.t >= f.turnAtS && k.t <= f.turnAtS + 10).length >= 10` · "Dropped ten in ten seconds."
- **Kiln:** Open "Forty quiet seconds. Then every gate opens." · Turn (`twist`: the gates open) "Now." · Clear "Peace was nice while it lasted."
- **Music:** open none (pulse muted) · turn pulse, bass, lead.

### 30 · The Forge Regent (boss)
- **New relation:** every machine in the room at once.
- **Cast (30):** Regent 1; chaff Wasp 12, Dart 9, Choir 8. Built.
- **Law:** furnace and crusher together.
- **First two seconds:** the lights drop; furnace and crusher both lit; the Regent's crown glows over the furnace mouth.
- **Flourish:** `f => f.killOrder.some(k => k.boss && k.burn)` · "Crowned the Regent in slag."
- **Kiln:** Open "Feed furnace. Dodge furnace. Kill Regent." · Turn (`bossHalf`) "Half a crown. Take the rest." · Clear "Thirty. Somebody fetch my good pen."
- **Music:** open pulse, bass · turn lead.

---

## Part C · Changes to existing rows (the lead applies these)

- **PLAY-TRICK-RECEIPT:** add `dependsOn: ['SIM-ROUND-LEDGER']`. It evaluates `course.flourish.test(facts)` on `swarm:roundFacts` (A4) and pays a tenth of the round's base pay. Its proving cases are rounds 16 (Rush Hour) and 23 (The Choir) exactly as written above; the other flourishes land in CONTENT-ROUNDS-FOUNDRY-1-15 and -16-30 and the room sheet jobs, which depend on it.
- **SIM-SEEKERS-ANSWERED** starts in round 12. A Shove can turn both live missiles, and one direct starter pulse can intercept a missile before it hits. A returned missile that kills a hostile emits `swarm:returnToSender { victimId, missileId, ownerId }`. The ledger marks that kill `by: 'missile'`. Reserve the eight-rack line and its spoken turn for the planned round 26.
- **CONTENT-ROOM-CASTS:** add `dependsOn: ['STRUCT-ROOM-COURSE-TABLES']` (both edit `src/data/swarmCourse.js`); files unchanged. Its room casts for rounds 1 to 5 of Lagrange and Cryo go in one per-room override table in `src/data/swarmCourseCast.js`, `SWARM_ROOM_CASTS = { lagrange_crucible: { [round]: cast }, cryo_drift: { … } }`, that `swarmCastFor(wave, arenaId)` (`:530`) reads before the Foundry rows (CONTENT-ROUNDS-ROOM-CASTS-LATE adds four more rounds to it), built exactly as the `groups` in `dir.rounds-lagrange.md` and `dir.rounds-cryo.md`; the round words, flourishes and music for those rounds are CONTENT-ROUNDS-LAGRANGE-1-15 and CONTENT-ROUNDS-CRYO-1-15, so it writes none. Lagrange and Cryo round 2 are rope rounds like the Foundry's (the lock lesson stays at round 7). Rename Cryo's `signatureTrick` `ore_shotgun` to `shatter_shot` (word: "Shatter shot"). Its secrets and the past-30 recombination stay as written.
- **CONTENT-KILN-LINE-BANK:** round-keyed lines (`twist`, `kiln.turn`, `kiln.clear`) stay on the round rows; the bank holds event-keyed lines only. Do not move them.
- **fh2-backhalf-twenty-one, fh2-backhalf-twenty-six, fh2-backhalf-twenty-eight:** retire. Their rounds are replaced by Overtime, Return to Sender and Last Orders.
- **fh2-backhalf-nineteen:** cut its space clause; it is Foundry only. The room laws are PLAY-ROUND-BAND-PATROL (Lagrange) and PLAY-ROUND-FROST-LAW (Cryo).
- **fh2-orbit-freight, fh2-orbit-sling, fh2-orbit-eclipse, fh2-cold-rush:** mechanics only; the round words, flourish and music come from the room sheet jobs. Each adds its room to its module's twist arenas in `src/data/swarmTwists.js`. Version 1 is thirty rounds in three rooms, so these rows and fh2-backhalf-sixteen to -twenty-nine belong in the 30s, not 50s.
- **FX-MUSIC-ARRANGEMENT:** no change; FX-ROUND-MUSIC consumes its layers.

One disagreement, building on the call anyway: the packet seeds Overtime with "a crate"; the Foundry's crane already carries the billet, a hammer the pilot knows, so Overtime lowers a billet.
