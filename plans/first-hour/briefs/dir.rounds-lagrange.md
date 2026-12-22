# Round sheets · Lagrange

> **22 December 2026.** **These rounds wait.** First somebody flies [the room with a core you feed](../../../design/overhaul/world/blocks/lagrange.md) (DIRECT-THE-OTHER-TWO-ROOMS). Then they are rewritten round what was fun, starting from [the new thirty](../../../design/overhaul/world/atlas/swarm.md#round-by-round). Round 16 has no trains: the Foundry has the trains. The police line is outside the rim, in 26 to 29. The Tide is the boss in round 30.

> **21 December 2026.** The numbers, words and order in [the hit game](dir.hit-game.md) win over this sheet. The heaviest ship of a round arrives last, when ten are left.

**What the player gets.** In Lagrange every round is a gravity problem: the same enemies you met in the Foundry, asked
a different question by a collapsed core that pulls, a band that slings and a throat that swallows. A pilot who wins
here wins by letting go at the right moment.

**Files it touches.** `src/data/swarmRoomCourses.js` (`SWARM_ROOM_COURSES.lagrange_crucible`), read through `src/data/swarmCourse.js`
and `src/data/swarmCourseCast.js`. Conventions (fields, turn, facts, flourish, music, words): Part A of
`dir.rounds-foundry.md`. Rounds 1 to 5 are built by CONTENT-ROOM-CASTS; rounds 12, 13 and 16 keep their mechanics
in the room rows already on the list (fh2-orbit-sling, fh2-orbit-eclipse, fh2-orbit-freight); every row's words,
flourish and music are written by CONTENT-ROUNDS-LAGRANGE-1-15 and CONTENT-ROUNDS-LAGRANGE-16-30; round 19's patrol is
PLAY-ROUND-BAND-PATROL.

**Check in play.** Lagrange rounds 1, 4, 14 and 21: the first two seconds read without help, and the clever way is the
room's way (let go, sling, feed the throat).

Designed by DIRECT-ROUND-SHEETS, 20 December 2026.

## The room

Law: **pull** (verb: sling). The collapsed core sits west at (-1050, 0): a well of radius 1050 and strength 185 (65
when the row's room phase is `shutter_slow`), and at its centre the **throat**, radius 95, which swallows any hostile
hull or loose rock that dwells in it (`lagrange:swallowed`). Around the core the **band**, 350 to 750 WU: a body that
passes through it sideways for 40 degrees or more leaves 1.6× faster (`lagrange:slingshot`, `LAGRANGE_SLINGSHOT_MULTIPLIER`).
East, the **burning shelf** (a planet at x 1170) pulls too, and its re-entry annulus burns what crosses it. Between them
the calm ridge and the wreck **spine** at x -320 (cover). The Forge sits in the vault at (-1720, 0), past the core.
Rock coves north, south and at the start. Totems: Gravity Core at (150, 60), Arc Coil, radiation, shield bell. Gates:
`front` (north), `ne`, `rear` (south), `diagonal_a` (west, past the core). Lead instrument: a bowed tone.

**Casts.** A row with no `cast` reuses the Foundry round's cast unchanged (it runs in Lagrange today). Rows 1 to 4, 27
and 28 carry their own cast, written below as data the cast seam builds (`groups` recipe for rounds 1 to 10; packages
plus stream after). Room casts use only the four Lagrange gates.

## Rounds

### 1 · Let Go
- **Cast (10):** Wasp 10. `groups`: Wasp 3 at `front`, tick 0, `river`; Wasp 7 at `front`, tick 0, `afterOpeningBeat: true`, `river`. Stream Wasp 10. `answerVerb: 'rope'`, question "Rope a rock. Swing it past the core. Let go."
- **Idea:** let go of a roped rock and the core throws it for you.
- **Law:** the sling band: a rock let go sideways through 350-750 WU leaves 1.6x faster.
- **First two seconds:** three Wasps drift in from the north gate along the band; a rock cove beside you; the core's white-blue throat bends the stars to the west.
- **Flourish:** `f => f.killOrder[0]?.sling === true` · "Let the core throw first."
- **Kiln:** Open "Rope a rock. Let go near the core." · Turn (`half`) "Gravity works for free. Unlike me." · Clear "Ten. The core's still hungry."
- **Music:** open pulse · turn bass.

### 2 · Long Way Round
- **Cast (16):** Wasp 14, Lancer 2. `groups`: Wasp 4 `front` tick 0 `river`; Wasp 4 `rear` tick 12 `river`; Lancer 2 `ne` tick 24 `line`. Stream Wasp 10. `answerVerb: 'rope'`, question "Two Lancers snipe from range. Swing a rock round the core."
- **Idea:** a rock swung round the core reaches a sniper a straight throw cannot.
- **Law:** the sling band carries a swung rock round the core.
- **First two seconds:** Wasps from north and south at once; two needles settle at the north-east gate; the band glows faintly between you.
- **Flourish:** `f => f.killOrder.some(k => k.loot === 'lancer_sniper' && k.sling)` · "Slung one into a sniper."
- **Kiln:** Open "Snipers at range. Swing round the core." · Turn (`half`) "Round and round. Nobody gets dizzy." · Clear "Long way round. Still on time."
- **Music:** open pulse · turn bass.

### 3 · Darts in Orbit
- **Cast (20):** Dart 14, Wasp 6. `groups`: Dart 1 `debut: true`, tick 0, `solo`; Wasp 3 `gate: 'same'`, tick 90, distance 320, `line`; Wasp 3 `rear` tick 170 `river`; Dart 3 `diagonal_a` tick 252 `arc` (they arrive past the core and swing round it). Stream Dart 7 : Wasp 3. `answerVerb: 'rope'`, question "Their Darts orbit the core. Nudge one into the pack."
- **Idea:** a bomb on an orbit is a bomb you can redirect.
- **Law:** the core's pull bends a Dart's path into an orbit.
- **First two seconds:** one Dart circles the core alone on the band, fuse pulsing slow, trailing a thin dust wake.
- **Flourish:** `f => f.ordnanceKills >= 3` · "Bent their bomb back at them."
- **Kiln:** Open "Their Darts orbit. Nudge one home." · Turn (`half`) "Lit and circling. Like my ex." · Clear "Orbit's clean. For a minute."
- **Music:** open pulse · turn lead.

### 4 · Into the Throat
- **Cast (24):** Bruiser 1 (plated bow, `weaponDamageMult: 0.08`), Wasp 23. `groups`: Bruiser 1 `front` tick 0 `solo`; Wasp 4 `ne` tick 0 `river`; Wasp 5 `rear` tick 12 `river`. Stream Wasp 10. `answerVerb: 'throw'`, question "Plate stops guns. Drag him into the throat."
- **Idea:** what you cannot shoot, the throat can eat.
- **Law:** the throat: anything that dwells within 95 WU of the core is swallowed.
- **First two seconds:** the Bruiser at the north gate, plated bow toward you; the throat's ring glowing 1,100 WU west; Wasps on the band.
- **Flourish:** `f => f.killOrder.some(k => k.loot === 'bruiser_brawler' && k.swallowed)` · "Fed him to the throat."
- **Kiln:** Open "Plate stops guns. The throat stops everything." · Turn (`half`) "Heavy, isn't he. The core disagrees." · Clear "Gone where the light goes. Next."
- **Music:** open pulse · turn bass.

### 5 · Tidal Engine (room champion)
- **Cast (18):** Tidal Engine 1; chaff as the Foundry's round 5 (Dart 10, Wasp 7).
- **Idea:** the core is the weapon: pull the Engine in while its vanes are open.
- **Law:** the core's pull and the throat.
- **First two seconds:** the lights dim; two vanes turn between you and the core; the room's pull rises in the bowed tone.
- **Flourish:** `f => f.killOrder.some(k => k.boss && k.cls === 'room')` · "Turned the tide on it."
- **Kiln:** Open "It pulls. You pull harder." · Turn (`bossHalf`) "Tide's turning. Mind your footing." · Clear "High tide, low engine. Next."
- **Music:** open pulse, bass · turn lead.

### 6 · Bent Charges
- **Cast (26):** the Foundry's round 6 cast: stream Bruiser 5 : Wasp 3 : Choir 2 (about 13 / 8 / 5).
- **Idea:** a straight charge bends in the pull; step aside and it bends into its wingmate.
- **Law:** the core's pull bends every straight charge.
- **First two seconds:** three Wasps at the north gate; the first Bruiser charge line drawn as a curve toward the core.
- **Flourish:** `f => f.killOrder.some(k => k.loot === 'bruiser_brawler' && k.by === 'bruiser_brawler')` · "Bent one Bruiser into another."
- **Kiln:** Open "They charge straight. The core doesn't." · Turn (`half`) "Half bent. Half to go." · Clear "Nothing flies straight in this room."
- **Music:** open pulse · turn bass.

### 7 · Behind the Spine
- **Cast (28):** the Foundry's round 7 cast: stream Lancer 6 : Wasp 4 (about 17 / 11).
- **Idea:** the wreck spine is cover; a slung rock reaches what a shot cannot.
- **Law:** the wreck spine at x -320 is cover; the sling band reaches past it.
- **First two seconds:** the named Lancer's aim beam crosses the room toward you; the spine's keels stand between.
- **Flourish:** `f => f.killOrder.some(k => k.loot === 'lancer_sniper' && k.elite && k.sling)` · "Bent a rock into the sniper."
- **Kiln:** Open "Snipers out there. Keep the spine between." · Turn (`half`) "That beam's got patience. You don't." · Clear "Spine's still standing. Snipers aren't."
- **Music:** open pulse · turn bass.

### 8 · Minefield in Orbit
- **Cast (30):** the Foundry's round 8 cast: stream Jackal 6 : Dart 3 : Wasp 3 (about 15 / 7 / 8). Seekers per SIM-SEEKERS-ANSWERED.
- **Idea:** mines dropped in the pull drift inward and orbit; the minefield moves.
- **Law:** the core's pull draws dropped mines inward.
- **First two seconds:** one Jackal alone drops blinking mines that begin a slow spiral toward the core.
- **Flourish:** `f => f.ordnanceKills >= 4` · "Spun the pack through the mines."
- **Kiln:** Open "Their mines drift in. Herd them through." · Turn (`half`) "The floor's moving. So are the mines." · Clear "Clean orbit. Bill the Jackals."
- **Music:** open pulse · turn bass.

### 9 · Undertow
- **Cast (32):** the Foundry's round 9 cast: stream Tether Raider 6 : Bruiser 2 : Wasp 3 (about 17 / 6 / 9).
- **Idea:** Tether Raiders tow you toward the core; tow them into the throat first.
- **Law:** the throat.
- **First two seconds:** one Tether Raider at the north gate, its rope-shot tell on you, and you between it and the core.
- **Flourish:** `f => f.killOrder.some(k => k.loot === 'tether_control_raider' && k.swallowed)` · "Let the throat take the tow."
- **Kiln:** Open "They tow you in. Tow them first." · Turn (`half`) "He's dragging you to the drain, darling." · Clear "Undertow's done. Shake out your boots."
- **Music:** open pulse · turn bass.

### 10 · Corsair Wing (boss)
- **Cast (22):** the Foundry's round 10 cast: Corsair aces 5; chaff Wasp 10, Choir 7.
- **Idea:** break the wing by bending one ace into the throat.
- **Law:** the throat.
- **First two seconds:** five blades in a V across the band; the lights drop; their pass bends visibly round the core.
- **Flourish:** `f => f.killOrder.some(k => k.loot === 'corsair_raider' && k.swallowed)` · "Sent an ace down the drain."
- **Kiln:** Open "Break the wing. Then mind the core." (today's room line) · Turn (`bossHalf`) "Their formation bends. Help it bend." · Clear "Five aces, one drain."
- **Music:** open pulse, bass · turn lead.

### 11 · Around the Umbrella
- **Cast (30):** the Foundry's round 11 cast: stream Lancer 5 : Wasp 4 : Warden 3 (about 13 / 10 / 7).
- **Idea:** shots go straight into the dome; a slung rock comes round its side.
- **Law:** the sling band curves a rock round the dome.
- **First two seconds:** an amber dome over a Lancer line at the north gate; six Wasps strung out from the west gate past the core.
- **Flourish:** `f => f.killOrder.some(k => k.loot === 'warden_escort' && k.sling)` · "Curved one under the umbrella."
- **Kiln:** Open "Shots go straight. Rocks go round." · Turn (`half`) "Nice umbrella. Rain comes sideways here." · Clear "Battery's naked. Lovely view."
- **Music:** open pulse · turn bass.

### 12 · Return Delivery (built by fh2-orbit-sling)
- **Cast (32):** the Foundry's round 12 cast: stream Wasp 5 : Choir 4 : Corsair 3 : Reaver 3 (about 11 / 8 / 6 / 7).
- **Idea:** cargo rides the core tangent; cut it loose early and it comes back round behind the escorts.
- **Law:** freight on the core tangent.
- **First two seconds:** a freight string sweeps in on the core tangent with three Reavers riding; the band lit beneath it.
- **Flourish:** `f => f.killOrder.filter(k => k.by === 'freight').length >= 2` · "Caught them on the return pass."
- **Kiln:** Open "Cut it loose before the core pulls." · Turn (`twist`) "Parcel's in orbit. Sign at the bottom." · Clear "Delivered twice. Charged once."
- **Music:** open pulse · turn bass.

### 13 · Eclipse (built by fh2-orbit-eclipse)
- **Cast (33):** the Foundry's round 13 cast: stream Ghost 7 : Wasp 3 (about 23 / 10).
- **Idea:** the dark pass is written in dust: displaced debris crosses the Ghosts' bearing first.
- **Law:** the core's dust stream crosses the dark.
- **First two seconds:** the shelf's glow is eclipsed and the room falls to a quarter light; a dust stream from the core crosses one bearing.
- **Flourish:** `f => f.killOrder.findIndex(k => k.loot === 'quiet_ghost') === f.killOrder.findIndex(k => k.loot === 'quiet_ghost' && k.elite)` · "Found the ghost in the dust."
- **Kiln:** Open "Follow the rim lights. Fear the dark." · Turn (`half`) "Something's moving in the dust." · Clear "Sun's back. Bodies aren't."
- **Music:** open pulse · mute harmony.

### 14 · Rival Gravity
- **Cast (34):** the Foundry's round 14 cast: stream Anchor 6 : Wasp 3 : Corsair 2 (about 18 / 10 / 6).
- **Idea:** an Anchor's ring is a second gravity; kill it and everything it held slings free.
- **Law:** the Anchor's ring is a second pull against the core's.
- **First two seconds:** a violet ring opens 600 WU east of the core; rocks on the band bend off course toward it.
- **Flourish:** `f => f.killOrder.filter(k => k.sling).length >= 3` · "Used their gravity against them."
- **Kiln:** Open "Two gravities. Pick which one you trust." · Turn (`half`) "That ring's pulling against the house." · Clear "One gravity again. Mine."
- **Music:** open pulse · turn bass.

### 15 · Mirrorjaw Foreman (boss)
- **Cast (24):** the Foundry's round 15 cast: Foreman 1; chaff Wasp 12, Choir 6, Dart 5.
- **Idea:** guns bounce off the mirror; a slung rock curves past it.
- **Law:** the sling band.
- **First two seconds:** the lights drop; a chrome jaw on the band reflects the core's glow; Darts circle the north gate.
- **Flourish:** `f => f.killOrder.some(k => k.boss && k.sling)` · "Curved one past the mirror."
- **Kiln:** Open "Guns come back. Rocks come round." · Turn (`bossHalf`) "Its mirror's flat. The room isn't." · Clear "Foreman's off the shelf. Next."
- **Music:** open pulse, bass · turn lead.

Rounds 16 to 30 each add one new relation inside this room.

### 16 · Counter-Orbit Traffic (built by fh2-orbit-freight)
- **Cast (34):** the Foundry's round 16 cast: stream Wasp 4 : Choir 3 : Reaver 3 : Corsair 3 : Dart 2 (about 14 / 6 / 6 / 5 / 3).
- **New relation:** freight × gravity: two straight lanes past the core, opposite ways, one 380 WU south running east and one 300 WU north running west. The core bends everything between them except the trains.
- **Law:** two freight lanes, 380 WU south and 300 WU north of the core, each 650 WU long to either side. (Orbits at 450 and 700 would go through the room's own jaws.)
- **First two seconds:** two strings pass the core in opposite directions; Wasps tucked behind the near one.
- **Flourish:** `f => (f.module.strings || 0) > 0 && f.freightStruck === 0` · "Threaded both lanes clean."
- **Kiln:** Open "Traffic rounds the core. Let it work." · Turn (`twist`: first lap complete) "Lap two. Mind the inside lane." · Clear "Traffic's still going. You're not under it."
- **Music:** open pulse · turn bass.

### 17 · Sling the Heavies
- **Cast (35):** the Foundry's round 17 cast: stream PD Screen 5 : Bruiser 4 : Anchor 3 : Wasp 2 (about 13 / 10 / 7 / 5).
- **New relation:** point defence × sling speed: a slung heavy arrives too fast to stop.
- **Law:** sling speed: a slung heavy outruns point defence.
- **First two seconds:** PD tracers flick pebbles off the band; two Bruisers drift inward on the pull toward you.
- **Flourish:** `f => f.killOrder.some(k => k.loot === 'pd_screen_escort' && k.sling && (k.by === 'bruiser_brawler' || k.by === 'field_anchor_controller'))` · "Slung a Bruiser through the screen."
- **Kiln:** Open "Pebbles get shot. Sling something heavy." · Turn (`half`) "Their screen's busy. Give it homework." · Clear "Heavy mail delivered. Signed for."
- **Music:** open pulse · turn bass.

### 18 · Pickpockets on the Band
- **Cast (36):** the Foundry's round 18 cast: stream Reaver 7 : Wasp 4 (about 23 / 13). `twistId: 'highway_robbery'`.
- **New relation:** thieves × orbit: the band carries a fleeing Reaver faster, so cut across inside it.
- **Law:** the band's speed carries a fleeing Reaver.
- **First two seconds:** four Reavers at the north-east gate, call flares lit; your Scrap glowing on the glass.
- **Flourish:** `f => (f.module.thefts || 0) >= 1 && (f.module.scrapEscaped || 0) === 0` · "Caught them on the inside track."
- **Kiln:** Open "They steal Scrap. The core's faster." · Turn (`twist`: first theft) "Your Scrap's in orbit. Fetch." · Clear "Recovered. Interest waived. Once."
- **Music:** open pulse · turn lead.

### 19 · The Band Patrol
- **Cast (37):** the Foundry's round 19 cast: stream Lawman 5 : Cutter 5 : Wasp 2 (about 15 / 15 / 7).
- **New relation:** the law × the band: Lawmen and Cutters never come inside 760 WU of the core; they patrol its edge.
- **Law:** the band edge at 760 WU from the core.
- **First two seconds:** a Lawman brakes hard at the band's edge, lamps flashing, and will not cross.
- **Flourish:** `f => f.killOrder.filter(k => k.loot === 'patrol_lawman' && k.swallowed).length >= 2` · "Dragged the law into the throat."
- **Kiln:** Open "The law won't cross the band. Cross it." · Turn (`half`) "Officer won't come in. Invite him." · Clear "Law's gone down the drain."
- **Music:** open pulse · turn bass.

### 20 · The Yardmaster (boss)
- **Cast (26):** the Foundry's round 20 cast: Yardmaster 1; chaff Wasp 11, Corsair 7, Choir 7.
- **New relation:** the boss's yard × the pull: he cannot hold ground here.
- **Law:** the core's pull drags the boss off its yard.
- **First two seconds:** the lights drop; the Yardmaster's crane hook swings wide as the core drags at it.
- **Flourish:** `f => f.killOrder.some(k => k.boss && k.sling)` · "Slung the Yardmaster off his yard."
- **Kiln:** Open "Watch the rim. They'll turn mid-fight." · Turn (`bossHalf`) "He's lost his yard. Lose him." · Clear "Yardmaster's in orbit. Permanently."
- **Music:** open pulse, bass · turn lead.

### 21 · Dead Calm
- **Cast (36):** the Foundry's round 21 cast: opening Wasp 6 (front, tick 0), Wasp 6 (rear, tick 12), Reaver 6 (nw, tick 24), Corsair 1 (ne, tick 36, `role: 'pressure'`) = 19 (the round's opening pressure); stream Corsair 5 : Bruiser 6 : Choir 6 for the last 17 (about 5 / 6 / 6). One Reaver package of the six is `count: 1, role: 'elite'`; the other five follow as one package. No twist here (Overtime is the Foundry's). **Room:** `roomSpec('shutter_slow')` (core strength 65; the shelf still pulls).
- **New relation:** the room's gravity sleeps, and the only gravity is the one you tow.
- **Law:** the core asleep (core strength 65); the totems still pull.
- **First two seconds:** the core's glow dims to a slow pulse; the Gravity Core totem sits 70 WU off your nose, humming.
- **Flourish:** `f => f.roomKills >= 12` · "Brought your own gravity along."
- **Kiln:** Open "The core's asleep. Bring your own gravity." · Turn (`half`) "Quiet core. Loud you." · Clear "Core wakes next round. Grumpy."
- **Music:** open pulse · turn lead · mute bass.

### 22 · Down the Drain
- **Cast (37):** the Foundry's round 22 cast: stream Wasp 4 : Choir 4 : Tether Raider 4 : Reaver 3 (about 10 / 10 / 10 / 7). `twistId: 'chain_gang'`.
- **New relation:** tethered pairs × the throat: one goes in, its partner follows.
- **Law:** the throat.
- **First two seconds:** tethered pairs drift in from the west gate, already bending toward the core.
- **Flourish:** `f => f.killOrder.filter(k => k.swallowed).length >= 2` · "Sent a pair down the drain."
- **Kiln:** Open "Tied in pairs. The drain takes both." · Turn (`half`) "One goes in. His friend follows. Sweet." · Clear "Chain's down the drain."
- **Music:** open pulse · turn bass.

### 23 · Choir on the Rim
- **Cast (38):** the Foundry's round 23 cast: stream Choir 8 : Wasp 2 (about 31 / 7); the ring of 18 Zealots opens on every door. `twistId: 'choir'`.
- **New relation:** the song × orbit: the singer rides the band, so the teal thread moves.
- **Law:** the sling band carries the singer.
- **First two seconds:** Zealots step out of every gate; a teal guard link circles the core with one of them.
- **Flourish:** `f => f.killOrder.find(k => k.loot === 'choir_zealot')?.singer === true` · "Caught the singer mid-orbit."
- **Kiln:** Open "The singer's orbiting. Find the teal thread." · Turn (`twist`: the singer dies) "Song's over. The core applauds." · Clear "No encore in the Rift either."
- **Music:** open pulse, harmony · cut harmony.

### 24 · Clearance at the Vault
- **Cast (39):** the Foundry's round 24 cast: stream Wasp 4 : Choir 3 : Reaver 3 : Corsair 3 : Dart 2 (about 11 / 8 / 8 / 8 / 4). `twistId: 'everything_must_go'`.
- **New relation:** the shop × the drain: the Forge sits past the core.
- **Law:** the vault Forge past the core.
- **First two seconds:** every pad lamp flips to a red half-price stencil; the vault's Forge pad glows beyond the core.
- **Flourish:** `f => f.padsBought >= 3` · "Shopped past the drain."
- **Kiln:** Open "Half price. The vault's past the drain." · Turn (`half`) "Bargains near the core. Mind your wallet." · Clear "Closed. Vault's locked. Prices back."
- **Music:** open pulse, bass · turn lead.

### 25 · The Anvil (boss)
- **Cast (28):** the Foundry's round 25 cast: Anvil 1; chaff Wasp 11, Dart 9, Choir 7.
- **New relation:** the unmovable × a room that moves everything.
- **Law:** the core's pull moves even the Anvil.
- **First two seconds:** the Anvil sits on the ridge; rocks stream past it toward the core.
- **Flourish:** `f => f.killOrder.some(k => k.boss && k.cls === 'room')` · "Broke the Anvil on the bend."
- **Kiln:** Open "It won't move. The core disagrees." · Turn (`bossHalf`) "Even anvils drift here. Slowly." · Clear "Anvil's gone down the drain."
- **Music:** open pulse, bass · turn lead.

### 26 · Dead Letters
- **Cast (38):** the Foundry's round 26 cast: the picket: 8 Lancers staged at tick 0 in a line on the front gate, `distance: 600`, one package each, the first `role: 'elite'`; each carries the seeker pair SIM-SEEKERS-ANSWERED gives the Lancer. Opening also Wasp 7 (rear, tick 12) and Dart 4 (diagonal_b, tick 24) = 19 (the round's opening pressure). Stream Wasp 7 : Bruiser 2 (about 15 / 4). `twistId: 'return_to_sender'` (guns fire paint).
- **New relation:** their ordnance × orbit: spent seekers drift into the band and circle as live bombs.
- **Law:** the band keeps dead missiles in orbit.
- **First two seconds:** the Lancer picket along the north gate; your first trigger pull splashes pink smileys; the first spent seeker curls into orbit.
- **Flourish:** `f => f.ordnanceKills >= 8` · "Posted eight dead letters."
- **Kiln:** Open "Guns fire paint. Dead missiles orbit. Mail them." · Turn (`twist`: first return) "Return to sender. Via the core." · Clear "Post office closed. Orbit's tidy."
- **Music:** open pulse · turn lead.

### 27 · Slingshot Aces
- **New relation:** the enemy uses the room: Corsairs dive through the band and leave 1.6× faster.
- **Cast (39):** packages: Corsair 1 `front` tick 0 distance 430 `role: 'elite'`; Corsair 5 `ne` tick 0 distance 430; Bruiser 4 `diagonal_a` tick 12; Wasp 9 `rear` tick 24 = 19 (the round's opening pressure). Stream Corsair 4 : Bruiser 2 : Wasp 4 (about 8 / 4 / 8).
- **Law:** the sling band, used by the enemy.
- **First two seconds:** six red blades swing wide round the band toward you, picking up speed; Bruisers arrive past the core.
- **Flourish:** `f => f.killOrder.filter(k => k.by === 'corsair_raider' && k.loot !== 'corsair_raider').length >= 2` · "Let the aces hit their own."
- **Kiln:** Open "Their aces use the core too. Sidestep." · Turn (`half`) "Fast lad. Faster on the way out." · Clear "Aces high. Aces gone."
- **Music:** open pulse · turn lead.

### 28 · Through the Fire
- **New relation:** two pulls × one fire: sling a pack across the shelf's re-entry burn.
- **Cast (40):** packages: Reaver 1 `ne` tick 0 `role: 'elite'`; Reaver 6 `ne` tick 0; Corsair 6 `rear` tick 12; Wasp 6 `front` tick 24 = 19 (the round's opening pressure). Stream Wasp 4 : Reaver 3 : Corsair 3 (about 8 / 7 / 6).
- **Law:** the burning shelf's re-entry fire.
- **First two seconds:** the shelf's burn ring roars orange to the east; Reavers pour from the north-east gate between you and it.
- **Flourish:** `f => f.killOrder.filter(k => k.burn).length >= 5` · "Ran five through the burn."
- **Kiln:** Open "Two pulls, one fire. Pick the fire." · Turn (`half`) "Smells like re-entry. Lovely." · Clear "Shelf's fed. So's the core."
- **Music:** open pulse · turn bass.

### 29 · Holding Pattern
- **Cast (40):** the Foundry's round 29 cast: stream Wasp 5 : Choir 3 : Reaver 3 : Corsair 2 (about 15 / 9 / 9 / 7). `twistId: 'quiet'`.
- **New relation:** time × the pull: forty seconds where nothing comes and everything drifts.
- **Law:** the core's pull while nothing comes.
- **First two seconds:** silence; the `QUIET 40` chip; loose rocks start their slow fall toward the core.
- **Flourish:** `f => f.killOrder.filter(k => k.t >= f.turnAtS && k.t <= f.turnAtS + 10).length >= 10` · "Caught ten on the way in."
- **Kiln:** Open "Forty seconds in the pull. Then everything." · Turn (`twist`: gates open) "Now." · Clear "Pattern broken. So are they."
- **Music:** open none · turn pulse, bass, lead.

### 30 · The Forge Regent (boss)
- **Cast (30):** the Foundry's round 30 cast: Regent 1; chaff Wasp 12, Dart 9, Choir 8.
- **New relation:** the final room uses all of its pull.
- **Law:** the throat and the sling band.
- **First two seconds:** the lights drop; the Regent's crown glows between the core and the vault.
- **Flourish:** `f => f.killOrder.some(k => k.boss && k.sling)` · "Crowned the Regent round the bend."
- **Kiln:** Open "Feed the core. Dodge. Kill Regent." (today's room line) · Turn (`bossHalf`) "Crown's slipping. Gravity helps." · Clear "Thirty in the Rift. Frame it."
- **Music:** open pulse, bass · turn lead.

---

## Changes to existing rows (the lead applies these)

- **CONTENT-ROOM-CASTS:** Lagrange rounds 1 to 5 casts are the `groups` written above (round 1 teaches letting go, round 3 sends Darts on orbits, round 5 is fought around the core, all as its own calls). Round 2 is a rope round, as the Foundry's is. It writes no round words; CONTENT-ROUNDS-LAGRANGE-1-15 does.
- **fh2-orbit-sling (round 12), fh2-orbit-eclipse (round 13), fh2-orbit-freight (round 16):** mechanics unchanged. Each also adds `'lagrange_crucible'` to its module's twist arenas in `src/data/swarmTwists.js` (`delivery` and `rush_hour`; `lights_out` has no arenas gate and already runs everywhere), since a room row's twist now runs through `swarmTwistFor(wave, arenaId)`. Words, flourish and music come from this sheet.
- **fh2-orbit-tow (round 5), fh2-orbit-crown (round 30):** the round 5 and 30 flourishes written above are the ones their bosses answer.
- **fh2-orbit-shelf:** no change.
- **fh2-backhalf-nineteen:** cut its space clause. Lagrange round 19 is PLAY-ROUND-BAND-PATROL.
- **fh2-backhalf-twenty-seven:** Lagrange round 27 is no longer Tailgate. It is Slingshot Aces, its own cast, with no twist. The old room line "It rides the core. Hit from the rim." is replaced.
- **Priorities:** version 1 is thirty rounds in three rooms, so the orbit rows belong in the 30s, not at 52.
- **Until fh2-orbit-sling and fh2-orbit-freight land:** Lagrange rounds 12 and 16 play without their module there, so their turn line never fires, and the round 16 flourish cannot stamp because no traffic runs (its test needs `strings > 0`). That is the intended fallback, not a bug.
