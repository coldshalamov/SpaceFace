# Line banks · Kiln, the Pit loudspeaker, the counter, passing radio, verdicts and rumours

**Player gets.** Whatever the pilot just did, someone has a new dry word for it. Throw a Wasp into its mate and Kiln says "Two birds. One Wasp." Do it again that run and the same trick gets "Outsourcing. Very modern."; she never repeats herself inside a run, and the next run starts her somewhere else in the list. Between rounds, the Foundry loudspeaker announces "Lost: one glove. Hand still in it." Haul a dead freighter past a Concord cutter on the Rope and the cutter says "Towing without a permit. Noted. Not stopped." A Meridian trader asks "Nice tow. What's the asking price?" Die against the Foundry wall and the plate reads "The wall is undefeated." The Helios bar talks about "Rocks hang wrong out past the Ceres side. Like washing.", and a Chart button points at the Wreck Cathedral.

**Files.** This sheet touches no source. Its twelve builder jobs (group `line-banks`, section 8) name their own files. Rows already on the board change as listed in section 9.

**Check in play.** Foundry run, rounds 1 to 6. Rope a Wasp into another Wasp twice, and Kiln says two different carom lines. Take the hand at the round 2 breath, and the loudspeaker speaks once, in the PA chime, while the cards are up. Die against a wall, and the plate's line comes from the wall list. In Adventure, dock at Helios, and the bar's talk list opens with one short rumour that has a Chart button. Undock, rope a rock, and fly past traffic: the next hail comments on the rock, in that faction's voice.

Designed by DIRECT-LINE-BANKS, 21 December 2026. Owner rulings, build_map.md ("The voice", "The glossary") and `.devshots/fleet/lead-1220/director-calls.md` take precedence. Kiln's Adventure notices (the 72 lines in `plans/first-hour/briefs/dir.cast-sheets.md`, section 4) and the stations' loudspeaker and counter (`docs/worldbuilding/sheets/stations/station-faces.md`, section 3) are written already. This sheet does not rewrite them. It fills the gaps those two leave.

Code names and line numbers below are as of that date. Since then the Run Over verdicts are `RUN_OVER_VERDICTS` in `src/data/runOverVerdicts.js` (cause mapping `runOverDeathCause`, `src/data/barks.js`), the bar rumour is `barRumourHtml` in `src/ui/station/screens/bar.js` with rows in `src/data/barRumours.js`, Kiln's table is `KILN_LINES` in `src/data/kilnLines.js`, and `KILN_BOSS_LINES` is gone.

---

## 0. What exists, and what this sheet adds

| Bank | Today | This sheet | Where it is spoken |
|---|---|---|---|
| Kiln, in a fight | About 25 lines in seven owners (`KILN_START_LINES`, `KILN_START_POOL`, `KILN_BOSS_LINES`, `KILN_CLEAR_LINES` in `src/data/swarmJuice.js:397-441`, `KILN_CRANE_LINE` in `src/data/barks.js:50`, and others). CONTENT-KILN-LINE-BANK (open) builds one table and seeds about fifteen once-a-run lines. | 40 events × 8 lines = **320 lines**, each keyed to a bus event that is emitted today or by a named open row (section 2) | Swarm, every room; by the bank owner CONTENT-KILN-LINE-BANK builds |
| Kiln, about the pilot's Adventure | 72 lines, dir.cast-sheets.md | nothing | the first breath (PLAY-CAST-WEIR-AND-FLOOR) |
| Pit loudspeaker | none. The Pit has no PA. | **60 lines**: Foundry 36, Lagrange 12, Cryo 12 (section 3) | one line in each breath from round 2, while the hand is dealt |
| Station loudspeaker | 96 lines, station-faces.md section 3 | nothing | stations (CONTENT-STATION-PA) |
| Counter, sales and refusals | 7 lines per face (3 sale, 2 refusal, 2 short), station-faces.md | **40 lines** for the four counters of the first shift: Concourse, Smelter, Plate shop, Claim (section 4) | trade receipt and short purse (CONTENT-STATION-COUNTER-WORDS, CONTENT-STATION-SALE-RECEIPT) |
| Passing radio | `BARKS[faction]['patrol-greeting']` holds 12 to 17 lines per faction, most over ten words. Town radio (`src/data/townRadioVoice.js`) covers the generic hails. | **140 lines**: 10 per faction for all 14 factions. Each is said **only while the pilot has something on the Rope** (section 5). | the traffic hail (`src/systems/traffic.js`) |
| Run Over verdict | 7 lines (`RUN_OVER_DEATH_VERDICTS` and `runOverLine`, `src/data/barks.js:3668-3701`) | **40 lines** keyed by the recorded cause (section 6); the 7 shipped lines stay as line 0 of their lists | the Run Over plate |
| Rumours | Long prose leads (`AUTHORED_DOCK_RUMORS`, `src/data/frontierRumors.js:22`), expedition rumours (`expeditionSignposts.js`) and purchasable cards | **30 short rumours**, each naming a real place id (section 7) | the bar's "Talk in the bar" list, first item, with a Chart button |

Total new lines: 630. The cast's 792 lines and the station faces' 152 stay as written.

## 1. Rules for every line here

- **Kiln** (sections 2 and 6): at most eight words. She is a dry promoter: she never cheers, never explains, and never gives an order. Money, the deposit, the bookies, the crowd and the invoice are her metaphors. She says "darling" at most once per event list. Her event lines never say "my room" or "my floor", because she hosts only the Foundry (`kilnHostsArena`, `src/data/swarmJuice.js:384`) and her event lines are heard in all three rooms. Use Scrap, never credits.
- **The clerks** (sections 3, 4 and 7) speak in at most ten words, about one concrete object, and give no instruction. A sale line is at most 32 characters.
- **The radio** (section 5) is spoken in sentence case, like a person, in at most ten words.
- **Never**: thanks, thank, congratulations, successfully, "Select", "Mission complete", "!", capitals for shouting, Line, Massline, Tether, wave, arena, level, and units in a fight. Never restate the round on Run Over (`test/swarm-run-over.test.mjs:42-44`). Never "Kiln", "unknown", "?", "ranked", "Adventure" or "rigs" in a verdict (`:58-60`).
- Line 0 of a list is the shipped line, or the seed the lead gave, where one exists. Every line was read aloud, and each one that sounded written was cut.
- Copy lines byte for byte, with straight apostrophes. In the blocks below, the two digits and the space before each line are its index; do not copy them.

## 2. Kiln, in a fight: 40 events, 8 lines each

### 2.1 The table and how it speaks

One file holds every event-keyed Kiln line: **`src/data/kilnLines.js`**. It is pure data plus two pure functions, with no imports. CONTENT-KILN-LINE-BANK makes its owner read this file and moves the existing event lines into it (section 9).

```js
// src/data/kilnLines.js (shape)
export const KILN_LINES = Object.freeze({
  'throw:plough': Object.freeze({
    on: 'combat:ploughKill',   // the bus event
    when: null,                // null, or a frozen object: every key must match the payload
    perRun: 3,                 // most times this event speaks in one run
    foundryOnly: false,        // true: silent unless kilnHostsArena(run.arenaId)
    lines: Object.freeze([ /* 8 strings */ ]),
  }),
  // ...
});

/** The row's lines, or null. */
export function kilnLinesFor(key) { return KILN_LINES[key] ? KILN_LINES[key].lines : null; }

/** Does a payload meet a row's `when`? Per key: an array means membership, { min } means
 *  Number(payload[key]) >= min, { not } means payload[key] !== not, anything else means strict
 *  equality. A null `when` always matches. */
export function kilnRowMatches(row, payload) { /* ... */ }
```

How the owner speaks a row. CONTENT-KILN-LINE-BANK builds this.

1. It speaks only while `liveSwarmRun(state)` (`src/core/runState.js:372`) is live and `!kilnSilentFor(state, run.wave)`. A `foundryOnly` row also needs `kilnHostsArena(run.arenaId)`.
2. It subscribes once to each distinct `on`. On an event it walks the rows with that `on` in table order and takes the first one whose `kilnRowMatches(row, payload)` is true.
3. **Rate.** At most `perRun` lines per row in a run. At most **2** bank lines per round (the count resets on `run:waveStarted`). Successive bank lines are at least **10 s** of `state.simTime` apart. A line due inside the gap is dropped, never queued. With the round's open, turn and clear lines this keeps Kiln at five lines a round at most, the same as `MAX_LINES_PER_WAVE` (`src/systems/survivalAnnounce.js:59`).
4. **The pick.** `used` is how many times this row has spoken in this run, a count on the owner kept the way survivalAnnounce keeps `_linesThisWave` and reset on `run:started`. The line is `lines[(hash32('kiln', key, Number(run.seed) >>> 0) + used) % lines.length]` (`hash32`, `src/core/rng.js:72`). Within a run a row never repeats, and each run's seed starts it somewhere else in the list. The pick reads only the run, never the profile and never `state.rng`. `voice:say` is in the behaviour-lock event digest (`EVENT_SKIP`, `scripts/engine/behaviour-lock.mjs:97`, does not skip it), so a pick that read a profile counter would differ between the two replays of `check:sim:quick`.

Tradeoff, named: 320 lines could make Kiln a chatterbox. The cap is the design: two reactions a round, ten seconds apart, and the most frequent events (near misses, pickups) capped at two a run. She stays rare enough that every line lands. The size of the bank buys freshness, not volume.

### 2.2 The forty events

| # | Key | `on` (bus event) | `when` | perRun | foundryOnly | Producer (verified) |
|---|---|---|---|---|---|---|
| 1 | `throw:plough` | `combat:ploughKill` | null | 3 | false | `src/combat/ploughFlight.js:240` |
| 2 | `throw:heavy` | `hero:beat` | `{ cause: 'throwKillHeavy' }` | 2 | false | `src/systems/heroBeat.js` (`HERO_BEAT_CAUSES`, :30) |
| 3 | `throw:carom` | `hero:beat` | `{ cause: 'caromKill' }` | 2 | false | SIM-CAROM-HERO-BEAT (open) adds the cause |
| 4 | `rope:razor` | `tether:releaseRated` | `{ classification: 'razor' }` | 2 | false | `src/systems/tetherGameplay.js:1551` |
| 5 | `kill:chain` | `combat:chainKill` | null | 2 | false | `src/combat/chainKills.js:177` |
| 6 | `chain:slam` | `chain:slam` | null | 2 | false | `src/systems/impulseCharges.js:1125` |
| 7 | `wreck:split` | `wreck:split` | null | 2 | false | `src/systems/hullFracture.js:938` |
| 8 | `rope:tumble` | `massline:tumbled` | null | 2 | false | `src/systems/tumbleStates.js:757` |
| 9 | `rope:sweep` | `massline:sweepImpact` | null | 2 | false | `src/systems/masslineImpacts.js:483` |
| 10 | `rope:selfSling` | `massline:selfSling` | null | 1 | false | `src/systems/masslineThrow.js:187` |
| 11 | `rope:snare` | `massline:snareCaught` | null | 1 | false | `src/systems/masslineSnares.js:435` |
| 12 | `seeker:returned` | `swarm:returnToSender` | null | 2 | false | SIM-SEEKERS-ANSWERED (open) |
| 13 | `machine:crush` | `combat:crushed` | `{ lethal: true }` | 2 | false | `src/systems/survivalArena.js:2582`, `src/systems/collisionConsequences.js:667` |
| 14 | `throw:wreck` | `combat:thrownWreck` | null | 2 | false | `src/systems/deedRecord.js:524` |
| 15 | `pilot:nearMiss` | `projectile:nearMiss` | null | 2 | false | `src/core/physics.js:1957` (only for the player) |
| 16 | `pilot:supply` | `swarm:supplyCollected` | null | 2 | false | `src/systems/swarmSupply.js:329` |
| 17 | `pilot:chipStolen` | `swarm:chipStolen` | null | 2 | false | `src/systems/swarmElites.js:971` |
| 18 | `round:hunt` | `swarm:hunt` | null | 1 | false | `src/systems/survivalWave.js:2311` |
| 19 | `round:lastThree` | `swarm:lastThree` | null | 2 | false | `src/systems/survivalWave.js:2176` |
| 20 | `chain:small` | `swarm:chainTier` | `{ at: [10, 25] }` | 2 | false | `src/systems/swarmJuice.js:1082` |
| 21 | `chain:big` | `swarm:chainTier` | `{ at: [50, 100, 200] }` | 2 | false | same |
| 22 | `chain:shatter` | `swarm:chainShatter` | `{ chain: { min: 10 } }` | 2 | false | `src/systems/swarmJuice.js:1126` |
| 23 | `chain:overdrive` | `swarm:overdrive` | `{ active: true }` | 2 | false | `src/systems/swarmChain.js:437` |
| 24 | `gun:rankUp` | `swarm:rankUp` | null | 2 | false | `src/systems/swarmJuice.js:852` |
| 25 | `feat:stamp` | `swarm:masteryStamp` | null | 2 | false | `src/systems/swarmJuice.js:827` |
| 26 | `breath:redraw` | `run:draftRerolled` | null | 2 | false | `src/systems/survivalDraft.js:775` |
| 27 | `breath:skip` | `run:draftResolved` | `{ reason: 'skipped' }` | 2 | false | `src/systems/survivalDraft.js:896`, emitted at :2119 |
| 28 | `floor:bought` | `swarm:floorPadBought` | null | 2 | false | `src/systems/swarmFloor.js:714` |
| 29 | `floor:refused` | `swarm:floorPadRefused` | null | 2 | false | `src/systems/swarmFloor.js:570` |
| 30 | `round:scrapSwept` | `swarm:scrapSwept` | null | 2 | false | `src/systems/survivalRewards.js:457` |
| 31 | `drop:collected` | `swarm:dropCollected` | null | 2 | false | `src/systems/swarmDrops.js:397` |
| 32 | `boss:spoil` | `swarm:spoilBolted` | null | 2 | false | CONTENT-BOSS-SPOILS-FIGHT (open) |
| 33 | `elite:affix` | `swarm:affix` | null | 2 | false | `src/systems/swarmElites.js:649` |
| 34 | `room:crane` | `foundry:craneRelease` | null | 2 | true | `src/systems/survivalArena.js:2336` |
| 35 | `room:freight` | `swarm:freightRiders` | null | 1 | false | `src/systems/survivalWave.js:1544` |
| 36 | `room:cryoWeather` | `swarm:cryoWeather` | `{ cue: { not: 'thermal_shock' } }` | 1 | false | `src/systems/survivalArena.js:1856` |
| 37 | `room:event` | `swarm:event` | null | 2 | false | `src/systems/swarmEvents.js:384` |
| 38 | `room:broodBurst` | `swarm:broodBurst` | null | 1 | false | `src/systems/swarmBrood.js:3781` |
| 39 | `room:lights` | `swarm:arenaLights` | null | 1 | false | `src/systems/swarmCourseTwists.js:948` |
| 40 | `room:debris` | `swarmArena:debrisFractured` | null | 2 | false | `src/systems/swarmArena.js:2272` |

Rows 3, 12 and 32 wait for their producer rows. The others hear live events today. Row 36 skips `thermal_shock`, which `swarm:cryoWeather` also carries once per struck body (`src/systems/survivalArena.js:1987`).

Four events already put a word on the glass: `swarm:affix` (the affix tell alert, `src/systems/survivalAnnounce.js` `_onAffix`), `swarm:overdrive` (the OVERDRIVE banner, `src/systems/swarmJuice.js` `_onOverdrive`), `swarm:cryoWeather` (the weather word, `_onCryoWeather`) and `swarm:supplyCollected` (the hull recovery word). Those words stay. Kiln's line is the remark after them, never instead of them: it goes out on channel `bark` (priority 50), so the voice arbiter plays it after the alert or banner, never over it. Several events also fire in Adventure (the Rope, ploughs, chain kills). Rule 1 of 2.1 keeps Kiln out of Adventure.

Seeds kept as line 0: "Return to sender." (12), "Paint's extra." and "Closer than your lawyer got." (15, lines 0 and 1), "Somebody's showing off. Continue." (21), "Picky. I like picky." (26), "Suit yourself." (27), "They do your work for you." (3), "Wear it. It's still warm." (32). Row 34 leaves out the shipped "Mind the load, darling." (`KILN_CRANE_LINE`), because the first crane drop of a run already says it (`src/systems/survivalArena.js:2423`); the bank speaks from the second drop on.

### 2.3 Throws and the Rope (events 1 to 14): job CONTENT-KILN-BANK-THROWS

```text
== 1 throw:plough
00 Still moving. Still killing.
01 It didn't even slow down.
02 Thrown once. Billed twice.
03 That rock had somewhere to be.
04 Momentum. The cheapest gun in the house.
05 One throw, and it keeps working.
06 Nobody told it to stop.
07 Freight with opinions.
== 2 throw:heavy
00 Big one down. Small one did it.
01 Heavy meets heavier. Physics wins.
02 That hull cost more than you.
03 The crowd felt that in their teeth.
04 Somebody's insurer just sat down.
05 Big hull, big bill. Not yours.
06 Mass is a language. You're fluent.
07 He brought armour. You brought a rock.
== 3 throw:carom
00 They do your work for you.
01 Two birds. One Wasp.
02 Friendly fire, unfriendly friend.
03 He hit his mate. Delightful.
04 Outsourcing. Very modern.
05 Their mess. Your kill.
06 Teamwork. Theirs, sadly.
07 You bowled. They fell.
== 4 rope:razor
00 Let go at the right time. Rare.
01 Clean release. The bookies hate clean.
02 Top of the swing. Textbook nobody reads.
03 That's a release. Frame it.
04 Swing, let go, invoice.
05 You've done that before.
06 Somebody taught you that. Pay them.
07 Not bad. Nobody heard me say that.
== 5 kill:chain
00 One went off. So did his friend.
01 Dominoes. I love dominoes.
02 Chain reaction. Cheaper than ammunition.
03 He took the neighbours with him.
04 Pop, pop. Thrift.
05 Two for one. Discounts end tonight.
06 Contagious, that.
07 Explosions are social.
== 6 chain:slam
00 Bodies meeting bodies. My favourite meeting.
01 Slammed. That's the technical term.
02 Steel on steel. Nobody wins but me.
03 Hard handshake.
04 Doors slam. So do Wasps.
05 That's going on the poster.
06 Introductions made. Forcefully.
07 Crumple zone found.
== 7 wreck:split
00 In pieces. Collect the set.
01 Now it's ammunition.
02 Free parts. Sharp edges.
03 Assembly no longer required.
04 One hull, many opinions.
05 Scattered. Every piece a souvenir.
06 Recycling. Very responsible.
07 That's a kit now.
== 8 rope:tumble
00 Round and round he goes.
01 He's a bowling ball now.
02 Head over heels. Mostly heels.
03 Somebody's lost their bearings.
04 Spinning hull. Loaded question.
05 He'll be sick in a second.
06 That's not flying. That's falling sideways.
07 Tumbling. The crowd's leaning left.
== 9 rope:sweep
00 Swung it like you meant it.
01 Wrecking ball. Classic for a reason.
02 Long rope, short conversation.
03 Sweeping up. Nobody asked.
04 That's housekeeping with a rope.
05 Round it went. Through them it went.
06 Big arc. Bigger bill.
07 They queued. You swung.
== 10 rope:selfSling
00 Threw yourself. Bold.
01 Pilot as ammunition. Good casting.
02 You're the rock now.
03 Slingshot. Insurers hate slingshots.
04 Off the anchor like a cork.
05 Fast exit. Faster entrance.
06 Showing off for the cheap seats.
07 That's one way to leave.
== 11 rope:snare
00 Caught one. Ugly, but yours.
01 Snared. Like a cheap rabbit.
02 Gotcha, says the rope.
03 He flew into it. They do.
04 Trap sprung. Tenant acquired.
05 Patience pays. Rarely, but today.
06 Netted. Thrashing included.
07 Should've read the floor.
== 12 seeker:returned
00 Return to sender.
01 Postage due.
02 It knew the way home.
03 Signed for. Returned.
04 Wrong address. Right face.
05 His missile, his problem.
06 Refused delivery. Loudly.
07 They'll check the label next time.
== 13 machine:crush
00 Pressed. Next.
01 The machinery's on your side today.
02 Flat-pack hull.
03 Stamped and filed.
04 Hydraulics. Undefeated.
05 That's a ten-tonne opinion.
06 Fed to the works.
07 Even the walls are working.
== 14 throw:wreck
00 Dead ship, still working.
01 Recycled him into his friend.
02 The dead pull overtime here.
03 Wreck on wreck. Tidy.
04 Junk delivering junk.
05 He's been dead longer than you think.
06 Second career for that hull.
07 Corpse with a job.
```

### 2.4 The pilot's skin and the streak (events 15 to 25): job CONTENT-KILN-BANK-SKIN

```text
== 15 pilot:nearMiss
00 Paint's extra.
01 Closer than your lawyer got.
02 That parted your hair.
03 Missed. The bookies groaned.
04 Close. Not close enough. Pity.
05 Somebody felt that breeze.
06 Scratch it and they'll bill you.
07 Nearly. The crowd stood up.
== 16 pilot:supply
00 Patched. Temporarily.
01 Tape and hope. Our finest.
02 Fixed. Cosmetically.
03 Hull's back. Deposit isn't.
04 Free repair. Nothing's free.
05 Glued. Mostly.
06 Fresh plates. Same pilot.
07 Back in the black. Briefly.
== 17 pilot:chipStolen
00 He's pocketing your Scrap.
01 Thief. I respect a thief.
02 That was yours. Was.
03 Pickpocket in the house.
04 Sticky fingers. Magnetic, even.
05 Your money's leaving without you.
06 Robbed on camera. Humiliating.
07 He's taking a cut. Unlicensed.
== 18 round:hunt
00 They're coming to you now.
01 Hide-and-seek's over.
02 Last ones are hungry.
03 They've found your address.
04 The room's closing in. Cosy.
05 No more corners, darling.
06 Hunted. Good. It's faster.
07 They want it over too.
== 19 round:lastThree
00 Three left. Nobody's sentimental.
01 Three to go. Nobody's sitting.
02 Leftovers.
03 The stragglers. Always the stragglers.
04 Three. I counted twice.
05 Nearly. The door's in sight.
06 Three more invoices.
07 Mop-up. My least favourite act.
== 20 chain:small
00 Streak's going. The bar went quiet.
01 A habit. A violent habit.
02 Somebody's warming up.
03 Somebody's counting. Me.
04 Rhythm. Rare in a pilot.
05 The bookies moved the odds.
06 A streak. The bookies are sweating.
07 Hot hands. Fingerprints everywhere.
== 21 chain:big
00 Somebody's showing off. Continue.
01 The bar stopped pouring.
02 Nobody leaves during this bit.
03 I'm raising ticket prices.
04 That's not a streak. That's a career.
05 The house is getting nervous.
06 The insurer just fainted.
07 We'll be telling this one.
== 22 chain:shatter
00 And it's gone.
01 Streak's dead. Long live nothing.
02 Broke it. The bookies exhale.
03 Gone. The crowd sat down.
04 Counting resumes at zero.
05 Back to the bottom, darling.
06 That was a nice number.
07 Dropped it. Everyone saw.
== 23 chain:overdrive
00 Now it's fast.
01 The house turns the speed up.
02 Faster. You asked for it.
03 Everything's quicker. Including dying.
04 Overtime rates apply.
05 Second gear. There's a third.
06 Something's about to give.
07 The clocks gave up.
== 24 gun:rankUp
00 Bigger gun. Same aim.
01 Upgrade. Wasted on you, probably.
02 Louder now. Good.
03 That gun's been to school.
04 More teeth.
05 It shoots harder. You don't.
06 Promotion. Nobody else got one.
07 New rank. Old habits.
== 25 feat:stamp
00 Stamped. It's on file now.
01 The clerks will want that.
02 Noted in the ledger. Ink's wet.
03 Proof. Somebody will doubt it.
04 Filed under showing off.
05 That goes on the wall.
06 I'll frame the receipt.
07 Official. Unbearable, but official.
```

### 2.5 The breath, the floor and the money (events 26 to 33): job CONTENT-KILN-BANK-BREATH

```text
== 26 breath:redraw
00 Picky. I like picky.
01 Nothing good enough? Shocking.
02 Reshuffled. The house loves fees.
03 Waiting for a miracle. Cute.
04 New hand. Same pilot.
05 Fussy. Fussy lives longer.
06 That's Scrap you won't see again.
07 The deck's not personal. Mostly.
== 27 breath:skip
00 Suit yourself.
01 Nothing? Monk.
02 Travelling light. Brave or broke.
03 Saving room for regret.
04 No card. Bold. Stupid, but bold.
05 Passed. The deck is offended.
06 Purist. We'll see.
07 Hands in pockets. Fine.
== 28 floor:bought
00 Shopping mid-fight. Very you.
01 Paid. Hope it was worth the trip.
02 Retail therapy, under fire.
03 Money well spent. Allegedly.
04 The till sings. I sing along.
05 Cash and carry. Mostly carry.
06 Fresh off the pad.
07 Every sale's a vote for me.
== 29 floor:refused
00 No Scrap, no sale.
01 Pockets empty. Hands full of nothing.
02 Short. The pad doesn't do credit.
03 Broke in a shop. Classic.
04 The till says no. I agree.
05 Window shopping, under fire.
06 Can't afford it. Can afford dying.
07 Money talks. Yours whispers.
== 30 round:scrapSwept
00 Swept up. Paid out anyway.
01 The broom does the bending for you.
02 Left a tip on the deck. Collected.
03 No bending. The house sweeps, you keep.
04 Deck swept clean. Purse heavier for it.
05 Automatic collection. My favourite kind of magic.
06 Spilled it. Swept it. Banked it anyway.
07 The floor tidies. You get paid anyway.
== 31 drop:collected
00 Finders, keepers.
01 Pocketed. Quick hands.
02 Present from the floor.
03 Grabbed it before the Wasps did.
04 Loot. The honest kind.
05 Free stuff. Small print applies.
06 Somebody dropped that. Now they can't.
07 Scavenger. I respect scavengers.
== 32 boss:spoil
00 Wear it. It's still warm.
01 His gun. Your hull. Cosy.
02 Trophy bolted. The crowd approves.
03 Dead man's kit. Fits well.
04 Spoils. Still oily.
05 Second-hand. First-rate.
06 Bolted on. No returns.
07 He won't be needing it.
== 33 elite:affix
00 That one's got a trick.
01 Special guest. Special rates.
02 Something extra on that one.
03 He's been practising.
04 Not the usual model.
05 Upgrade on their side. Fair's fair.
06 Headliner material. Or thinks so.
07 Decorated. Like a cake.
```

### 2.6 The rooms (events 34 to 40): job CONTENT-KILN-BANK-ROOMS

```text
== 34 room:crane
00 Overhead delivery. Signature not required.
01 Something heavy's coming down.
02 Crane's working. Nobody else is.
03 Delivery from the ceiling.
04 Gravity's on the payroll.
05 That load's got a name on it.
06 Crane drops, stock rises.
07 Hard hat area. Pity about yours.
== 35 room:freight
00 Freight's running. Nobody's guarding it.
01 Goods train. Heavy goods.
02 Somebody's cargo. Briefly.
03 Through traffic. Heavy traffic.
04 Crates with ambitions.
05 Free ammunition, on a schedule.
06 The freight never stops. Neither do I.
07 Rolling stock. Rolling dice.
== 36 room:cryoWeather
00 Weather's turning. Coats are extra.
01 Cold front. Everything slides.
02 Frost on everything. Including you.
03 Ice season. Momentum wins.
04 Freezer door's open.
05 Cold enough to keep meat.
06 The dead fleet's breathing again.
07 Weather report: bad, then worse.
== 37 room:event
00 Change of programme.
01 House rules just changed.
02 New act. Same stage.
03 Surprise. I love surprises. Mostly.
04 Twist in the programme.
05 Somebody pulled a lever.
06 The room has ideas.
07 Plot thickens. Hull thins.
== 38 room:broodBurst
00 Litter's out.
01 Hatched. Ugly. Many.
02 Breeding season. Nobody asked.
03 The brood's in. Uncountable.
04 Pest control, on the house.
05 Babies. Hungry babies.
06 That's a nest, darling.
07 More of them. Always more.
== 39 room:lights
00 Mood lighting.
01 Somebody touched the switches.
02 New lighting. Same murder.
03 The electrician's having a night.
04 Lamps changed. Wasps didn't.
05 Lighting by the cheapest bidder.
06 Power's rationed. So is mercy.
07 Dim or bright, they bleed.
== 40 room:debris
00 Rock's in pieces. More rocks.
01 Gravel. Throwable gravel.
02 You broke the scenery.
03 One rock, several invoices.
04 Smaller rocks. Same rules.
05 Quarry work. Unpaid.
06 Stone's cheaper broken.
07 Rubble with ambitions.
```

## 3. The Pit loudspeaker: 60 lines

**The call.** The Pit has no loudspeaker. A working hall without a tannoy reads as a set. Each room gets its own: the **Foundry's works PA** is a tired shift clerk on the colony's quotas (14 degrees, 60% light, sour paste; vibe-04-the-pit.md). **Lagrange Control** is an orbital controller still running a station that is falling into its core. The **Cryo loop** is the dead fleet's automated broadcast, frozen mid-schedule. They share one rule: the clerks' register, at most ten words, never an instruction. They sound nothing alike. This follows director call C2.

**When.** Once per breath, from the second breath of a run. The trigger is `run:draftOffered` when `payload.rerolls === 0`, `payload.offers.length > 0` and `payload.wave >= 2` (`src/systems/survivalDraft.js:618`). A redraw also emits `run:draftOffered` (:781) with `rerolls > 0` and gets no PA line. The PA never speaks in a fight: the fight belongs to Kiln. It does not speak in round 1's breath, because "Pick a card, darling." is the lesson. It ignores `kilnSilentFor`: the PA is not Kiln, so when KILN 7 silences the host, the loudspeaker fills the quiet.

**How.** `voice:say` with `{ channel: 'news', id: 'pit-pa:<arenaId>:<used>', text: <prefix> + <line>, ttl: 4 }`. 'news' is priority 30 (`src/ui/voiceArbiter.js` `CHANNEL_PRIORITY`), so Kiln, a lesson or a danger call always wins, and the PA is dropped rather than late. The prefix names the voice on the glass:

| arenaId | Prefix | Chime before the line (`audio:cue`) |
|---|---|---|
| `helios_core` (the Foundry) | `PA · ` | `{ id: 'ambient_station_shift_bell', gain: 0.4 }` |
| `lagrange_crucible` | `Control · ` | `{ id: 'ambient_station_market_chime', gain: 0.35 }` |
| `cryo_drift` | `Loop · ` | none. Nobody rings for the loop; it starts mid-schedule. |

Both cue ids are recipes in `src/data/stationLifeAudio.js:14, :19`. The pick: `n = (Number(run.seed) >>> 0) + wave`, the line is `list[(hash32('pit-pa', arenaId) + n) % list.length]`. One breath a round walks the list in order, so the Foundry's 36 lines last more than a full 30-round run without a repeat, and each run's seed starts the walk somewhere else. The pick reads only the run (see 2.1 rule 4 on why).

```text
== helios_core (PA · )
00 Press shop four is stamping. Press shop four apologises.
01 Lost: one glove. Hand still in it.
02 Hall temperature is fourteen degrees. It was budgeted.
03 The commissary paste is sour today. Also yesterday.
04 Crane two is carrying freight. Freight is not insured.
05 Furnace door is open. Furnace door is always open.
06 Bay thirteen is closed. Bay thirteen was bay seven.
07 Deposits are forfeit at the door. The door smiles.
08 Shift change in one bell. Nobody leaves.
09 Hall lights run at sixty percent. Squinting is free.
10 A Wasp was found in the canteen. It was eaten.
11 Hydraulic fluid on deck three. Hydraulic fluid on every deck.
12 Overtime is voluntary. Volunteers have been chosen.
13 The tally board is accurate. The tally board says so.
14 Whoever borrowed press six's ram, press six is waiting.
15 Kiln's office is closed. Kiln's office is never open.
16 Spark showers on the gantry. The gantry is fireproof. Mostly.
17 Recycled air has been recycled again. Twice.
18 Payday is delayed. Payday is a rumour.
19 The slag barge leaves at the bell. Slag stays.
20 Floor sweepers report a pilot's tooth. Unclaimed.
21 The crowd gallery is full. It's a ledge.
22 Press shop lamps are red for a reason. Reason withheld.
23 A clipboard has gone missing. A clerk has gone missing.
24 The weigh scale is calibrated. Kiln's thumb is not.
25 Bets close at the bell. Bets never close.
26 Welding goggles are on the hook. One hook.
27 The ladle is full. The ladle is always full.
28 Medical bay is open to members. Membership is closed.
29 Better than the alternative. Barely. Check back next quarter.
30 Coolant pumps two and three are singing. Pump one quit.
31 Stencil crews report the smiley is back. Nobody saw who.
32 The insurance office is a box. The box is empty.
33 The floor is not a road. Pilots disagree.
34 Shift bell tested. Shift bell works. Shift bell is loud.
35 Lost property: one hull plate, warm. Furnace has it.
== lagrange_crucible (Control · )
00 Station-keeping nominal. Nothing has kept station in years.
01 The core is pulling at standard. Standard has changed.
02 Orbit decay is within tolerance. Tolerance was widened.
03 The sling band is open. Departures are one way.
04 Debris count unchanged. Debris is now everything.
05 The throat is accepting traffic. The throat accepts all traffic.
06 Beacon three reports drift. Beacon three is the drift.
07 Tug service suspended. The tug fell in.
08 Mass counts are logged. The log is falling too.
09 Lagrange point holding. The point is a suggestion.
10 Docking clamps released. Nothing to dock with.
11 Final approach is every approach here.
== cryo_drift (Loop · )
00 Fleet holding pattern. Day four thousand and nine.
01 Crew rotation postponed. Crew rotation frozen.
02 Heating restored by morning. Morning was postponed.
03 Hull temperature nominal for storage.
04 All hands to stations. No hands answered.
05 Supply barge expected. Supply barge is beside you.
06 Thaw cycle pending authorisation. Authorisation pending thaw.
07 Medical reports zero patients. Medical reports zero staff.
08 Mail call. Eleven thousand letters. No addresses.
09 Engines idle to conserve fuel. Fuel conserved. Engines conserved.
10 Distress call acknowledged. Help is on the way. Was.
11 Quiet hours are in effect. Quiet hours are permanent.
```

Line 29 of the Foundry list is the colony's oldest wall ("BETTER THAN THE ALTERNATIVE. BARELY. CHECK BACK NEXT QUARTER.", vibe-04-the-pit.md), read out in sentence case by a clerk who has read it every shift for eleven years.

## 4. The counter: 40 more lines for the first shift's four counters

The faces sheet gives each counter three sale lines. A first-shift pilot sells at Helios every trip, so those three repeat within the hour. These 40 lines go **after** each face's own lines in the same lists (section 9 says how). Same tokens and limits as station-faces.md section 3: `{item}` and `{short}`; sale lines are at most 32 characters; refusal and short lines are at most ten words.

| Face | Stations in the first shift | Adds |
|---|---|---|
| `concourse` | Helios Station (Wex), Tethys Trade Hub (Odile 4410) | 8 sale, 2 refusal, 2 short |
| `smelter` | Ceres Refinery (Agathe Rusk) | 6 sale, 2 refusal, 2 short |
| `plateshop` | Forge Foundry (Juno Takacs), Forge Outlying Yard (Lugs) | 6 sale, 2 refusal, 2 short |
| `claim` | Belt Outpost (Dusty Imre) | 4 sale, 2 refusal, 2 short |

```text
== concourse sale
00 Counted twice. Agreed once.
01 Chit's on the spike.
02 Scale liked that one.
03 Ink's dry. It's gone.
04 Logged under your berth.
05 Paid in full. Rare.
06 Freight's somebody else's now.
07 Tray's empty. Deal's done.
== concourse refusal
00 We don't weigh that here. Not on this spike.
01 No form for that. No form, no freight.
== concourse short
00 {item} is {short} cr past your purse.
01 The scale wants {short} cr more for {item}.
== smelter sale
00 Into the ladle. Paid.
01 Slag's ours. The rest is yours.
02 Weighed hot. Paid cold.
03 Assay's fair. Pour's waiting.
04 Stamped before it cooled.
05 Gloves off. Deal's done.
== smelter refusal
00 That won't melt. We don't buy what won't melt.
01 Not for the furnace. The furnace has standards.
== smelter short
00 {short} cr short on {item}. The pour won't wait.
01 {item} costs {short} cr more. Heat's not free.
== plateshop sale
00 Within tolerance. Paid.
01 Torqued, tagged, paid.
02 Measured twice. Paid once.
03 Fits the jig. It's yours.
04 Bench signed. It's gone.
05 Cut clean. Billed clean.
== plateshop refusal
00 Out of tolerance. The bench won't touch it.
01 Wrong spec. The jig says no.
== plateshop short
00 {item}: {short} cr short. The torque wrench waits.
01 {short} cr shy of {item}. Purse out of tolerance.
== claim sale
00 Dry weight. Paid.
01 Bagged, sealed, sold.
02 Dust's ours now.
03 Shift ledger's square.
== claim refusal
00 Claim doesn't buy that. Claim barely buys ore.
01 Not ore. Not ours.
== claim short
00 {short} cr short for {item}. Dust doesn't lend.
01 {item} needs {short} cr more. The seal stays shut.
```

## 5. Passing radio on the Rope: 10 lines for each of the 14 factions

**The call.** Ordinary passing hails already exist: twelve or more per faction in `BARKS[faction]['patrol-greeting']`, plus the town banks. What nobody says is anything about **what the pilot is hauling**, and that is hook 2: one ship that can move anything. So the passing line here is the remark a faction ship makes when it passes a pilot with something on the Rope. The traffic hail (`src/systems/traffic.js:4373-4440`) already picks a line for a passing ship. While the player's Rope holds a live body that is not the speaking ship, the hail uses this faction's tow line instead of the town or generic line. Everything else stays the same: the per-role 30 s gap, the post-combat silence, and the director's 600 s line memory.

**Pick.** `towRadioLineFor(factionId, hash32(seed, 'tow-radio', factionId, seq), recentTexts)` starts at `lines[hash % 10]` and walks forward past any line in `recentTexts` (the director's 600 s memory, `radioLedgerRecentTexts`, which the town branch of that block already calls). When all ten are recent, or the faction has no list, it returns null and the hail falls back to the ordinary line, so a long haul never goes quiet. `seed` and `seq` are the values that block already holds.

**Rope state.** `state.player.tether` with `active === true` gives `targetId`. This is the same read as `playerTowedLure` (`src/ai/towedLure.js:32`). Write it inline; do not import `src/core/inputCapture.js` into the sim.

Tradeoff, named: towing is common in Adventure jobs, so these lines are frequent while hauling. The 600 s director memory and ten lines per faction keep them fresh across a haul. Gating them on the Rope makes the radio react to the one thing only this pilot does. Spreading them over ordinary flight would make them wallpaper.

```text
== faction_scn (Concord: procedural, bloodless)
00 Towing without a permit. Noted. Not stopped.
01 Your load is undeclared. My report is not.
02 Rope length exceeds guidance. Guidance is weeping.
03 That mass is unregistered. So, briefly, are you.
04 Is that a whole hull? Form nine, then.
05 Tow logged. The form has a box for this.
06 We will need that weighed. Eventually. Painfully.
07 That load is wider than the lane. Filed.
08 Your rope is a matter for customs. Enjoy.
09 Seen. Logged. Privately, impressive.
== faction_mts (Meridian: everything is a fee)
00 Nice tow. What's the asking price?
01 That's freight on the move. Freight is money.
02 We'd insure that. At a rate.
03 Tethys pays well for things that arrive.
04 Heavy rope, light margins. Classic.
05 Whatever that is, somebody's losing money.
06 Towing your own profit. Admirable.
07 That load has a buyer. Probably us.
08 Dent it and it's a discount.
09 Meridian notes the tow. Meridian notes everything.
== faction_dmc (Drift: tired shift workers)
00 Hauling heavy, friend. Mind your back.
01 Union rates for a tow like that.
02 That's a shift's worth on one rope.
03 Nice pull. We'd have used three tugs.
04 Ore or wreck, it's all weight in the end.
05 You and that rope. Same as us, but louder.
06 That load swings wide on the corners.
07 Long day for your rope.
08 Seen bigger. Not by much.
09 Ceres will weigh that wrong. They always do.
== faction_reach (Reach: bravado over hardware)
00 Pretty load. Be a shame to lose it.
01 We'll take that off your rope. Later.
02 Heavy tow, slow ship. Our favourite.
03 Slow and heavy. Just how we like them.
04 That's our salvage you're dragging.
05 Nice catch. Finders get robbed.
06 Rope's long. Our patience is longer.
07 Lot of weight for one little ship.
08 The Reach admires a hauler. Briefly.
09 We know where you're towing that.
== faction_quiet (the Quiet: as little as possible)
00 Heavy.
01 Seen.
02 That hums.
03 Weighs wrong.
04 Nobody saw that.
05 Not ours. Yet.
06 Quiet tow. Good.
07 Rope's loud.
08 Later, maybe.
09 Weighed it. Forgot it.
== faction_choir (the Choir: ritual cadence, the Pattern)
00 You bear a burden. The Pattern sees.
01 Mass carried is a prayer, unspoken.
02 Heavy is holy. Carry on.
03 The rope binds what wandered. Blessed.
04 Your load sings. Do you hear it?
05 The Pattern weighs you, and you it.
06 Gently. It remembers being whole.
07 A heavy hymn on a thin rope.
08 What falls, the faithful lift.
09 The Pattern is patient with haulers.
== faction_free (Frontier: plainspoken)
00 Big load. Good luck with that.
01 Hope that's yours. Not our business either way.
02 Haul safe. Lane's long.
03 That's a lot of rope. Respect.
04 Nice tow. Need a hand? Didn't think so.
05 You moving house?
06 We'll give you room.
07 Heavy ones bite back. Seen it.
08 Free lane. Free tow. Fair enough.
09 That's honest work, or a good fake.
== faction_vael (Vael: clause-numbered contract)
00 Clause four: towed mass is the tower's liability.
01 Per schedule two, that load requires a witness. Witnessed.
02 Article nine forbids nothing you are doing. Yet.
03 Your tow is noted under clause eleven.
04 The contract does not cover that. Admirable.
05 Section three: whoever pulls, pays.
06 Recorded as cargo in transit. Rope included.
07 Clause one: possession is a rope's length.
08 A tow of that mass voids two warranties.
09 Amendment pending regarding your rope.
== faction_archive (Archive: monastic librarian)
00 Catalogued: one pilot, one burden.
01 That object has an index number. Had.
02 The archive notes your tow. Shelf pending.
03 Mass in motion. Filed under unusual.
04 We will remember where it went.
05 Its provenance precedes you. By centuries.
06 Quietly, please. It is very old.
07 A record is moving. Handle as fragile.
08 Cross-referenced. Your rope appears in three volumes.
09 Every haul is a history. Yours is short.
== faction_fulfillment (Fulfillment: routing automaton)
00 Unscheduled tow detected. Rerouting around you.
01 Load class unknown. Queue position: last.
02 Your shipment has no ticket. Ticket generated.
03 Delivery window: undetermined. Customer: you.
04 Routing update. Heavy object on lane.
05 Package in transit. Packaging inadequate.
06 Throughput reduced. Cause: your rope.
07 Tow acknowledged. Tow not authorised. Tow continues.
08 Estimated arrival unknown. Arrival probable.
09 Handling note: rope is not approved packaging.
== faction_pitborn (Pitborn: yard scrappers, kin-talk)
00 Good haul, kin. Concord'd tax that.
01 That's scrap price times three. Nice.
02 Concord hates a free tow. Good.
03 Yard taught you that? Thought so.
04 Heavy rope. Pit hands.
05 Worth more in pieces, that.
06 Kin hauls. Kin eats.
07 Seen the yard boss pull less.
08 That's a week's quota. On one rope.
09 Clerks'd weigh that twice. We'd weigh it never.
== faction_understory (Understory: decay is harvest)
00 It is rotting beautifully, on your rope.
01 Dead things travel well with you.
02 That hull is ripe.
03 The rot approves of your rope.
04 Something lives in it now. Something small.
05 A harvest on a string.
06 Decay is patient. So is your rope.
07 It softens nicely in transit.
08 We would have left it for the spores.
09 It will be soil one day. Not today.
== faction_verge_layers (Verge-Layers: patient questions)
00 Why are you moving it?
01 Do you know what you carry?
02 Who taught your rope to hold that?
03 Is it heavier than it was?
04 Where will you set it down?
05 Has it spoken to you yet?
06 Did it ask to be moved?
07 Whose weight is that, truly?
08 What will you owe for it?
09 Is the rope yours, or its?
== faction_helix (Helix: the invoice and the fine)
00 Tariff applies to towed mass. Invoice enclosed.
01 That load crosses three borders. Fined thrice.
02 Duty on rope length. Duty on you.
03 Mass levy assessed. Collected at your next dock.
04 Invoice and fine. Same envelope.
05 Towing surcharge, weight surcharge, attitude surcharge.
06 Your tow is taxable. Most things are.
07 We bill by weight. Your bill is heavy.
08 Helix sees the load. Helix sees the money.
09 Exempt? No. Nothing is exempt.
```

## 6. Run Over verdicts: 40 lines

The plate's line is Kiln's verdict (`src/ui/screens/crucible.js:4871-4875`, `runOverLine` in `src/data/barks.js:3693`). It reads only what the result recorded, as it does now. The causes stay exactly as `runOverDeathVerdict` maps them (`:3678-3684`). Each cause now has a list, and line 0 of each list is the line that ships today. The 'retired' ending keeps its counted line ("Four minutes. Thirty-one kills. You walked.").

**Pick.** `list[hash32('run-over', Number(result.seed) || 0, Number(result.deepestWave ?? result.wave) || 0) % list.length]`. It is the same for the same run, so a re-render never flickers, and different across runs. **Brief** applies first: on a defeat with `Number(result.durationS) > 0 && Number(result.durationS) < 45`, the brief list is used whatever the cause.

Calls on the seeds: "Died as he lived. Briefly." becomes "Died as you lived. Briefly.", because the plate speaks to the pilot in the second person (`src/data/barks.js:3626`) and the pilot's sex is never assumed. "Round nine. The deposit is forfeit." becomes "The deposit is forfeit.", because the round is the plate's big number and the line never restates it (`test/swarm-run-over.test.mjs:42-44`).

```text
== brief (defeat, 0 < durationS < 45)
00 Died as you lived. Briefly.
01 Short show. Refunds denied.
02 Blink and the crowd missed it.
03 Fastest exit this week.
== wall (physicalLabel 'arena impact')
00 You hit the wall.
01 The wall is undefeated.
02 Wall one. Pilot nil.
03 The wall didn't move. Walls don't.
04 Found the wall. The hard way.
05 Architecture wins again.
== thrown (physicalLabel 'thrown mass')
00 They threw it back.
01 Hit by your own idea.
02 Killed by ammunition. Somebody else's.
03 Caught it. With your face.
04 The rocks learned from you.
== rammed (physicalLabel 'hull ram')
00 They rammed you.
01 Run over. Literally.
02 Traffic accident. Fatal paperwork.
03 Head-on. They had a bigger head.
== blast (missile, torpedo, mine, rocket or blast)
00 They blew you open.
01 Opened like a tin.
02 Loud ending. Good for business.
03 Bang. Then the bill.
04 They sent fireworks. You caught them.
== crush (physicalLabel 'crush')
00 You got crushed.
01 Flat-packed.
02 Folded like a receipt.
03 Too heavy to argue with.
== self (source.kind 'self')
00 You did that yourself.
01 Own goal. The crowd loved it.
02 Self-inflicted. Saves on paperwork.
== other (any other cause)
00 They got you.
01 The deposit is forfeit.
02 Sweep up. Next pilot.
03 Well. That happened.
04 Your seat's already resold.
== extracted
00 You took the money and ran.
01 Cashed out. Coward's money spends fine.
== win
00 Still standing.
01 The house pays. Reluctantly.
```

## 7. Rumours: 30, each pointing at a real place

**Where heard.** The bar's "Talk in the bar" list (`expeditionRumorStripHtml`, `src/ui/station/screens/bar.js:409-418`) opens with one rumour from this bank, with the same Chart button the expedition rumours use (`data-expedition-sector`, handled at `:930-938`). The list now shows even at a station with no expedition rows. The barkeep's authored lead (`AUTHORED_DOCK_RUMORS`) stays where it is. This bank is what the room is saying; the barkeep is what the barkeep is selling.

**Which one.** The rows whose `heardAt` includes the docked station, in table order. Index `(hash32('bar-rumour', stationId) + Math.floor(simTime / 600)) % rows.length`. A new one comes up every 600 s of game time, the frontier rumour "day" (`FRONTIER_RUMOR_DAY_SECONDS`, `src/data/frontierRumors.js:15`), read from `state.simTime` the way `frontierRumors.js:221` reads it. `simTime` is frozen while docked (`src/ui/station/stationApp.js:1385`), so one visit hears one rumour and the next visit, after a flight, usually hears another. Helios hears nine. No save field is needed.

**Spread.** Rows r01 to r14 are first-shift places (Helios, Ceres, Tethys and Vesta). Rows r15 to r23 point at hours 2 to 5, and rows r24 to r30 at the deep game. Each is heard one jump short of its place, so the rumour is a reason to fly. Every place id is a real `pois[].id` in `src/data/sectors.js` (`SECTORS`).

| id | Line | placeId | sectorId | heardAt |
|---|---|---|---|---|
| r01 | Rocks hang wrong out past the Ceres side. Like washing. | world_site_wreck_cathedral | sector_ceres_belt | station_helios, station_tethys |
| r02 | The twenty-fifth candle stays dark. Somebody pays for that. | poi_memorial | sector_helios_prime | station_helios, station_coalition |
| r03 | Bay 7 had a crate nobody signed for. Still there. | poi_helios_bay7 | sector_helios_prime | station_helios |
| r04 | Relief pods hold formation off Helios. Nobody's aboard. | poi_helios_pit_line | sector_helios_prime | station_helios, station_tethys |
| r05 | Shift Bell 3 rings on its own. Nobody pulls it. | poi_helios_shift_bell | sector_helios_prime | station_helios |
| r06 | Marker 12-K was misdeclared. The crate under it wasn't. | poi_helios_misdeclared | sector_helios_prime | station_helios, station_customs |
| r07 | The Closed Refinery still glows at the back. Closed, apparently. | poi_ceres_closed_refinery | sector_ceres_belt | station_ceres, station_beltout |
| r08 | The Kettle broke in three. The stern's still warm. | poi_kettle_stern | sector_ceres_belt | station_ceres, station_helios |
| r09 | Second Count Buoy never agrees with the first. Hale knows. | poi_tethys_second_count | sector_tethys_junction | station_tethys, station_customs |
| r10 | A re-filed hull floats off Tethys. Same hull, new name. | poi_tethys_refiled | sector_tethys_junction | station_tethys |
| r11 | Red Cable Yard has a winch nobody can lift. | poi_vesta_red_cable_yard | sector_vesta_forge | station_forge, station_vesta_outlying_yard |
| r12 | The Forge pours off the edge. Under the pour, glass. | poi_vesta_reject_run | sector_vesta_forge | station_forge, station_helios |
| r13 | The Resonant Cathedral hums at Vesta. Rocks answer it. | poi_vesta_resonant_cathedral | sector_vesta_forge | station_forge, station_depot3 |
| r14 | Overtime Berth's lights never go off. Neither does the meter. | poi_helios_overtime | sector_helios_prime | station_helios |
| r15 | Pallas has an empty foundry. Furnaces cold, doors open. | poi_pallas_empty_foundry | sector_pallas_drift | station_ceres, station_drift |
| r16 | Somebody rings the Quiet Bell in Pallas. Only once. | poi_pallas_quiet_bell | sector_pallas_drift | station_ceres, station_smuggler |
| r17 | The Unwritten Bridge at Nyx goes nowhere. People cross anyway. | world_site_nyx_unwritten_bridge | sector_nyx_march | station_drift, station_hyperion_cut |
| r18 | Shepherd's Ring keeps rocks in a circle. Nobody herds them. | poi_io_shepherds_ring | sector_io_reach | station_tethys, station_reach |
| r19 | Three hulls planted in a row past Charon. Still growing. | poi_charon_hull_garden | sector_charon_expanse | station_forge, station_expanse |
| r20 | Charon's Warm Freighter died ten years ago. Still warm. | poi_charon_warm_freighter | sector_charon_expanse | station_expanse, station_forge |
| r21 | The Caved Shaft at Hyperion breathes out at shift change. | poi_hyperion_driller | sector_hyperion_cut | station_ceres, station_hyperion_cut |
| r22 | There's a ship inside the ice at Nereid. Lights on. | world_site_nereid_ship_in_ice | sector_nereid_shoal | station_tethys, station_nereid |
| r23 | Pallas has an empty habitat. Table's set for twelve. | poi_pallas_empty_habitat | sector_pallas_drift | station_drift, station_reach |
| r24 | A glass harp plays itself in Haumea Rift. Cold wind. | world_site_haumea_glass_harp | sector_haumea_rift | station_veil, station_reach |
| r25 | Kepler Scar keeps a flight deck nobody lands on. | poi_kepler_hulk | sector_kepler_scar | station_sker, station_nyx_march |
| r26 | Somebody hung a throne in Sker. Empty, mostly. | poi_sker_throne | sector_sker_haven | station_drift, station_smuggler |
| r27 | The Red Sun Engine still turns at Rhea. Nothing's driving. | world_site_rhea_red_sun_engine | sector_rhea_cinder | station_sker, station_expanse |
| r28 | The Black Orchard in the Veil grows hulls. Slowly. | poi_veil_black_orchard | sector_veil_nebula | station_reach, station_veil |
| r29 | Eunomia's Stepwell goes down further than the chart says. | world_site_eunomia_stepwell | sector_eunomia_gulf | station_veil, station_eunomia |
| r30 | The Bolus swallowed a Charon buoy. It still pings. | poi_bolus_charon_buoy | sector_the_bolus | station_expanse, station_ashcache |

The Chart button's label is `Chart` + the place's `name` from `SECTORS` (for example "Chart Wreck Cathedral"). It opens the galaxy map on `sectorId`, exactly as the expedition rumours do.

## 8. The jobs (group `line-banks`)

| Row | Board | Prio | Builds | Depends on |
|---|---|---|---|---|
| CONTENT-KILN-BANK-THROWS | ember | 15 | `src/data/kilnLines.js` with `KILN_LINES`, `kilnLinesFor` and `kilnRowMatches`; events 1 to 14; `test/kiln-lines.test.mjs` | none |
| CONTENT-KILN-BANK-SKIN | ember | 15 | events 15 to 25 | THROWS |
| CONTENT-KILN-BANK-BREATH | ember | 16 | events 26 to 33 | SKIN |
| CONTENT-KILN-BANK-ROOMS | ember | 16 | events 34 to 40 | BREATH |
| CONTENT-RUN-OVER-VERDICTS | ember | 21 | `src/data/runOverVerdicts.js`; `runOverLine` reads it; three tests move to membership | none |
| CONTENT-PIT-PA-LINES | ember | 24 | `src/data/pitLoudspeaker.js` with the 60 lines, prefixes, chimes and `pitPaLineAt` | none |
| PLAY-PIT-PA-AT-BREATH | engine | 25 | survivalAnnounce speaks one PA line per breath from round 2 | CONTENT-PIT-PA-LINES, CONTENT-ROUND-VOICE |
| CONTENT-COUNTER-LINES | ember | 20 | `src/data/counterLines.js` with the 40 counter lines | none |
| CONTENT-TOW-RADIO-LINES | ember | 23 | `src/data/towRadio.js` with the 140 lines and `towRadioLineFor` | none |
| PLAY-TOW-RADIO | engine | 24 | the traffic hail uses the tow line while the Rope holds a body | CONTENT-TOW-RADIO-LINES, PLAY-R-X-FAIR-START |
| CONTENT-BAR-RUMOURS | ember | 27 | `src/data/barRumours.js` with the 30 rows and `barRumourFor` | none |
| PLAY-BAR-RUMOUR | ui | 28 | the bar's talk list opens with that rumour and its Chart button | CONTENT-BAR-RUMOURS, PLAY-CAST-AT-BAR |

By board: ember 9, engine 2, ui 1. Each bank's data job carries its own test of the section 1 rules (word cap, banned words, no repeat within the bank), so no separate sweep job is needed.

## 9. Changes to existing rows (the lead applies these)

- **CONTENT-KILN-LINE-BANK.**
  - The one Kiln table is `KILN_LINES` in **`src/data/kilnLines.js`** (created by CONTENT-KILN-BANK-THROWS), not a new table in `src/data/barks.js`. barks.js is the faction corpus and already has eight open writers. Replace `src/data/barks.js` in this row's files with `src/data/kilnLines.js`, keep `src/systems/swarmJuice.js`, and add `dependsOn` CONTENT-KILN-BANK-ROOMS.
  - Its own rows go into `KILN_LINES` in the section 2.1 shape. These include the run's first-thrown-kill rows, `legendaryTaken`, `pitTally:firstHundred`, `foundry:shopPress:first`, the bank kill, the boss killed with its own gun, the first relic card, one hull pip, the clean round and the round won without firing. A once-a-run line is a row with `perRun: 1` and a one-line `lines`.
  - Six events it lists are already rows here, with its seed as line 0 or 1: missile returned (`seeker:returned`), redraw (`breath:redraw`), skipped card (`breath:skip`), near miss (`pilot:nearMiss`), carom (`throw:carom`) and spoil bolted (`boss:spoil`). It does not add them again.
  - `KILN_CRANE_LINE` stays where it is (`src/data/barks.js:50`, said once a run on the first crane drop, `src/systems/survivalArena.js:2423`). Row `room:crane` speaks on later drops only: the owner skips the first `foundry:craneRelease` of each run.
  - The owner speaks by rules 1 to 4 of section 2.1. That is the gates, `when`, `perRun`, at most 2 a round, 10 s apart, and the pick from the run seed plus the per-run count. It **never** draws from `state.rng`; that replaces "seeded pick from state.rng, remembered on the run". It speaks on channel `bark` and leaves the four existing words of section 2.2 (affix tell, OVERDRIVE banner, Cryo weather word, hull recovery word) where they are. It skips the first `foundry:craneRelease` of each run (below).
- **CONTENT-KILN-KIND-LINES.** Its rows go in `KILN_LINES` in `src/data/kilnLines.js`. To find the Wasp row, search that file for "That was his friend.". Replace `src/data/barks.js` in its files with `src/data/kilnLines.js`.
- **CONTENT-STATION-FACES-DATA.** Each face's `sale`, `refusal` and `short` arrays are that face's own lines, then the same kind's lines from `COUNTER_LINES[faceId]` in `src/data/counterLines.js` (CONTENT-COUNTER-LINES), when present. `counterLine` picks with `% list.length`, never `% 3` or `% 2`. Add `dependsOn` CONTENT-COUNTER-LINES. In `test/station-faces.test.mjs`, the concourse sale list is 11 long (3 + 8).
- **CONTENT-STATION-SALE-RECEIPT** and **CONTENT-STATION-COUNTER-WORDS.** Wherever their tests check membership with `STATION_FACES.<face>.sale.some(...)`, that still holds. They make no assumption that `sale` has three entries.
- **DIRECT-SWARM-META.** Kiln's thirty dares are its own. When it writes them, they go in `KILN_LINES` as rows keyed `dare:<id>`, so one table holds every Kiln line.
- **AUTHORED_DOCK_RUMORS** (`src/data/frontierRumors.js:22-45`) says "Massline her" twice (`station_ceres`, `station_smuggler`). Add those two leads to STRUCT-ONE-NAME's sweep: "Massline her" becomes "rope her".

## 10. Tradeoffs and disagreements

- **Volume against freshness.** 630 lines, but the rate rules keep each voice where it was or quieter: Kiln at two event lines a round at most, the PA at one line a breath, the tow remark at the traffic hail's existing pace. More words, not more talking.
- **Teaching against discovery.** No line here explains a mechanic. Kiln's "He's a bowling ball now." names what the pilot just did, and says nothing about what to do next.
- **Kiln in every room, her room only in the Foundry.** Event lines claim nothing ("my floor" is cut everywhere). The crane row is the only Foundry-only row, because only the Foundry has the crane.
- **The PA is a fourth voice?** It is the clerks' register in the Pit: one line, lowest priority, never in a fight. Disagreement, one line: the packet put the Foundry and the stations in one loudspeaker bank. The stations already have 96 lines (station-faces.md), so all 60 go to the Pit's three rooms.
- **Passing radio is the Rope remark.** The packet asked for ten passing lines per faction. Twelve or more already exist per faction, so these ten react to the pilot's haul. That is the moment only this game has.
- **Freshness within a run, not across an evening.** The first draft remembered every line on the Swarm profile, so nothing repeated for four runs. That would move replays: `voice:say` is hashed by behaviour-lock and a profile counter differs between two replays. The pick now reads the run seed. No line repeats inside a run, and across runs the start point moves with the seed, so a repeat across two runs is luck (one in eight for a given trick), not a pattern.
- **Board placement.** The packet put builder jobs on the ember board. Nine are. Three are not, because they edit live systems and need an engine or UI seat: PLAY-PIT-PA-AT-BREATH and PLAY-TOW-RADIO (engine), PLAY-BAR-RUMOUR (ui).
- **Kiln's 320 lines and the 40 counter lines are inert until the lead applies section 9.** The data jobs here only fill tables. CONTENT-KILN-LINE-BANK speaks Kiln's, and CONTENT-STATION-FACES-DATA reads the counter's.
- **Rumours in the talk list, not the barkeep.** The barkeep's answer chain (`src/ui/station/barContacts.js:1617-1660`) already ranks five sources. One more there would be heard rarely. The talk list is on screen at every visit.
