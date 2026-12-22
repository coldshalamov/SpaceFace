# Round sheets · the Cryo Graveyard

> **22 December 2026.** **These rounds wait.** First somebody flies [the room with holes in the ice](../../../design/overhaul/world/blocks/cryo.md) (DIRECT-THE-OTHER-TWO-ROOMS). Then they are rewritten round what was fun, starting from [the new thirty](../../../design/overhaul/world/atlas/swarm.md#round-by-round). Round 16 has no trains. The Warden is called the Boiler, in rounds 5 and 30.

> **21 December 2026.** The numbers, words and order in [the hit game](dir.hit-game.md) win over this sheet. The heaviest ship of a round arrives last, when ten are left.

**What the player gets.** In the Cryo Graveyard every round is a temperature problem. Cold channels freeze helms and
keep momentum, so whatever slides in keeps sliding. Warm wrecks are shelter. Frozen plus burning shatters. The same
enemies you met in the Foundry ask you to bring the cold to them, then bring the heat.

**Files it touches.** `src/data/swarmRoomCourses.js` (`SWARM_ROOM_COURSES.cryo_drift`), read through `src/data/swarmCourse.js` and
`src/data/swarmCourseCast.js`. Conventions (fields, turn, facts, flourish, music, words): Part A of
`dir.rounds-foundry.md`. CONTENT-ROOM-CASTS builds rounds 1 to 5. Rounds 12 and 13 keep their mechanics (the
delivery module's cold cargo and the lights-out module's cold wake, both landed). Round 16's mechanics are fh2-cold-rush.
Every row's words, flourish and music come from CONTENT-ROUNDS-CRYO-1-15 and CONTENT-ROUNDS-CRYO-16-30. Round 19's
law is PLAY-ROUND-FROST-LAW, and round 21's and 28's casts are CONTENT-ROUNDS-ROOM-CASTS-LATE.

**Check in play.** Cryo rounds 1, 3, 21 and 28. You can read the first two seconds without help, and the clever way
through is the room's way: drag them into the cold, then into heat.

Designed by DIRECT-ROUND-SHEETS, 20 December 2026.

## The room

**Law: freeze.** The trick is renamed `shatter_shot`, word "Shatter shot", by CONTENT-ROOM-CASTS.

**Cold.** Three straight cold channels run north to south at x -680, 0 and 680. In the cold, a hull's helm scales to
0.35 (`CRYO_LOCK_CONTROL_SCALE`) and its momentum carries. Cryo Lock lasts 90 ticks after a body leaves the cold.

**Warm wrecks.** Three warm wrecks stand between the channels and shelter whatever is inside them:
- the cathedral, at (0, -940), radius 340, holds the Forge;
- the liner bow, at (-1120, 760), radius 420, beside the start;
- the reactor, at (1020, 640), radius 330, with a hot plume that burns.

**Loose props.** Two loose props can be roped: the coolant tank (cold around it) and the heat manifold (hot around
it). Bring them together and the overlap is a shock zone.

**Thermal shock and shatter.** A body that is frozen and burning at once takes thermal shock: an 80 impulse
(`THERMAL_SHOCK_IMPULSE`) and a `swarm:cryoWeather` `thermal_shock` cue. A frozen hull struck past its hull minus 20
shatters into six shards (`shatterFrozen`, `src/combat/emergentPrimitives.js:228`), and the kill carries
`shattered: true`.

**Gates and lead.** Gates are `front`, `rear`, `diagonal_a` (west) and `diagonal_b` (east). The lead instrument is
glass.

**Casts.** A row with no `cast` reuses the Foundry round's cast unchanged. Rounds 1 to 4, 21 and 28 carry their own
casts, using only the four Cryo gates.

## Rounds

### 1 · Into the Cold
- **Cast (10):** Wasp 10.
  - `groups`: Wasp 3 at `front`, tick 0, `river`; then Wasp 7 at `front`, tick 0, `afterOpeningBeat: true`, `river`.
  - Stream: Wasp 10.
  - `answerVerb: 'rope'`. Question: "Rope one. Drag it into the cold. Watch."
- **Idea:** drag a ship into the cold and it cannot steer out.
- **Law:** cold channels: helm at 0.35, momentum kept.
- **First two seconds:** three Wasps drift down the centre channel, frost forming on their hulls. The liner bow glows warm beside you. Ice chunks sit on the start ledge.
- **Flourish:** `f => f.killOrder[0]?.cls === 'room'` · "Slid the first one home."
- **Kiln:**
  - Open: "Drag them into the cold. Ice finishes."
  - Turn (`half`): "Ice is honest. It never stops."
  - Clear: "Ten on ice. Keep them chilled."
- **Music:** open pulse · turn bass.

### 2 · Frozen Snipers
- **Cast (16):** Wasp 14, Lancer 2.
  - `groups`: Wasp 4 at `front`, tick 0, `river`; Wasp 4 at `rear`, tick 12, `river`; Lancer 2 at `diagonal_b`, tick 24, `line`.
  - Stream: Wasp 10.
  - `answerVerb: 'rope'`. Question: "Lancers turn slow on ice. Swing in from the side."
- **Idea:** a ship in the cold turns slowly, so come at it from the side.
- **Law:** cold channels slow a ship's turn.
- **First two seconds:** two needles settle in the east channel, aim beams swinging slowly. Wasps pour in at north and south.
- **Flourish:** `f => f.killOrder.slice(0, 6).filter(k => k.loot === 'lancer_sniper').length === 2` · "Flanked the frozen snipers."
- **Kiln:**
  - Open: "Two Lancers on ice. They turn slow."
  - Turn (`half`): "Slow necks. Quick finish."
  - Clear: "Snipers iced. Moving on."
- **Music:** open pulse · turn bass.

### 3 · Shatter the Pack
- **Cast (20):** Dart 14, Wasp 6.
  - `groups`: Dart 1, `debut: true`, tick 0, `solo`; Wasp 6 at `front`, tick 90, distance 320, `escort` (the pack slides into the centre channel and freezes); Dart 3 at `rear`, tick 170, `river`; Dart 3 at `diagonal_a`, tick 252, `arc`.
  - Stream: Dart 7.
  - `answerVerb: 'throw'`. Question: "They froze in a pack. One rock."
- **Idea:** a frozen pack shatters under one thrown rock.
- **Law:** a frozen hull shatters under a hard enough hit.
- **First two seconds:** one Dart drifts in alone, fuse pulsing. Behind it, six Wasps slide into the centre channel and frost over together.
- **Flourish:** `f => f.killOrder.filter(k => k.shattered).length >= 4` · "Shattered a pack with one rock."
- **Kiln:**
  - Open: "Frozen pack. One good throw."
  - Turn (`half`): "Lit fuse on ice. Charming."
  - Clear: "Ice breaks. So do they."
- **Music:** open pulse · turn lead.

### 4 · Thin Ice
- **Cast (24):** Bruiser 1 (plated bow, `weaponDamageMult: 0.08`), Wasp 23.
  - `groups`: Bruiser 1 at `front`, tick 0, `solo`; Wasp 5 at `diagonal_a`, tick 0, `river`; Wasp 4 at `diagonal_b`, tick 12, `river`.
  - Stream: Wasp 10.
  - `answerVerb: 'throw'`. Question: "Plate stops guns. Freeze him, then burn him."
- **Idea:** cold plate is brittle; frozen and burning, it shatters.
- **Law:** thermal shock: frozen plus burning shatters plate.
- **First two seconds:** the Bruiser at the north gate, plated bow toward you, between two cold channels. The reactor plume burns orange to the south-east.
- **Flourish:** `f => f.killOrder.some(k => k.loot === 'bruiser_brawler' && (k.shock || k.shattered))` · "Cracked the plate with heat."
- **Kiln:**
  - Open: "Freeze the big one. Then burn it."
  - Turn (`half`): "Cold plate's brittle, darling. Find heat."
  - Clear: "Thin ice. Thinner Bruiser."
- **Music:** open pulse · turn bass.

### 5 · Manifold Warden (room champion)
- **Cast (18):** Manifold Warden 1. Chaff as the Foundry's round 5: Dart 10, Wasp 7.
- **Idea:** freeze the Warden, then bring it to heat; it thaws in warmth.
- **Law:** cold and the reactor's heat.
- **First two seconds:** the lights dim. The Warden's manifold steams between the channels, frost on one flank and heat on the other.
- **Flourish:** `f => f.killOrder.some(k => k.boss && (k.shock || k.cls === 'room'))` · "Broke the Warden on ice."
- **Kiln:**
  - Open: "It thaws in heat. Keep it cold."
  - Turn (`bossHalf`): "Manifold's leaking. Help it."
  - Clear: "Warden's off the clock. Cold."
- **Music:** open pulse, bass · turn lead.

### 6 · No Brakes
- **Cast (26):** the Foundry's round 6 cast: stream Bruiser 5 : Wasp 3 : Choir 2 (about 13 / 8 / 5).
- **Idea:** a Bruiser charging across a cold channel cannot stop or turn, so it slides past you into the wreck.
- **Law:** cold channels: a charge cannot stop.
- **First two seconds:** three Wasps at the north gate. The first charge line runs straight across the centre channel.
- **Flourish:** `f => f.killOrder.filter(k => k.loot === 'bruiser_brawler' && k.cls === 'room').length >= 3` · "Let the ice stop them."
- **Kiln:**
  - Open: "They charge. Ice won't let them stop."
  - Turn (`half`): "Half on ice. No brakes."
  - Clear: "Brakes are for the warm side."
- **Music:** open pulse · turn bass.

### 7 · Wreck Cover
- **Cast (28):** the Foundry's round 7 cast: stream Lancer 6 : Wasp 4 (about 17 / 11).
- **Idea:** the warm wrecks are cover, and a frozen rock is a slow, sure shot.
- **Law:** warm wrecks are cover; frozen rock is heavy.
- **First two seconds:** the named Lancer's aim beam crosses the cathedral's lit windows. Ice chunks drift in the channel beside you.
- **Flourish:** `f => f.killOrder.some(k => k.loot === 'lancer_sniper' && k.elite && k.cls === 'room')` · "Fed the sniper an iceberg."
- **Kiln:**
  - Open: "Snipers out there. Keep a wreck between."
  - Turn (`half`): "That beam's patient. Ice is more patient."
  - Clear: "Wrecks still standing. Snipers aren't."
- **Music:** open pulse · turn bass.

### 8 · Sliding Mines
- **Cast (30):** the Foundry's round 8 cast: stream Jackal 6 : Dart 3 : Wasp 3 (about 15 / 7 / 8). Seekers per SIM-SEEKERS-ANSWERED.
- **Idea:** mines dropped in a cold channel keep sliding, so the channel carries them like a belt.
- **Law:** cold channels carry dropped mines.
- **First two seconds:** one Jackal alone drops blinking mines that keep sliding south down the west channel.
- **Flourish:** `f => f.ordnanceKills >= 4` · "Slid their mines under them."
- **Kiln:**
  - Open: "Mines slide in the cold. Mind the channels."
  - Turn (`half`): "That one's sowing ice. Delightful."
  - Clear: "Channel's clear. For now."
- **Music:** open pulse · turn bass.

### 9 · Tow Them Cold
- **Cast (32):** the Foundry's round 9 cast: stream Tether Raider 6 : Bruiser 2 : Wasp 3 (about 17 / 6 / 9).
- **Idea:** a Tether Raider in the cold has a 0.35 helm, so drag it into a channel and it loses the tug of war.
- **Law:** cold channels weaken a tow.
- **First two seconds:** one Tether Raider at the north gate, its red tell on you, with a cold channel between you.
- **Flourish:** `f => f.killOrder.some(k => k.loot === 'tether_control_raider' && (k.shock || k.shattered))` · "Towed one cold, then burned it."
- **Kiln:**
  - Open: "They hook you. Drag them into cold."
  - Turn (`half`): "He's towing. The ice is laughing."
  - Clear: "Tows frozen. Owners too."
- **Music:** open pulse · turn bass.

### 10 · Corsair Wing (boss)
- **Cast (22):** the Foundry's round 10 cast: Corsair aces 5; chaff Wasp 10, Choir 7.
- **Idea:** a frozen ace shatters out of formation.
- **Law:** thermal shock.
- **First two seconds:** five blades in a V skim the centre channel and slow as frost takes them. The lights drop.
- **Flourish:** `f => f.killOrder.some(k => k.loot === 'corsair_raider' && (k.shock || k.shattered))` · "Shocked an ace off his wing."
- **Kiln:**
  - Open: "Break the wing. Then mind the cold front." (today's room line)
  - Turn (`bossHalf`): "Wing's sliding. Push it."
  - Clear: "Five aces on ice."
- **Music:** open pulse, bass · turn lead.

### 11 · Umbrella on Ice
- **Cast (30):** the Foundry's round 11 cast: stream Lancer 5 : Wasp 4 : Warden 3 (about 13 / 10 / 7).
- **Idea:** the Warden's dome crawls in the cold, so slide a frozen rock under its edge.
- **Law:** cold channels slow the dome.
- **First two seconds:** an amber dome over a Lancer line in the centre channel, moving at a crawl. Wasps stream from the west gate.
- **Flourish:** `f => f.killOrder.slice(0, 3).some(k => k.loot === 'warden_escort')` · "Slid under the umbrella first."
- **Kiln:**
  - Open: "The Warden's slow in the cold. Close in."
  - Turn (`half`): "Umbrella's frozen open. How helpful."
  - Clear: "Dome's down. Battery's cold."
- **Music:** open pulse · turn bass.

### 12 · Cold Parcel
- **Cast (32):** the Foundry's round 12 cast: stream Wasp 5 : Choir 4 : Corsair 3 : Reaver 3 (about 11 / 8 / 6 / 7).
- Mechanics are landed: the delivery module's cold cargo.
- **Idea:** a container cut loose in the cold comes out frozen, so hit a burning ship with it.
- **Law:** cold cargo and burning ships.
- **First two seconds:** the freight horn sounds. A string crosses the centre channel, frost climbing its containers, with three Reavers riding.
- **Flourish:** `f => f.killOrder.some(k => k.by === 'freight' && k.shock)` · "Delivered cold cargo to a fire."
- **Kiln:**
  - Open: "Cut it loose before the front takes it." (today's room line)
  - Turn (`twist`: first `freight:departed`): "Cold parcel. Handle with gloves."
  - Clear: "Signed, sealed, shattered."
- **Music:** open pulse · turn bass.

### 13 · Warm Footprints
- **Cast (33):** the Foundry's round 13 cast: stream Ghost 7 : Wasp 3 (about 23 / 10).
- Mechanics are landed: the lights-out module's cold wake.
- **Idea:** in the dark, a Ghost leaving the warm wreck leaves a wake in the frost.
- **Law:** the frost wake a Ghost leaves.
- **First two seconds:** the room falls to a quarter light. The cathedral's windows stay lit, and a wake of frost appears where nothing is.
- **Flourish:** `f => f.killOrder.findIndex(k => k.loot === 'quiet_ghost') === f.killOrder.findIndex(k => k.loot === 'quiet_ghost' && k.elite)` · "Read the ghost's cold wake."
- **Kiln:**
  - Open: "Follow the warm wreck. Fear the dark." (today's room line)
  - Turn (`half`): "Footprints in the frost. Not yours."
  - Clear: "Lights up. Frost's still here."
- **Music:** open pulse · mute harmony.

### 14 · Pinned on Ice
- **Cast (34):** the Foundry's round 14 cast: stream Anchor 6 : Wasp 3 : Corsair 2 (about 18 / 10 / 6).
- **Idea:** a pinned rock keeps its momentum in the cold, so kill the Anchor and the whole pinned load slides.
- **Law:** cold channels keep momentum after a pin.
- **First two seconds:** a violet ring holds three ice chunks in the centre channel, with the Anchor beside them.
- **Flourish:** `f => f.killOrder.some(k => k.loot === 'field_anchor_controller' && k.elite && k.cls === 'room' && k.t <= 30)` · "Slid the anchor off its pin."
- **Kiln:**
  - Open: "They pin your ice. Unpin it hard."
  - Turn (`half`): "Ring's holding. Ice is patient."
  - Clear: "Pins pulled. Everything's sliding."
- **Music:** open pulse · turn bass.

### 15 · Mirrorjaw Foreman (boss)
- **Cast (24):** the Foundry's round 15 cast: Foreman 1; chaff Wasp 12, Choir 6, Dart 5.
- **Idea:** guns bounce off the mirror; a frozen rock does not.
- **Law:** frozen hulls shatter.
- **First two seconds:** the lights drop. A chrome jaw reflects the reactor plume, and frost creeps over its lower lip.
- **Flourish:** `f => f.killOrder.some(k => k.boss && (k.shock || k.cls === 'room'))` · "Cracked the mirror with cold."
- **Kiln:**
  - Open: "Guns bounce. Frozen rocks don't."
  - Turn (`bossHalf`): "Mirror's fogging. Keep at it."
  - Clear: "Foreman's frosted over. Next."
- **Music:** open pulse, bass · turn lead.

Rounds 16 to 30 each add one new relation inside this room.

### 16 · Cold Rush
- **Cast (34):** the Foundry's round 16 cast: stream Wasp 4 : Choir 3 : Reaver 3 : Corsair 3 : Dart 2 (about 14 / 6 / 6 / 5 / 3).
- Mechanics: fh2-cold-rush.
- **New relation:** freight × cold. Rush-hour strings cross the channels and come out as cold cargo.
- **Law:** freight crossing the cold channels.
- **First two seconds:** amber lights blink in both lanes. Frost runs up the first string's flank as it enters the centre channel.
- **Flourish:** `f => (f.module.strings || 0) > 0 && f.freightStruck === 0` · "Threaded the cold traffic clean."
- **Kiln:**
  - Open: "Traffic rides the cold front. Let it." (today's room line)
  - Turn (`twist`: first rush string departs): "Rush hour on ice."
  - Clear: "Traffic's frozen. You're not."
- **Music:** open pulse · turn bass.

### 17 · Big Ice
- **Cast (35):** the Foundry's round 17 cast: stream PD Screen 5 : Bruiser 4 : Anchor 3 : Wasp 2 (about 13 / 10 / 7 / 5).
- **New relation:** point defence × freeze. The screen shoots chips, but a frozen Bruiser is a glacier.
- **Law:** a frozen heavy is big ice.
- **First two seconds:** PD tracers flick ice chips apart over the east channel. Two Bruisers slide into the cold.
- **Flourish:** `f => f.killOrder.some(k => k.loot === 'pd_screen_escort' && (k.by === 'bruiser_brawler' || k.by === 'field_anchor_controller'))` · "Paid the screen in big ice."
- **Kiln:**
  - Open: "Their screen eats chips. Throw a glacier."
  - Turn (`half`): "That screen's never seen weather."
  - Clear: "Screen's down. Iceberg's fine."
- **Music:** open pulse · turn bass.

### 18 · Slippery Thieves
- **Cast (36):** the Foundry's round 18 cast: stream Reaver 7 : Wasp 4 (about 23 / 13). `twistId: 'highway_robbery'`.
- **New relation:** thieves × cold. A Reaver fleeing down a channel cannot turn, so meet it at the channel's end.
- **Law:** cold channels: a thief cannot turn.
- **First two seconds:** four Reavers at the east gate with their call flares lit. Your Scrap glows on the glass.
- **Flourish:** `f => (f.module.thefts || 0) >= 1 && (f.module.scrapEscaped || 0) === 0` · "Caught the thief downstream."
- **Kiln:**
  - Open: "They steal Scrap. Ice won't let them turn."
  - Turn (`twist`: first theft): "Thief on ice. Meet him downstream."
  - Clear: "Stolen goods, returned chilled."
- **Music:** open pulse · turn lead.

### 19 · Warm Wreck Law
- **Cast (37):** the Foundry's round 19 cast: stream Lawman 5 : Cutter 5 : Wasp 2 (about 15 / 15 / 7).
- Mechanics: PLAY-ROUND-FROST-LAW.
- **New relation:** the law × heat. Lawmen and Cutters never enter a cold channel. They hold at its edge, on the warm side, until a body slides past them.
- **Law:** the edge of a cold channel.
- **First two seconds:** a Lawman brakes hard at the edge of the centre channel, lamps flashing, and will not cross.
- **Flourish:** `f => f.killOrder.filter(k => k.loot === 'patrol_lawman' && (k.shock || k.shattered)).length >= 2` · "Booked the law in the cold."
- **Kiln:**
  - Open: "They stop at the warm wreck. Bait them." (today's room line)
  - Turn (`half`): "Officer won't touch ice. Lend him some."
  - Clear: "Case closed. Evidence melted."
- **Music:** open pulse · turn bass.

### 20 · The Yardmaster (boss)
- **Cast (26):** the Foundry's round 20 cast: Yardmaster 1; chaff Wasp 11, Corsair 7, Choir 7.
- **New relation:** the yard × ice. His freight leaves the channels frozen.
- **Law:** cold freight and shatter.
- **First two seconds:** the lights drop. Both lanes flick red, and the strings frost over as they cross.
- **Flourish:** `f => f.killOrder.some(k => k.boss && (k.shock || k.by === 'freight'))` · "Shipped the Yardmaster on ice."
- **Kiln:**
  - Open: "Watch the cold front. They'll turn mid-fight." (today's room line)
  - Turn (`bossHalf`): "Yard's iced. He's slipping."
  - Clear: "Yardmaster's in cold storage."
- **Music:** open pulse, bass · turn lead.

### 21 · Cracked Plate
- **New relation:** plate × thermal shock. Guns cannot touch a plated Bruiser, but it shatters when it is frozen and then burned.
- **Cast (36):**
  - Packages: Bruiser 1 at `front`, tick 0, `role: 'elite'`; Bruiser 3 at `rear`, tick 0; Wasp 12 at `diagonal_a`, tick 12; Anchor 3 at `diagonal_b`, tick 24. That is 19 bodies (the round's opening pressure).
  - Stream: Bruiser 4 : Wasp 4 : Anchor 3 : Reaver 6 (about 4 / 4 / 3 / 6).
  - Totals: Bruiser 8, Wasp 16, Anchor 6, Reaver 6.
  - No twist.
- **Law:** thermal shock on plate.
- **First two seconds:** four plated Bruisers at the north and south gates, bows toward you. The heat manifold glows on its rack beside the reactor.
- **Flourish:** `f => f.killOrder.filter(k => k.loot === 'bruiser_brawler' && (k.shock || k.shattered)).length >= 4` · "Shattered four plates with heat."
- **Kiln:**
  - Open: "Freeze the plate. Then bring the heat."
  - Turn (`half`): "Cold plate's brittle. Remember that."
  - Clear: "Plate's in pieces. Very modern."
- **Music:** open pulse · turn bass.

### 22 · Frozen Chain
- **Cast (37):** the Foundry's round 22 cast: stream Wasp 4 : Choir 4 : Tether Raider 4 : Reaver 3 (about 10 / 10 / 10 / 7). `twistId: 'chain_gang'`.
- **New relation:** tethered pairs × cold. Freeze one end, and its partner drags it.
- **Law:** cold on one end of a tether.
- **First two seconds:** pairs joined by red tethers slide into the west channel. One end frosts over and the other strains.
- **Flourish:** `f => (f.module.pairsTogether || 0) >= 1` · "Shattered a pair together."
- **Kiln:**
  - Open: "Freeze one. The other drags it."
  - Turn (`half`): "Chained and chilled. Romantic."
  - Clear: "Chain's on ice."
- **Music:** open pulse · turn bass.

### 23 · Choir in the Warm
- **Cast (38):** the Foundry's round 23 cast: stream Choir 8 : Wasp 2 (about 31 / 7); the ring of 18 Zealots opens on every door. `twistId: 'choir'`.
- **New relation:** the song × heat. The singer keeps to a warm wreck, so the cold cannot slow it.
- **Law:** the warm wrecks.
- **First two seconds:** Zealots step out of every gate. A teal guard link runs from the cathedral's lit windows.
- **Flourish:** `f => f.killOrder.find(k => k.loot === 'choir_zealot')?.singer === true` · "Found the singer in the warm."
- **Kiln:**
  - Open: "The singer keeps warm. Find the wreck."
  - Turn (`twist`: the singer dies): "Song's frozen. Finally."
  - Clear: "No encore. Too cold."
- **Music:** open pulse, harmony · cut harmony.

### 24 · Thaw Sale
- **Cast (39):** the Foundry's round 24 cast: stream Wasp 4 : Choir 3 : Reaver 3 : Corsair 3 : Dart 2 (about 11 / 8 / 8 / 8 / 4). `twistId: 'everything_must_go'`.
- **New relation:** the shop × cold. The pads sit across the channels, and the Forge is in the cathedral.
- **Law:** pads across the channels; the Forge in the cathedral.
- **First two seconds:** every pad lamp flips to a red half-price stencil. A till bell rings. The crowd slides in on three gates.
- **Flourish:** `f => f.padsBought >= 3` · "Bought low on thin ice."
- **Kiln:**
  - Open: "Half price. The Forge is in the cathedral."
  - Turn (`half`): "Stock's sliding. So are they."
  - Clear: "Sale's frozen. Prices thaw."
- **Music:** open pulse, bass · turn lead.

### 25 · The Anvil (boss)
- **Cast (28):** the Foundry's round 25 cast: Anvil 1; chaff Wasp 11, Dart 9, Choir 7.
- **New relation:** the immovable × ice. On ice, even the Anvil slides.
- **Law:** ice moves the immovable.
- **First two seconds:** the Anvil sits at the head of the centre channel with frost on its base. Wasps come in at three gates.
- **Flourish:** `f => f.killOrder.some(k => k.boss && (k.shock || k.cls === 'room'))` · "Slid the Anvil into the heat."
- **Kiln:**
  - Open: "It won't move. Ice moves everything."
  - Turn (`bossHalf`): "Anvil's sliding. Help it along."
  - Clear: "Anvil's cold. Permanently."
- **Music:** open pulse, bass · turn lead.

### 26 · Frozen Post
- **Cast (38):** the Foundry's round 26 cast: the picket: 8 Lancers staged at tick 0 in a line on the front gate, `distance: 600`, one package each, the first `role: 'elite'`; each carries the seeker pair SIM-SEEKERS-ANSWERED gives the Lancer. Opening also Wasp 7 (rear, tick 12) and Dart 4 (diagonal_b, tick 24) = 19 (the round's opening pressure). Stream Wasp 7 : Bruiser 2 (about 15 / 4). `twistId: 'return_to_sender'` (guns fire paint).
- **New relation:** ordnance × cold. A dead missile in a channel slides straight and true.
- **Law:** cold channels carry dead missiles.
- **First two seconds:** the Lancer picket stands along the north gate. Your first trigger pull splashes pink smileys on the ice.
- **Flourish:** `f => f.ordnanceKills >= 8` · "Slid eight letters home."
- **Kiln:**
  - Open: "Guns fire paint. Slide their mail back."
  - Turn (`twist`: first return): "Return to sender. Postage cold."
  - Clear: "Mail delivered. Frostbitten."
- **Music:** open pulse · turn lead.

### 27 · Ice Rider
- **Cast (39):** the Foundry's round 27 cast: stream Bruiser 5 : Wasp 4 : Corsair 3 (about 16 / 13 / 10); one staged Bruiser rides the freight. `twistId: 'tailgate'`.
- **New relation:** a heavy riding the cold cargo. Knock him off in the channel and he lands frozen.
- **Law:** cold cargo on the freight lane.
- **First two seconds:** a plated Bruiser crouches on a frosted container crossing the centre channel. Wasps fan in from two gates.
- **Flourish:** `f => (f.module.riderKilledSeated || 0) >= 1` · "Knocked him off the ice train."
- **Kiln:**
  - Open: "It rides the front. Hit from the wreck." (today's room line)
  - Turn (`twist`: the string departs): "Passenger's frozen to his seat."
  - Clear: "Ride's over. Seat's cold."
- **Music:** open pulse · turn bass.

### 28 · Hot and Cold
- **New relation:** the room's two loose props × the crowd. Tow the coolant tank onto the heat manifold and the overlap is a shock zone. Drag the pack through it.
- **Cast (40):**
  - Packages: Choir 1 at `front`, tick 0, `role: 'elite'`; Choir 5 at `front`, tick 0; Wasp 6 at `rear`, tick 12; Corsair 4 at `diagonal_b`, tick 24; Dart 3 at `diagonal_a`, tick 36. That is 19 bodies (the round's opening pressure).
  - Stream: Wasp 10 : Choir 4 : Corsair 4 : Dart 3.
  - Totals: Wasp 16, Choir 10, Corsair 8, Dart 6.
  - No twist.
- **Law:** the coolant tank and heat manifold overlap into a shock zone.
- **First two seconds:** the coolant tank and the heat manifold sit 300 WU apart, one frosted, one glowing. Zealots come in at the north gate.
- **Flourish:** `f => (f.shockKills || 0) >= 8` · "Shocked eight at the seam."
- **Kiln:**
  - Open: "Tank meets manifold. Drag them through."
  - Turn (`half`): "Hot and cold. Bad for skin."
  - Clear: "Seam's still smoking. Good."
- **Music:** open pulse · turn lead.

### 29 · Cold Snap
- **Cast (40):** the Foundry's round 29 cast: stream Wasp 5 : Choir 3 : Reaver 3 : Corsair 2 (about 15 / 9 / 9 / 7). `twistId: 'quiet'`.
- **New relation:** time × drift. Forty seconds for the ice to slide into place before every gate opens.
- **Law:** drift in the cold.
- **First two seconds:** silence. The `QUIET 40` chip shows, and ice chunks begin their slow slide down the channels.
- **Flourish:** `f => f.killOrder.filter(k => k.t >= f.turnAtS && k.t <= f.turnAtS + 10).length >= 10` · "Iced ten in ten seconds."
- **Kiln:**
  - Open: "Forty quiet seconds. Then every gate."
  - Turn (`twist`: gates open): "Now."
  - Clear: "Snap's over. So are they."
- **Music:** open none · turn pulse, bass, lead.

### 30 · The Forge Regent (boss)
- **Cast (30):** the Foundry's round 30 cast: Regent 1; chaff Wasp 12, Dart 9, Choir 8.
- **New relation:** the whole room at once. Freeze the crown, then burn it.
- **Law:** freeze, then thermal shock.
- **First two seconds:** the lights drop. The Regent's crown glows between the cathedral and the centre channel.
- **Flourish:** `f => f.killOrder.some(k => k.boss && (k.shock || k.shattered))` · "Cracked the Regent's crown cold."
- **Kiln:**
  - Open: "Feed the cold. Dodge. Kill Regent." (today's room line)
  - Turn (`bossHalf`): "Crown's cracking. Bring heat."
  - Clear: "Thirty in the Graveyard. Frame it."
- **Music:** open pulse, bass · turn lead.

---

## Changes to existing rows (the lead applies these)

- **CONTENT-ROOM-CASTS:** Cryo rounds 1 to 5 are built exactly as written above. They match its own calls: round 1 drags a ship into the cold, round 3 freezes a pack the pilot shatters with one rock, and round 5's boss thaws in heat.
- **fh2-cold-rush:** it also names round 16's room row `twistId: 'rush_hour'` and adds `'cryo_drift'` to `rush_hour`'s arenas in `src/data/swarmTwists.js`. Its words and flourish come from this sheet.
- **fh2-cold-crown:** its round 30 flourish is the one written above.
- **fh2-cold-warden:** its round 5 flourish is the one written above.
- **fh2-backhalf-nineteen:** cut its space clause. PLAY-ROUND-FROST-LAW builds the Cryo law, and PLAY-ROUND-BAND-PATROL builds the Lagrange law.
- **fh2-backhalf-twenty-seven:** no change; CONTENT-ROUNDS-CRYO-16-30 adds `'cryo_drift'` to `tailgate`'s arenas (Cryo's freight lane already carries riders through the delivery module).
- **Priorities:** Version 1 is thirty rounds in three rooms, so the cold-chain rows belong in the 30s, not at 52.
- **Until fh2-cold-rush lands:** Cryo round 16 plays without Rush Hour, so its turn line never fires and its flourish cannot stamp (it needs `strings > 0`). That is the intended fallback.
