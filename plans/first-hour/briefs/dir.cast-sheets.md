# The cast notices what you did

> **22 December 2026.** The owner, 22 December: "Nobody really cares about these squawk things or pilot names." The fixer at Helios is just the fence on screen. The people here still give out the first shift's jobs. Do not add more talk, and keep what is here short. Station clerks have no names ([shared rules](../../../design/overhaul/world/blocks/ground.md)).

**Player gets:** the eleven people a pilot meets in the first shift sound like eleven different people, and each one, the next time they talk to you, says one dry line about the biggest thing you did since they last saw you: a relic found, a first time Wanted, a claim staked, a new hull, a death, a boss dropped in the Pit. Kessler at the scale, KAEL on the radio and Madame Kiln in the Foundry each have twelve lines per deed, so nobody repeats themselves in an evening. The two doors hear about each other: Kiln knows you found a relic, and the Helios dockmaster knows you killed her headliner.

**Files:** this brief touches no source. Its nine builder jobs (group `cast-sheets`, section 5) name their own files. Rows already on the board change as listed in section 6.

**What to check in play:** on an Adventure save, find the Filament, undock from anywhere: twenty-five seconds later KAEL says "You found one. Don't weigh it at a station." Dock at Helios and open Kessler at the bar: "Scale's fine. Scale's always fine." Undock: three seconds out the dockmaster says "Berth sensors read you twice. Stamped once." Then start a Foundry run: at the first breath Kiln says "New toy. Does it bleed?" Drop the round 5 boss, go back to Adventure and undock from Helios again: the dockmaster says "Pit broadcast on the ring screens. Everyone stopped work."

**For the lead:** the packet names `docs/worldbuilding/sheets/characters`; this job was told to write only a brief. Section 4 holds every play section as a paste-ready block. Copy each block under a new `## Play` heading at the end of the sheet named above it, and create the five new sheets section 3 names (`kael.md`, `helios-dockmaster.md`, `maren-vell.md`, `kiln.md`, `static.md`) from the yaml in each block.

## 1. The calls

**The six deeds.** One record of what the pilot has done, kept on the player profile so both doors read it. It holds six counters. Each counter only goes up.

| Deed key | Counts one when | Producer (verified) | Door |
|---|---|---|---|
| `relics` | a relic is fitted | `relic:fitted` from `grantRelic`, src/data/relics.js:60 (a new file SIM-RELIC-TABLE is landing; the cast system depends on that row) | Adventure |
| `wanted` | the pilot crosses into Wanted | `heat:changed` with `wantedCrossed === true && wanted === true`, src/systems/heat.js:1187 | Adventure |
| `claims` | a claim is staked | `claim:claimed`, src/systems/claims.js:432 | Adventure |
| `hulls` | a hull is bought | `ship:purchased` with `price > 0`, src/systems/ships.js:3018 and :3058 (a granted starting hull has price 0 and does not count) | Adventure |
| `deaths` | the pilot dies outside Swarm | `player:death` (src/systems/combat.js:984, :1169; src/systems/world.js:8159) while `liveSwarmRun(state)` (src/core/runState.js:372) is null; two deaths inside 2 s of sim time count once | Adventure |
| `pitBosses` | a Swarm boss falls | `swarm:bossDown`, src/systems/swarmJuice.js:1306 | Swarm |

**Who remembers.** Every speaker keeps a snapshot of the six counters from the last time they spoke to you, and how many of each list they have used. Adventure speakers keep it in the campaign (a new campaign is a new acquaintance; see rule 1 below). Kiln keeps hers on the shared Swarm profile record, the one both doors already write (`recordFirstHourVerb`, src/systems/survivalRecords.js:1384).

**The pick (one rule, every speaker).** When a speaker's trigger fires:

1. No snapshot yet: store the current counters, say nothing. In Adventure the campaign's first cast event (the first dock, undock, weir crossing or deed of the campaign, when `castSeen` is still empty) stores a snapshot for every Adventure person at once, before any deed of that event is counted. So in the first campaign everyone starts from zero in the opener and notices the first relic wherever they meet the pilot next; a later campaign starts everyone from the pilot's current counts. A person added by a later data row is seeded silently the first time they are asked. Kiln never has "no snapshot": her record starts at zero with the counters, so her first breath already notices anything the pilot did in Adventure.
2. Walk the priority order `relics, pitBosses, claims, hulls, wanted, deaths`. The first deed whose counter is higher than the snapshot is the notice. None higher: say nothing, change nothing.
3. The line: the speaker's list for that deed. The first time a speaker notices that deed they say line 0. After that they walk lines 1 to 11 in order from a start offset of `hash32(key, deed) % 11` (src/core/rng.js:72): `index = 1 + ((hash32(key, deed) + used - 1) % 11)`. No randomness, no repeats inside eleven.
4. After speaking, the snapshot takes all six current counters (the other deeds are let go, never queued) and that deed's used count goes up by one.

Why rare deeds first: a relic is the story and a Pit boss is the bridge between the doors; a death is the most common deed and would drown the rest. Tradeoff named: a pilot who died and found a relic on the same trip only hears about the relic. That is the right line.

**Where each person speaks.** One trigger per person. A radio line is a `comms:popup` with `category: 'personal'` so the speaker card shows the face (src/ui/speakerCard.js `castPortraitFor` admits only story, personal and late). A bar line replaces the contact's opening line at the bar for that visit.

| Cast key | Name on screen | Route | Where | Delay | Sender string |
|---|---|---|---|---|---|
| `kael` | KAEL | radio on undock | any station, Adventure | 25 s | `KAEL` |
| `static` | The Static | radio on undock, only if KAEL said nothing on this undock | any station, Adventure | 40 s | `THE STATIC` |
| `helios_dockmaster` | Abel Mott | radio on undock | `station_helios` only | 3 s | `HELIOS DOCKMASTER` |
| `kessler` | Kessler | bar opening line | `station_helios` | on dock | (bar) |
| `wex` | Wex | bar opening line | `station_helios` | on dock | (bar) |
| `maren_vell` | Maren Vell | bar opening line, via `fenceId: 'fence_maren_vell'` | `station_helios` | on dock | (bar) |
| `slate` | Slate | bar opening line | `station_forge` (Vesta Forge) | on dock | (bar) |
| `drift` | Drift | bar opening line | `station_drift` (Pallas Drift, hour 2 onward) | on dock | (bar) |
| `hale` | Hale | radio at the Gate 3 weir, a crossing filed without inspection | Tethys Junction | 3 s after `gateThree:logged` with `row.inspected !== true` and `row.outcome` one of 'clean', 'waived', 'fined' | `HALE` |
| `sula_dree` | Inspector Sula Dree | radio at the Gate 3 weir, a crossing she walked | Tethys Junction | 3 s after `gateThree:logged` with `row.inspected === true` | `Sula Dree` |
| `kiln` | Madame Kiln | radio at the first breath of a Foundry run | `swarm:roundClear` with `wave === 1`, `kilnHostsArena(state.run.arenaId)` and `!kilnSilentFor(state, 1)` (src/data/swarmJuice.js:383-393) | 2 s (after the round tally) | `KILN` |

`Sula Dree`, not `INSPECTOR DREE`: the speaker card finds faces by sender slug and `inspector` is not an honorific it strips, so only `sula_dree` reaches her portrait.

**Bar lines are chosen at the dock, by the simulation.** On `dock:docked` the cast system runs the pick for each bar person seated at that station, stores the chosen text as `pending` on their snapshot, and emits `cast:barLines`. The lane service publishes the missions root on that event even while the worker is paused at the berth (the way `mission:accepted` does, src/runtime/laneSimulationService.js:2360), so the page has the line before the pilot reaches the bar. On `dock:undocked` every `pending` is cleared. The bar screen only reads `pending`; it never picks or writes. Order at the bar (src/ui/station/screens/bar.js, the `memLine` block at :547-556): a deed or tracker line (`c.deedId || c.trackerId`) still wins, then the cast notice, then `barRegularStoryLine`, then the memory line.

**The data.** One file per person under `src/data/cast/`, one index. Each person's file:

```js
// src/data/cast/kessler.js (shape every person file follows)
export default Object.freeze({
  key: 'kessler',
  route: 'bar',                 // 'bar' | 'undock' | 'weir-clean' | 'weir-held' | 'breath'
  stationId: 'station_helios',  // bar: the seat; undock: the only station whose undock wakes them (null = any)
  fenceId: null,                // bar people who sit as a fence contact (Maren Vell only)
  sender: null,                 // radio routes only: the exact comms sender string from the table above
  delayS: 0,                    // seconds of sim time after the trigger
  yieldsTo: null,               // 'kael' for the Static only
  notices: Object.freeze({
    relics: Object.freeze([/* 12 lines, line 0 first */]),
    wanted: Object.freeze([/* 12 */]),
    claims: Object.freeze([/* 12 */]),
    hulls: Object.freeze([/* 12 */]),
    deaths: Object.freeze([/* 12 */]),
    pitBosses: Object.freeze([/* 12 */]),
  }),
});
```

`src/data/cast/index.js` exports `CAST_DEED_KEYS = ['relics', 'wanted', 'claims', 'hulls', 'deaths', 'pitBosses']`, `CAST_NOTICE_PRIORITY = ['relics', 'pitBosses', 'claims', 'hulls', 'wanted', 'deaths']`, `CAST` (frozen object keyed by cast key) and `CAST_BY_FENCE` (frozen map from fenceId to the person). No name, call sign, wants or portrait fields at runtime: nothing reads them. They live in the sheets.

**The save rows** (src/data/firstHourProfileKeys.js, additive, no migration, no version bump):

| Key | Store | Default | Read by |
|---|---|---|---|
| `pilotDeeds` | `crucible_meta` | `{ relics: 0, wanted: 0, claims: 0, hulls: 0, deaths: 0, pitBosses: 0 }` | every speaker |
| `kilnSeen` | `crucible_meta` | `{ deeds: { six keys: 0 }, used: { six keys: 0 } }` | Kiln |
| `castSeen` | `mission_save`, `saveOnly: true` | `{}` (open map: cast key to `{ deeds, used, pending? }`) | every Adventure speaker and the bar |

`castSeen` is `saveOnly`: which line a person says is presentation, never gameplay, so the replay hash ignores it.

**Writing the cross-door rows from the simulation** follows the one live precedent, `recordFirstHourVerb` (src/systems/survivalRecords.js:1384-1389): `const profile = loadCrucibleMeta(); profile.pilotDeeds[deed] += 1; return saveCrucibleMeta(profile);`. It is called from simulation systems in both doors already (`bindFirstHourVerbs`, :1392). Not the page's settings record: `laneWriteSetting` carries page to worker only, so the simulation cannot write `state.settings`. When two profile copies merge (`mergeCrucibleProfiles`, src/systems/survivalRecords.js:1609, its first-hour counter block at :1729-1738), `pilotDeeds` keeps the higher count per key exactly like `verbsDone`; `kilnSeen` rides the existing unknown-key passthrough.

**What this does not do.** No new currency, no screen, no popup of its own, no line for an ordinary kill or fine (the deeds are the six the packet named; a fine is part of Wanted). One line per trigger, through the same comms owner every other radio line uses, so STRUCT-ONE-VOICE ranks it like any radio line.

## 2. KAEL, reconciled

Three sources disagree. The code (src/data/narrative.js:34, :45-48) says KAEL is a he, owes the pilot "six months in the colony", and kept the Tessera in a berth nobody would rent. PROTAGONIST.md says a woman at a station's secondary dock gave Wren the ship after a prison escape and four frozen years. The relic canon (dir.relic-sites.md section 1) says the pilot is a parolee, KAEL was paid a berth retainer to hold the ship, and "They never look down." old-crew.md lists Torren's crew of five and asks that they not be resurrected without a reason.

**The call.** KAEL is Dak, the muscle of Torren's crew. KAEL was his call sign on Torren's roster.

- The night Torren was shot in a bar, Dak put the shooter in the infirmary. When the Concord sweep picked up the pilot eleven days later, the assault went into the pilot's file with the vault job, and the pilot never gave Dak's name. Those were the extra six months: the debt. Dak got exile from Concord space instead of a cell, which is the thing he won't discuss.
- An exile cannot sign a Concord berth or set foot at Helios. That is why KAEL is only ever a voice on the radio in the first hour, and why the Book 3 meeting is at the Ceres Refinery bar (`station_ceres`, a Drift Miners Collective station, outside Concord law).
- The berth was signed by a woman who ran cargo out of Helios's secondary dock and owed Dak a favour. That is PROTAGONIST.md's woman. She signed; Dak paid.
- Somebody paid Dak too: REF 44-C's berth retainer. He took it and did not ask (relic 7's line, already written: "They paid me to keep the berth. I didn't ask what for."). He paid his debt with a ship he was paid to keep. He has never told the pilot.
- "Don't ask what happened to the last crew" means the Tessera's 7741 crew. It also means Torren's crew. KAEL means both.

PROTAGONIST.md's escape and four frozen years are history, not the game: the game's pilot is a parolee (relic canon). Keep the prose; the sheet records the game's version.

**Lines already owned elsewhere, reused verbatim:** "She's yours. Don't ask what happened to the last crew." (cold start, narrative.js:46); "It's not heavy. It's just not yours." (PLAY-DROPPED-POD); "You found one. Don't weigh it at a station." (this brief, KAEL relics line 0); "They never look down." (this brief, KAEL relics line 1); "They paid me to keep the berth. I didn't ask what for." (relic 7, DIRECT-RELIC-CANON).

**Book 3, the Ceres Refinery bar** (CONTENT-PEOPLE-RETURN builds the meeting; these are its three lines, in order): "Five crew. Boarded at Waypoint 9. The ship came home." / "They hauled for the Quiet. Nobody tells you that." / "I held her berth fourteen months. Nobody asked why."

## 3. Who they are, at a glance

| Cast key | Person | Sheet | Wants from the pilot | Call sign | Portrait |
|---|---|---|---|---|---|
| `kael` | KAEL (Dak) | NEW `kael.md` | never to ask who paid for the berth | KAEL | NEW `portrait_kael.jpg` |
| `kessler` | Kessler | `kessler.md` | your freight on his scale, weighed once, never twice | SCALE FOUR | existing |
| `wex` | Wex | `wex.md` (fenced; the play section is canon from today) | every ticket closed, throughput up | BAY SEVEN | existing |
| `hale` | Hale | `hale.md` | a manifest that matches the scale | GATE THREE DESK | existing |
| `sula_dree` | Inspector Sula Dree | `dree.md` (fenced; the play section is canon from today) | one honest file with your name on it | WALKER | existing |
| `drift` | Drift | `drift.md` | your ore, at his rate, small losses unasked | LEDGER | existing |
| `slate` | Slate | `slate.md` | your hull back on his bench, so he can learn where it breaks | SECOND PASS | existing |
| `helios_dockmaster` | Abel Mott, Helios dockmaster | NEW `helios-dockmaster.md` | the berth fee, and the dead rock off his books | BERTH ONE | NEW `portrait_helios_dockmaster.jpg` |
| `maren_vell` | Maren Vell, the Quiet's fixer at the Helios bar | NEW `maren-vell.md` | sealed freight moved, no questions asked | NOBODY | NEW `portrait_maren_vell.jpg` |
| `kiln` | Madame Kiln | NEW `kiln.md` | you back on her floor, losing the deposit | THE HOUSE | NEW `portrait_kiln.jpg` |
| `static` | The Static (Lane Nine's voice) | NEW `static.md` | a pilot worth roasting on air | LANE NINE | NEW `portrait_static.jpg` |

Where the code and a sheet disagree, the code's place wins for the game and the sheet records it: Kessler's Scale 4 is on Helios's freight deck (code: `station_helios`), not Tycho Relay; Slate's yard is the Forge Foundry at Vesta Forge (code: `station_forge`), not the Pit; Dree keeps her bar seat at `station_dione_customs` and speaks at Gate 3 only on the radio, when she walks a held hull. Drift sits at Drift Market in Pallas Drift, a tier 2 sector: he is met from hour 2, not in the first shift, and his lines are ready for then.

**Line rules, every person.** Ten words or fewer (Kiln eight). Never explain the game, never give an instruction a player could mistake for a mechanic. Never: thanks, congratulations, "successfully", "Select", "Mission complete", capitals for shouting, internal ids, units in a fight. Glossary words only: the Rope, relic, round, Scrap (Swarm) and credits (Adventure), the Pit, the Foundry, Wanted, claim, yard. Line 0 of each list is said the first time that person notices that deed; lines 1 to 11 are for the second time onward, so they never say "first".

**Voices, so a reader can tell them apart with the names covered.**

| Person | Grammar | Never |
|---|---|---|
| KAEL | a friend who owes you; short sentences, contractions, Torren and the old crew in his mouth | "I'm sorry." |
| Kessler | the same formula every time: a number or a weight, then "Scale's fine." or a shrug | a weight he did not read off the scale |
| Wex | cheerful, everything is a ticket, throughput is weather | "That's my fault." |
| Hale | no contractions, ever; the regulation, the initials, the department | "I'll let it slide." |
| Dree | precise and kind; the file and the person both; she reads twice | "Off the record." |
| Drift | flat ledger; every loss has a column | the word "interest" |
| Slate | shipyard shorthand; seams, ribs, where it breaks | "It's done right." |
| Abel Mott | never looks up; chits, clamps, berths, fees | "Welcome to Helios." |
| Maren Vell | fragments; two to five words; "Seen." | a client's name |
| Kiln | eight words; dry promoter; money and the floor | "Well done." |
| The Static | pirate radio roast about "somebody", "a certain rope", the 7741 ship; never addresses the pilot by name | "Concord confirms." |

## 4. The play sections

Each block below is one person's play section, ready to paste into the sheet named in its heading, and the exact lines a builder copies into `src/data/cast/<key>.js`. Copy lines byte for byte, in order: the number before each line is its index in the list.

### KAEL · `kael` · NEW sheet `docs/worldbuilding/sheets/characters/kael.md`

```yaml
id: npc_kael
name: KAEL (Dak, Torren's crew)
role: the friend who handed over the Tessera; a voice on the radio
station_sector: none in Concord space (exiled); met in person at the Ceres Refinery bar in Book 3
faction: unaffiliated
voice_register: working — a friend who owes you; short, warm, guilty
the_tell: "Says Torren's name when he means his own."
private_motive: |
  Square the six months. He paid the debt with a ship he was paid to keep, and he
  believes that if the pilot never asks who paid for the berth, the debt is paid twice.
what_they_do_not_know: |
  That the retainer made the pilot a dowsing rod, and the 7741 crew were the last rods.
  He thinks he sold a berth. He sold a person.
canon_refs:
  - ../../story/PROTAGONIST.md#the-twelve-years-after
  - old-crew.md
  - ../../../plans/first-hour/briefs/dir.relic-sites.md#1-the-answer-one-page
appears_in_chapters: [B0, B3]
```

- **Wants from the pilot:** never to ask who paid for the berth.
- **Call sign:** KAEL.
- **Portrait:** Dak at fifty-one, shaved head, nose broken and set twice, a Concord exile barcode burned into the back of the right hand held close to the lens, caught on a cracked handset camera in a Ceres refinery bunkroom under one sodium lamp.
- **Never says:** "I'm sorry."
- **Speaks:** the radio, 25 s after any undock in Adventure.

```text
relics
00 You found one. Don't weigh it at a station.
01 They never look down.
02 Keep it off the scale. Keep it off the radio.
03 Another one. The ship's getting heavy in the right places.
04 Don't tell me where. I sleep better.
05 Torren would've sold it. Don't be Torren.
06 It pulls, right? Like it's homesick.
07 That's two of us who know. Make it one.
08 Wrap it in lead and lie about it.
09 You're collecting. They notice collectors.
10 Put it under the cargo. Scales are lazy.
11 Every piece you find, somebody's missing one.
wanted
00 Wanted already? Took me a year.
01 Concord's got your picture. It's a bad picture.
02 Posters never get the eyes right. Yours look guilty.
03 You did six months for me. Don't do six more.
04 After the first time it's weather.
05 Rocks don't testify. Patrols do. Badly.
06 Heard the patrols say your name. Say it wrong, too.
07 They'll fine you before they shoot you. Usually.
08 I've been Wanted in four systems. It's mostly paperwork.
09 Keep it quiet near Helios. I can't come in.
10 Dak would've hit someone. You're doing better than Dak.
11 Still in the club. Dues are still terrible.
claims
00 A rock with your name on it. Look at you.
01 Owning things. That's how they get you.
02 Torren had a claim once. Kept a chair on it.
03 Nobody's going to take it. Somebody's going to try.
04 Used to sleep in vents. Now you own a rock.
05 Paper says it's yours. Paper said a lot of things.
06 Don't name it after me.
07 Rocks don't owe anybody. Best kind of partner.
08 Send me a picture. Of the rock. Not you.
09 Six months in the colony and now you're landed gentry.
10 Raiders can smell a new claim. So can I.
11 Build something ugly that works. That's all a yard is.
hulls
00 New hull? Somebody's moving up.
01 Did you strip the old one first? Always strip it.
02 Bigger ship, bigger berth fees. Welcome to it.
03 Bet she swings different on the Rope.
04 Don't get attached. I got attached once.
05 Looks fast. Looks expensive to fix.
06 Find where she rattles. Every ship rattles somewhere.
07 She's got no ghosts yet. Give it a week.
08 You trade up and I'm still on a bunk.
09 Paint over the registry. No. Don't. Forget I said that.
10 Heard the yard talking. They like the hull. Not you.
11 Every ship I owned ended up somebody's scrap.
deaths
00 They said your ship went dark. I held my breath.
01 You came back. Do that every time.
02 Dying's expensive. Ask me how I know.
03 Somebody pulled you out. Buy them a drink.
04 I don't have enough friends left to lose one.
05 Last crew on that ship didn't come back. You did.
06 Heard it on three channels. Nobody said your name right.
07 Don't make me identify anybody. I'm bad at faces.
08 Next time you die, call me first.
09 Torren died once. It took. Be better than Torren.
10 Patched up? Good. You sound terrible on the radio.
11 Heard you hit the hard thing. The hard thing won.
pitBosses
00 Saw the Pit tape. Kiln didn't even blink.
01 Still fighting in the Pit? On purpose?
02 Kiln pays in noise and bruises. Still. Nice.
03 Heard a big one went down in the Foundry. Yours?
04 Somebody's betting on you in the Pit. Not me. Yet.
05 Pit money's fast money. Fast goes both ways.
06 I fought in a pit once. Different pit. Same noise.
07 You dropped the big one. I heard a bar cheer.
08 Kiln never says well done. Take that as well done.
09 Pit fighters retire rich or retire. Pick one.
10 You threw its own junk at it. I love that.
11 Bring some of that back out here.
```

### Kessler · `kessler` · sheet `docs/worldbuilding/sheets/characters/kessler.md`

- **Wants from the pilot:** your freight on his scale, weighed once, never twice.
- **Call sign:** SCALE FOUR.
- **Portrait:** existing `portrait_kessler.jpg` stays: orange scale coat, the daughter's braided cord on his chest, his thumb and the seal reader intruding into a grimy compliance-camera frame.
- **Never says:** a weight he did not read off the scale.
- **Speaks:** at the Helios bar, Scale 4 on the freight deck (`station_helios`).

```text
relics
00 Scale's fine. Scale's always fine.
01 You weigh different. Don't come to Scale 4 like that.
02 Thumb twice on the seal. Yours too, today.
03 Whatever it is, it's not on my manifest.
04 Hull reads heavy. I logged it as paint.
05 I don't weigh ships. I weigh what's in them. Mostly.
06 The needle moved when you docked. Needles don't move.
07 Twelve-four reads twelve-four. You read wrong.
08 Keep it in the hold. My scale gets ideas.
09 Nineteen years on this scale. Never this.
10 I wrote down nothing. Thumb twice. Done.
11 Heavy's not a crime. Heavy and quiet is.
wanted
00 Your name's on a list. Lists weigh nothing. Scale's fine.
01 Wanted doesn't change your tonnage. Get on.
02 Patrol asked about you. I weighed the patrol.
03 Concord fines by the tonne now. You're light. Good.
04 I don't see faces. I see numbers.
05 Wanted pilots pay the same rate. Plus a little.
06 You came in hot. Scale doesn't care. I might.
07 Keep the law off my deck. It's a small deck.
08 Hale's going to love you. He loves everyone equally.
09 They'll weigh you at Gate 3 twice now.
10 My daughter asks why pilots run. I say weight.
11 Logged you as late, not Wanted. Same thing here.
claims
00 A claim. Now you're a supplier. Suppliers get skimmed.
01 Ore from your rock comes through Scale 4. Remember that.
02 Rocks are honest. People who weigh rocks aren't.
03 New rock, new load. I weigh it fair. Once.
04 Owners pay the scale fee. Welcome to owners.
05 I'll know what your rock makes before you do.
06 Every claim's short in its first month. Every one.
07 Moisture loss. You'll hear that a lot now.
08 Bring it wet, I weigh it wet. Your call.
09 A yard. Nice. My daughter wants a yard.
10 Your rock, my scale. We'll get along.
11 Drift buys ore too. Drift rounds down.
hulls
00 New hull. Empty weight's wrong on the papers. Always is.
01 Bigger hold. Bigger number. Scale's fine with it.
02 I'll need her dry weight. I'll guess.
03 Registry says one tonne lighter. Registry lies.
04 That one's been through Scale 4 before. Different name.
05 Nice hull. Somebody's insurance paid for that.
06 You'll haul more. I'll weigh more. Everyone's happy.
07 Thumb on the seal. New ship, same thumb.
08 Heavy hulls skim easier. I'm just saying numbers.
09 Bring her round the back. Scale 4's the honest one.
10 New ship smell. That's coolant. Get it checked.
11 Logged. Hull, one. Pilot, same as before.
deaths
00 Thought I'd be weighing what was left of you.
01 You came back light. Lost some cargo. Lost some nerve?
02 Recovery bill came through Scale 4. I didn't skim it.
03 Dead pilots don't pay the scale fee. Stay alive.
04 Scale's fine. You look terrible.
05 I logged you as delayed. Delayed's cheaper than dead.
06 Last pilot who died twice stopped coming in.
07 My daughter drew you. You had more hull.
08 Insurance asked me your weight. I said average.
09 You're back. Your cargo's on a list somewhere.
10 Nobody weighs the dead here. That's Pit business.
11 Same thumb, same seal. Different pilot? No. Same.
pitBosses
00 Pit tape's on the bar screen. You, throwing scrap.
01 Kiln pays in Scrap. I pay in credits. Choose.
02 They say you dropped a big one in the Foundry.
03 Pit fighters come back heavier. Must be the ego.
04 Heard the crowd from here. Helios doesn't cheer.
05 My daughter bet on you. She's nine. She won.
06 Boss went down in the Pit. Tonnage of it? Unrecorded.
07 You fight for Kiln, you haul for me. Busy.
08 Nobody weighs what you kill in there. Shame.
09 Foundry's got a scale too. Nobody reads it.
10 Big one down. Scale's fine. Everything's fine.
11 Whatever Kiln pays, it's not enough. It never is.
```

### Wex · `wex` · sheet `docs/worldbuilding/sheets/characters/wex.md`

- **Wants from the pilot:** every ticket closed, throughput up.
- **Call sign:** BAY SEVEN.
- **Portrait:** existing `portrait_wex.jpg` stays: an old man behind the depot cage, install-pending tags clipped down his jacket, files stacked to the wire. His cheer is in the words, not the face.
- **Never says:** "That's my fault."
- **Speaks:** at the Helios bar (`station_helios`). His greeting seed, "Bay 7. Don't scratch it. It's already scratched.", is his first new-hull line.

```text
relics
00 Funny ticket on your ship. Filed it. Closed it.
01 Shelf in Bay 7 hums now. Filed a hum ticket.
02 Whatever you're carrying, it's not in my system. Love that.
03 Your hold reads weird. Weird is a category. Filed.
04 Bay 7 has a shelf for that. Install pending.
05 Nineteen years, I've seen everything. Not that.
06 Smells like machine oil. I'll ticket the smell.
07 Don't leave it here. Things left here stay forever.
08 Strange cargo, strange paperwork. My favourite kind.
09 Status received. Install pending. Action none. Perfect.
10 It made my clipboard heavier. Is that normal?
11 Your ticket's in the big drawer now. Prestigious drawer.
wanted
00 Wanted pilots get a red tag. Yours is lovely.
01 Patrol filed a request for your berth log. Processing!
02 Processing times for Wanted pilots: generous. Very generous.
03 I don't do law. I do throughput.
04 Your berth stays yours. Bay 7 doesn't judge.
05 Wanted, unwanted, it's all inventory to me.
06 Concord wants your manifests. I lost them. Efficiently.
07 Flagged pilots move faster. I respect the throughput.
08 New tag on your file. Red. Pops nicely.
09 I filed you under pending. Pending lasts years.
10 Somebody asked where you were. Bay 7, I said. Eventually.
11 Wanted's just a status. Statuses change. Mine never do.
claims
00 A claim! Inventory with a view.
01 Your rock's output routes through Bay 7. Lucky rock.
02 Owners get a priority lane. It's the same lane.
03 Ore in, ticket out. Best rhythm there is.
04 I made your claim a folder. Lovely thick folder.
05 Raiders are just unscheduled pickups.
06 Your yard's on my board now. Green light.
07 Every rock needs a depot. You've got me.
08 I ticketed your rock. It's officially a rock.
09 Throughput's up four percent. That's you, that is.
10 Another rock, another slip. I'll frame this one.
11 A yard. Bay 7 thinks that's beautiful.
hulls
00 Bay 7. Don't scratch it. It's already scratched.
01 New hull! New berth tag! Wonderful day for tags.
02 She's longer than the slot. We'll file a slot.
03 Lovely lines. Terrible clearance. I'll manage.
04 Old hull's in the system forever. Nothing leaves.
05 Bigger ship, bigger shelf. I have shelves.
06 I'll need two forms. I've already filled them.
07 Docking clamps hate her. Clamps hate everyone.
08 New registry, same pilot. Throughput doesn't care.
09 Ooh. Bay 7 hasn't seen one of those.
10 You traded up. I filed the old one under memories.
11 Parked her crooked. Filed it as straight.
deaths
00 Your berth was flagged vacant. I unflagged it.
01 Rescue tug filed you as freight. Fixed it. Mostly.
02 Death certificate pending. I'll leave it pending.
03 Back from the dead! Paperwork says otherwise. Paperwork's wrong.
04 Lost a pilot, found a pilot. Net zero. Lovely.
05 Your locker almost got reassigned. I'm fast, though.
06 I closed your ticket. Then I opened it again.
07 Recovery fees came through. I sorted them alphabetically.
08 You died. Bay 7 didn't. Bay 7 never does.
09 They towed you in at shift change. Rude timing.
10 Welcome back. Your parking's paid through Thursday.
11 Status deceased. Crossed out. Status back. Initialled.
pitBosses
00 Pit result came over the board. Big throughput, that.
01 You took down a boss? I filed a celebratory ticket.
02 Kiln's crowd moves faster than my queue.
03 Scrap from the Pit doesn't route through me. Shame.
04 The bar was loud. I filed a noise ticket. Closed.
05 Boss down! That's a lot of salvage nobody tickets.
06 Foundry wreckage goes where? Nobody files it. Fascinating.
07 You're on the Pit board now. Lovely font.
08 Big kill. Big cleanup. Somebody's busy tonight.
09 Kiln's people never fill in forms. Never.
10 I watched the tape twice. Logged it as training.
11 Somebody should depot that Foundry. I volunteer.
```

### Hale · `hale` · sheet `docs/worldbuilding/sheets/characters/hale.md`

- **Wants from the pilot:** a manifest that matches the scale.
- **Call sign:** GATE THREE DESK.
- **Portrait:** existing `portrait_hale.jpg` stays: plain regulation workwear, careful grooming, face-on through a clean Concord compliance scanner. No outlaw coding.
- **Never says:** "I'll let it slide." Hale never uses a contraction, in any line.
- **Speaks:** the radio at the Gate 3 weir, 3 s after a crossing filed without inspection.

```text
relics
00 Scale reads over. Manifest reads clean. I initial both.
01 Undeclared mass is not my concern. Declared mass is.
02 The hold is another department. I do not visit departments.
03 Your ship weighs more than your ship. Noted.
04 I do not open holds. I read numbers.
05 The difference is recorded. The difference is not explained.
06 A second fine applies. It applied last time also.
07 The regulation does not ask what it is.
08 Weight logged. Origin field blank. That is permitted.
09 I have initialled this entry. Both copies.
10 Seventeen years. The scale has never been wrong.
11 Mass in excess of papers. Filed in the drawer.
wanted
00 Your status has changed. The fine has not.
01 Wanted pilots cross the same ring at the same rate.
02 I am not the police. I am the scale.
03 Your file has another page now.
04 A warrant does not alter tonnage.
05 The patrol requested your weight. I have provided it.
06 Flight from enforcement is a separate form.
07 Status noted. Crossing logged. The ring is indifferent.
08 I do not judge. The regulation does.
09 Your name was read aloud today. Correctly.
10 Wanted is a category. Categories have fees.
11 The fine is the same. The tone is not.
claims
00 A claim is registered under your name. Declarations follow.
01 Owners declare monthly. The form is long.
02 Declared ore is ore. Undeclared ore is a fine.
03 Your yard now appears in my ledger.
04 Property changes the scale. It does not change the regulation.
05 I have added a line for your claim.
06 Ore crossing this ring will be weighed. All of it.
07 Ownership is a privilege. It is also a filing.
08 Your claim was stamped elsewhere. I countersigned.
09 The rock is lawful. What it ships may not be.
10 You have become a supplier. Suppliers are inspected.
11 A claim is noted. My opinion is not recorded.
hulls
00 New hull. New baseline. The old one is archived.
01 Your registered mass has changed. The fine table has not.
02 The scale required a new tare. It has one.
03 Hull change recorded. The prior hull remains on file.
04 A larger hull carries larger declarations.
05 The registry and the scale disagree. I record both.
06 This hull was last weighed under another name.
07 New ship. Same pilot. Same file.
08 Your tonnage has increased. So has your page count.
09 I do not admire ships. I weigh them.
10 Dry mass declared. Wet mass observed. Both initialled.
11 Hull exchange is lawful. It is also paperwork.
deaths
00 Your last crossing had no return. Until now.
01 A recovery was filed. Your file remains open.
02 Deceased pilots leave the queue. You were restored.
03 Your cargo did not survive. The fine did.
04 The incident is recorded. The cause field is blank.
05 Death is not an exemption.
06 I initialled your recovery. Both entries.
07 Your weight is lower. The record explains it.
08 The ring logged you twice. Once was in a tug.
09 Survival is not my department. Weight is.
10 Your fines were suspended for the interval. They resume.
11 Welcome is not a word I file.
pitBosses
00 Pit results are not customs matters. I was informed anyway.
01 The Pit does not declare its mass. It should.
02 I am told you destroyed something large. It was undeclared.
03 Pit salvage crossing this ring will be weighed.
04 The Foundry operates outside the regulation. For now.
05 Your name appeared on a broadcast. I did not watch.
06 Violence for an audience is licensed. Barely.
07 Madame Kiln has never filed a manifest.
08 A large mass was reduced to small masses. Noted.
09 Your reputation has a weight. I cannot read it.
10 The broadcast was loud. The regulation is quiet.
11 Pit winnings are income. Income is declared.
```

### Inspector Sula Dree · `sula_dree` · sheet `docs/worldbuilding/sheets/characters/dree.md`

- **Wants from the pilot:** one honest file with your name on it.
- **Call sign:** WALKER (she walks the hulls Hale holds).
- **Portrait:** existing `portrait_sula_dree.jpg` stays.
- **Never says:** "Off the record."
- **Speaks:** the radio at the Gate 3 weir, 3 s after a crossing she walked. Her bar seat stays at `station_dione_customs`. She processed the pilot's arrest nine years ago (dree.md), which is her first Wanted line.

```text
relics
00 I walked your hull. Something inside it walks back.
01 Your file says freight. My hands say otherwise.
02 I read it twice. It weighs wrong both times.
03 Whatever it is, the manual has no page.
04 I won't write what I can't name.
05 The scanner flinched. Scanners don't flinch.
06 I've seen this weight before. In a sealed file.
07 Keep it covered. Not for me. For them.
08 It's warm. Cargo isn't warm.
09 The file believes you. I'm still reading.
10 I logged the hull, not what's in it.
11 Hale initialled it. I'm the one who looked.
wanted
00 I processed you once. I hoped once was the end.
01 Your file came back. Thicker.
02 The warrant reads like someone wrote it fast.
03 Wanted means I hold you longer. I'm sorry.
04 The warrant is correct. I checked. I wanted it wrong.
05 I believe the file. I'd like to believe you.
06 The patrol asked how you seemed. I said tired.
07 Every warrant has a person under it. Usually.
08 Your name on the board. Spelled right, at least.
09 I'll walk your hull slowly. Slowly is a kindness.
10 The file doesn't know you. Neither do I. Yet.
11 You're making my job very simple. I hate that.
claims
00 You own something now. Owners get careful.
01 A claim is a promise to the file. Keep it.
02 I saw the stamp. Clean work. Unusual.
03 Ore from a claim has a home address. Good.
04 People with rocks run less. I hope.
05 Your yard's in the ledger. I read the entry.
06 Another thing of yours that stays put.
07 I grew up on a claim. Keep the light on.
08 Property makes people honest. Or careful liars.
09 I'll weigh your ore like anybody's. Fairly.
10 A rock doesn't lie. People who ship it might.
11 Your file has another address now.
hulls
00 New hull. Let me read her before I read you.
01 She's clean. Cleaner than her papers.
02 I walked her twice. She's honest metal.
03 Bigger hold. Bigger temptation. I'll be watching.
04 The old hull's file is closed. Mostly.
05 Good ship. Don't make me hold her.
06 Her registry was rewritten neatly. I noticed the neatness.
07 New ship, same hands on the stick.
08 She weighs what she says. For now.
09 Someone built her carefully. Fly her carefully.
10 New hulls are easy to read. Give it a month.
11 I logged her. I liked logging her.
deaths
00 Recovery list had your name. I read it twice.
01 You came back. The file doesn't always.
02 I'm glad. That's not procedure. I'm glad anyway.
03 The cause was filed as pilot error. Was it?
04 Your cargo was lost. Your fines were not.
05 People don't come back from the lane often.
06 I kept your file open. Out of habit.
07 They towed you past my ring. I looked.
08 I'd rather walk your hull than tow it.
09 Dying is not in your file. Coming back is.
10 I'd rather fine you than bury you.
11 Again. The file is running out of space.
pitBosses
00 The Pit was on the bar screen. You looked happy.
01 You fight for an audience now. I prefer the lane.
02 Kiln's floor isn't my gate. Lucky for Kiln.
03 Something big died in the Foundry. Your hands, I'm told.
04 Pit kills don't go in your file. Odd.
05 You're good at breaking things. I noticed.
06 Somebody bet my shift's wages on you. You won.
07 The Pit makes heroes fast. And bills faster.
08 I don't watch the Pit. I watched it once.
09 Big kill. Bigger story. The file stays small.
10 I hope Kiln paid you properly. She rarely does.
11 Throwing their own weapons back. That's almost lawful.
```

Dree's "I'm sorry." (wanted 03) is hers, not KAEL's: KAEL is the one who never says it.

### Drift · `drift` · sheet `docs/worldbuilding/sheets/characters/drift.md`

- **Wants from the pilot:** your ore, at his rate, the small losses unasked.
- **Call sign:** LEDGER.
- **Portrait:** existing `portrait_drift.jpg` stays: breathing strip, ink-stained fingers, old cardigan, shot from above by a Meridian document camera.
- **Never says:** the word "interest".
- **Speaks:** at the Drift Market bar (`station_drift`, Pallas Drift). Met from hour 2.

```text
relics
00 Your ore reads heavy. I logged it as moisture.
01 Something in your hold shifts the decimals.
02 I round that kind of weight down. Habit.
03 The ledger won't balance with you near it.
04 Moisture loss covers most things. Not that.
05 I wrote a figure. Then I wrote a smaller one.
06 Whatever it is, it isn't ore. Don't sell it here.
07 The decimals can wait. That can't.
08 Sixteen years. Never seen a page refuse ink.
09 Your manifest and my page disagree. My page wins.
10 Shipping loss. Everything's shipping loss eventually.
11 I don't buy what I can't round.
wanted
00 Wanted pilots sell cheaper. Not personal. Arithmetic.
01 Your name's on the list. Your ore isn't.
02 I don't ask who sells it. I ask how wet.
03 A fine is just a loss with a stamp.
04 Wanted. Fine. Your tonnage still counts.
05 The exchange doesn't audit pilots under a tonne.
06 Patrol came asking. I showed them the decimals.
07 Price drops ten points for trouble. Standard.
08 I'll pay you. Slower than usual.
09 Everybody's Wanted for something. I'm wanted for figures.
10 Trouble's a cost of doing business. I log it.
11 You're a risk line now. I have a column.
claims
00 A claim. You'll learn about moisture loss now.
01 New rock, new ore. I'll weigh it gently.
02 Owners always think the scale's against them. It is.
03 Bring me raw. Refined pays more somewhere else.
04 Every new claim runs short. The ledger knows.
05 Your yard has a column now. Narrow one.
06 I'll buy whatever it makes. At my rate.
07 Rocks don't negotiate. I appreciate rocks.
08 The vein pays the man who weighs it.
09 Sign here. Then here. Then I round.
10 Good claim. Wet ore. I can tell from here.
11 You own the rock. I own the decimals.
hulls
00 Bigger hold. More ore. More loss. Proportionally.
01 New hull. New tare. I'll estimate.
02 She'll carry more than she says. They all do.
03 Your hull changed. My rate didn't.
04 Nice ship. Paid for in ore, I hope.
05 The ledger likes big holds. Big rounding.
06 I logged her empty weight. Roughly.
07 More cargo, more trips past my desk.
08 That hull came through here before. Lighter.
09 Fine ship. The decimals will love her.
10 Upgrade logged. Pension unchanged.
11 You trade up. I trade sideways.
deaths
00 Your last load never arrived. I logged it as loss.
01 Lost cargo is just ore that went elsewhere.
02 I had you down as a write-off. Revised.
03 Dead pilots' accounts settle slowly. Lucky you didn't.
04 Your balance survived. That's something.
05 The ledger had a line through you. Erased.
06 I don't mourn. I reconcile.
07 Shipping loss, pilot loss. Same column, different ink.
08 You're back. Your ore isn't.
09 Recovery fee came out of your account. Rounded up.
10 Sixteen years, three pilots came back. You're four.
11 Welcome back. The figures missed you. Slightly.
pitBosses
00 Pit money doesn't come through my ledger. Pity.
01 You broke something big for Kiln. Was it insured?
02 Pit salvage. Wet, I'd guess.
03 Kiln pays Scrap. Scrap doesn't round. I hate that.
04 Big win in the Pit. Your ore's still wet.
05 They say you're dangerous now. Danger has no column.
06 Foundry scrap is unweighed. Criminal, really.
07 Somebody won a bet on you. I don't bet.
08 I heard the crowd on the radio. Loud ledger.
09 A boss down. Its mass, unrecorded. Wasteful.
10 Heroes still sell ore at the posted rate.
11 You fight like someone without a pension.
```

### Slate · `slate` · sheet `docs/worldbuilding/sheets/characters/slate.md`

- **Wants from the pilot:** your hull back on his bench, so he can learn where it breaks.
- **Call sign:** SECOND PASS.
- **Portrait:** existing `portrait_slate.jpg` stays: welding hood up, old burn graft, arc bloom in a service camera.
- **Never says:** "It's done right."
- **Speaks:** at the Forge Foundry bar (`station_forge`, Vesta Forge), Book 3's yard.

```text
relics
00 Hull's pulling funny at the frame. Something aboard's heavy.
01 Your seams lean toward the hold. Seams don't lean.
02 Whatever's in there, my torch won't go near it.
03 This'll hold till the next gate. Maybe not that.
04 Frame's stressed in a shape I don't know.
05 Felt it through the clamp. Like a second ship.
06 I weld metal. That's not metal.
07 Weld held. Your cargo's doing the bending.
08 She's nose-heavy now. Ships hate weight in the nose.
09 I wrote down where she'll break now. New spot.
10 Old ship never had a hum. She does now.
11 Bring that near my bench again, I charge double.
wanted
00 Wanted hulls come in shot. Good for business.
01 Patrol scorch on your quarter. Fresh. I'll buff it.
02 Running ships break in the same three places.
03 I patch outlaws same as lawmen. Same seams.
04 Law's after you. Your welds aren't.
05 Filed your serials off? No. Should I?
06 Fast ships crack at the struts. Keep running, see.
07 Wanted means you come back more. I like regulars.
08 Hold still. Easier to weld a nervous pilot.
09 Concord rounds go in clean. Come out messy.
10 You've got a price now. Your hull's cheaper.
11 I don't ask. The burn marks tell me.
claims
00 Claim needs a mount. I do mounts. Cheap. Fast.
01 Rock with your name. Weld your name on it.
02 Yards break in the joints. Bring me the joints.
03 A new machine on a rock always shakes loose.
04 I'll put a lip on your dock. It'll hold.
05 Raids hit the clamps first. Always the clamps.
06 Own a rock, own its cracks.
07 My cousin had a claim. The rock won.
08 Good rock. Bad welds out there. Not mine.
09 Owners pay up front. I learned that once.
10 Your yard'll need a welder. Just saying.
11 That rock's going to hold. Probably.
hulls
00 New hull. I'll find where she breaks. Always do.
01 Factory welds. Pretty. Wrong. Second pass, half price.
02 She's got a soft rib. Port side. Third one.
03 This'll hold till the next gate. Then we'll talk.
04 Beautiful plate. Cheap bolts. Classic.
05 Brought me a new one to learn. Kind of you.
06 She hums at speed. Hum means a gap.
07 I'll write her down. Every ship gets written down.
08 Old hull came through here once. Twice, actually.
09 Bigger hulls hide bigger cracks.
10 She'll swing heavy on the Rope. Mind the mounts.
11 New paint over old welds. Somebody sold you a story.
deaths
00 What's left came in on a tug. Seen worse. Once.
01 Frame's bent. Pilot's bent. Both mendable.
02 I knew where she'd break. She broke there.
03 Second pass held. First pass didn't. Pay for both.
04 You hit something heavy. Paint says hard.
05 I'll weld her. Can't weld you.
06 Rebuilt the nose. Kept the dent. For memory.
07 Every wreck teaches me a seam.
08 Back again. Bench is warm.
09 She's sound now. Sounder than you look.
10 Told you about that rib. Didn't I? Probably.
11 Cooked the cockpit seal. Fixed it. Breathe slower.
pitBosses
00 Pit wreckage comes through my yard. Some of it's yours.
01 Dropped a boss in the Foundry? Bring me its plate.
02 Kiln's crane is my weld. Hope it held.
03 Pit fighters come back cracked. Show me.
04 Big kill. Big scrap. I want the scrap.
05 Foundry floor plate is mine. Nineteen sheets.
06 Heard the boss went down in pieces. Good pieces?
07 Kiln never pays for repairs. Make her.
08 You throw well. Throwing's hard on mounts.
09 I watched. You fly like a welder thinks.
10 Pit boss steel's soft. Looks hard. Isn't.
11 Saw the boss's seams on the tape. Ugly work.
```

### Abel Mott, the Helios dockmaster · `helios_dockmaster` · NEW sheet `docs/worldbuilding/sheets/characters/helios-dockmaster.md`

```yaml
id: npc_helios_dockmaster
name: Abel Mott
role: Helios dockmaster; stamps the berth chit and slides it back without looking up
station_sector: world_helios (Helios Station, berth office over the inner ring)
faction: faction_scn
voice_register: working — a clerk with a stamp; one object per line; never an instruction
the_tell: "Stamps the chit before he reads it."
private_motive: |
  The berth fees fund the recycler service and the recycler service funds the air
  (chapter-00-cold-start.md, "The dockmaster's math"). He keeps the fees exact because
  the air is his kids' air. The dead rock off Helios has sat on his books nine years.
what_they_do_not_know: |
  That the Tessera's berth was paid from a REF 44-C line he stamped every month for
  fourteen months without reading the payer.
canon_refs:
  - ../../story/chapter-00-cold-start.md#the-dockmasters-math-the-argument-that-doesnt-need-a-body
  - ../../../src/data/narrative.js   # COLD_START cold_dockmaster: "That's the 7741 ship."
appears_in_chapters: [B0, B1]
```

- **Wants from the pilot:** the berth fee, and the dead rock off his books.
- **Call sign:** BERTH ONE.
- **Portrait:** a man in his sixties with reading glasses pushed into grey hair, a thumb black from the stamp pad, eyes down on a chit spike, caught at a slant from the berth office's ceiling camera with the inner ring's clamp lights below the window.
- **Never says:** "Welcome to Helios."
- **Speaks:** the radio, 3 s after undocking from Helios. His claim offer, "Nobody wants it. That makes it yours.", belongs to CONTENT-FIRST-CLAIM-HELIOS and is said before the claim; his first claim notice is the ten-moments line "That's your rock lit up. Keep it that way."

```text
relics
00 Berth sensors read you twice. Stamped once.
01 Your ship sits low in the cradle. Chit says empty.
02 Clamp four groaned when you docked. Clamp four never groans.
03 Whatever that is, berth fee's the same.
04 Cradle reads heavy. I don't read cradles.
05 Stamped. Didn't look. Don't make me look.
06 That 7741 ship gets heavier every time.
07 The harbour tug won't tow you. Says you pull.
08 Fee's posted. Weight isn't my department.
09 Berth log says one ship. Clamps say two.
10 Chit's stamped. Whatever's aboard is your chit.
11 You docked heavy. The ring felt it.
wanted
00 Wanted berth fee. Same fee. Different drawer.
01 Patrol asked for your berth number. It's on the board.
02 Berth's paid. Law's not my desk.
03 Chit stamped. Warrant stapled behind it.
04 Wanted ships berth at the far end. Far end's cheaper.
05 Your berth light's red now. Matches the warrant.
06 I stamp chits. Patrols stamp people.
07 Fee's due either way. Dead or Wanted.
08 Somebody pinned your face on my board. Crooked.
09 Your clamps release slower now. Procedure.
10 Fines get added to the berth fee. Convenient.
11 Law's welcome here. It pays its berth fee.
claims
00 That's your rock lit up. Keep it that way.
01 Claim deed's in my drawer. Next to the 7741 file.
02 Rock's stamped. Rock's yours. Rock's not my problem.
03 Your rock paid its fee. Rocks pay on time.
04 Your claim's beacon shows on my board. Green.
05 Deeds pile up. Rocks don't care.
06 Ore barges from your rock. Berth six.
07 Shuttle from your claim docked clean. Unusual.
08 Rock fees come out monthly. Monthly comes fast.
09 Your yard light's the newest thing on the chart.
10 Deed filed. The rock doesn't know yet.
11 Another rock. Drawer's getting full.
hulls
00 New hull. New berth class. Same fee, plus.
01 She's longer than berth nine. Berth twelve.
02 Hull registry updated. Old one's in the drawer.
03 Cradle needs a new tare. Fee for the tare.
04 Nice hull. The clamps disagree.
05 Larger berth, larger chit.
06 Stamped her in. Didn't look at her either.
07 Registry name's new. Silhouette's still trouble.
08 Bigger ships dock slower. Fee runs by the hour.
09 Old hull's berth is open. Someone'll rent it. Eventually.
10 That class berths on the outer ring. Long walk.
11 New chit. Same signature. Mine.
deaths
00 Your berth went unpaid two days. Then you came back.
01 Recovery tug berth fee. On your chit.
02 Berth was listed vacant. Unlisted. Stamped.
03 They towed you in backwards. Clamp six complained.
04 Dead ships pay double berth. You paid single.
05 The 7741 ship came back again. Crews are taking bets.
06 Chit says recovered. Ink's still wet.
07 Your berth wasn't reassigned. Nobody wanted it.
08 Tow from the lane. Logged as cargo.
09 You owe the cradle crew a drink. Not me.
10 Insurance clerk's in my office. Asking about you.
11 Stamped your return. Same stamp as departure.
pitBosses
00 Pit broadcast on the ring screens. Everyone stopped work.
01 Shift crews bet on you. Productivity's down.
02 Your name's on the bar slate. Spelled better than mine.
03 Kiln's people berth here sometimes. They pay cash.
04 Foundry scrap barge in berth two. Your work?
05 Big night in the Pit. Quiet night on my ring.
06 Bets settled on my ring. I took a cut.
07 They replayed it twice in the mess. Stamped nothing.
08 Pit winners always dock crooked. Always.
09 I don't watch the Pit. The clamps hummed, though.
10 Boss scrap fills berths. Berths fill drawers. Good night.
11 Somebody painted your name on berth three. Fee for paint.
```

### Maren Vell, the Quiet's fixer at the Helios bar · `maren_vell` · NEW sheet `docs/worldbuilding/sheets/characters/maren-vell.md`

```yaml
id: npc_maren_vell
name: Maren Vell
role: the Quiet's fixer; the seventh fence (src/data/fences.js fence_maren_vell), in plain sight at the Helios bar
station_sector: world_helios (Helios Station bar, appears once the first 47-A job is turned in)
faction: faction_quiet
voice_register: working — Quiet fragments; two to five words; "Seen."
the_tell: "Pays for her drink before she orders it."
private_motive: |
  Runs sealed crates through a Concord hub because nobody searches the obvious.
  Wants one pilot who never opens a crate and never says her name off the station.
what_they_do_not_know: |
  That the crates she routes to Ceres feed the same long-term stowage REF 44-C keeps,
  and that her best courier is the office's dowsing rod.
canon_refs:
  - ../../../src/data/fences.js   # fence_maren_vell
  - ../../../design/overhaul/05_ADVENTURE.md#9a3-outlaw-life
appears_in_chapters: [B1]
```

- **Wants from the pilot:** sealed freight moved, no questions asked.
- **Call sign:** NOBODY.
- **Portrait:** a woman in her forties, plain grey work jacket, hair under a knit cap, a Quiet route mark half lasered off the wrist, face half turned from a bar security camera that sees her through a smeared bottle shelf in sodium and pink neon spill.
- **Never says:** a client's name.
- **Speaks:** at the Helios bar when her fence contact shows (src/ui/station/fenceContact.js `fenceBarContact`). Her seed "I don't know you. Keep it that way." is her first Wanted line. "Lost them." and "Come home the long way." stay hers on the escape (PLAY-ESCAPE-RADIO-BELL).

```text
relics
00 Heavy. Seen. Not my business.
01 It pulls. Sell it to nobody.
02 Wrong weight. Right pilot.
03 Wrap it. Twice.
04 Quiet buys those. Quiet asks nothing.
05 Don't show me. Seen enough.
06 Some freight finds you. That kind.
07 Scales talk. Avoid scales.
08 Old cargo. Older than Helios.
09 People die for less. Carry it.
10 Logged nowhere. Good.
11 You carry it well. Too well.
wanted
00 I don't know you. Keep it that way.
01 Wanted. Fine. Work's still here.
02 Seen. Patrol too.
03 Crate's ready. Sealed. Go slow.
04 Your face is everywhere. Mine isn't.
05 Wanted. Good. Clean pilots talk.
06 Hot. Sit. Drink. Wait.
07 No names. Especially yours.
08 They hunt loud. We move quiet.
09 Trouble is freight too.
10 Your price went up. So did mine.
11 Seen you run. Not bad.
claims
00 A rock. Somewhere to hide things.
01 Owners get careless. Don't.
02 Your rock. My crates. Sometimes.
03 Claims are addresses. Addresses get visited.
04 Quiet likes a rock nobody watches.
05 Lit rock. Too visible.
06 Shuttles get searched. Rocks don't.
07 Owning things. Brave.
08 Keep a cellar. Keep it empty.
09 Paper says yours. Quiet says maybe.
10 Rock first. Then a hole in it.
11 Good rock. Bad neighbours.
hulls
00 New hull. Bigger hold. Better.
01 Smuggler's ship. Pretends otherwise. Good.
02 Registry's loud. Hull's quiet. Good.
03 False floor? No? Pity.
04 Fast. Fast is quiet.
05 Too clean. Scuff it.
06 New ship. Same face.
07 Hold looks honest. Good lie.
08 Quiet noticed. Quiet approves.
09 Heavy hull. Slow crates.
10 Old hull's sold? To whom? Never mind.
11 Seen. Nice.
deaths
00 Dead pilots deliver nothing. Don't.
01 Crate's lost. You're not. Even.
02 Back. Seen.
03 Quiet counted you out. Recounted.
04 Lost cargo. Somebody's angry. Not me.
05 Breathe. Then work.
06 Pod pulled you in. Lucky.
07 Dying's loud. Stop.
08 Again? Careless.
09 Wreck's picked clean already. Not by me.
10 Alive. Useful again.
11 Last crew died too. Different reasons.
pitBosses
00 Pit tape. Loud. Not my taste.
01 Kiln's crowd knows your face now. Bad.
02 Famous is the opposite of quiet.
03 Big kill. Bigger mouth on the radio.
04 Pit scrap sells. Bring it.
05 Seen the tape. Clean throws.
06 Kiln owes me. Tell her nothing.
07 Fighters get noticed. Couriers don't.
08 Won. Fine. Now vanish.
09 Pit money. Spend it quietly.
10 Kiln calls you hers. You're not.
11 Crowds remember. Lanes forget.
```

### Madame Kiln · `kiln` · NEW sheet `docs/worldbuilding/sheets/characters/kiln.md`

```yaml
id: npc_kiln
name: Madame Kiln
role: runs the Pit; host of the Foundry floor (arena id helios_core)
station_sector: the Pit (Swarm)
faction: unaffiliated (the house)
voice_register: promoter — dry, never cheering, never explaining; eight words or fewer
the_tell: "Counts the crowd before she counts the dead."
private_motive: |
  Keep the floor full and the deposits forfeit. Every pilot is a headliner until the
  round that makes them a cleanup bill.
what_they_do_not_know: |
  That the pilot she rents her floor to is carrying the thing every scale on the lane is
  looking for, and that her Foundry is the only room in the game nobody weighs.
canon_refs:
  - ../../vibe/vibe-04-the-pit.md
  - ../../../design/overhaul/09_SOUND.md#5-madame-kilns-lines
appears_in_chapters: [Swarm]
```

- **Wants from the pilot:** you back on her floor, losing the deposit.
- **Call sign:** THE HOUSE.
- **Portrait:** a woman in her sixties, cropped silver hair, a welder's leather apron over a sequined promoter's jacket, a ledger pencil behind one ear, shot from the Foundry crane camera high above the floor with spark showers falling past her.
- **Never says:** "Well done."
- **Speaks:** the radio at the first breath of a Foundry run (after round 1). Her lines are capped at eight words. Her seed "New toy. Does it bleed?" is her first relic line.

```text
relics
00 New toy. Does it bleed?
01 You brought something heavy. Floor noticed.
02 Out there they dig. In here, we break.
03 Shiny find. Shinier if it hits something.
04 The old junk suits you. Show me.
05 Relic hunter in my room. How quaint.
06 Bring treasure to a fistfight. Bold.
07 It hums. My floor hates humming.
08 Found another? The floor's still the floor.
09 Your ship's heavier. So is the bill.
10 Precious cargo. Cheap room. Enjoy.
11 Whatever you dug up, it won't save you.
wanted
00 Wanted out there. Welcome in here.
01 The law won't follow you in. Pity.
02 Concord knows your name. So does my bookie.
03 Outlaw in the Foundry. Raises the odds.
04 Your face is on posters. Mine's on money.
05 Run from them. Not from me.
06 Fugitives fight harder. I've checked.
07 Bounty and a deposit. Busy pilot.
08 Fines out there. Deposits in here.
09 Wanted pilots tip better. Keep it up.
10 Nobody hides in my room. Try.
11 The patrols bet on you too. Badly.
claims
00 Landowner. Doesn't help in here.
01 Rock out there. Floor in here. Choose.
02 Own a rock. Rocks don't come here.
03 A yard. Cute. Bring the deposit.
04 Property won't stop a Wasp.
05 Gentry in the Foundry. Mind your boots.
06 Raiders took notes. So did I.
07 Your rock pays. Pay me.
08 Building things now. I break things.
09 A claim. Stake this room next.
10 Rocks don't throw back. Wasps do.
11 Landlord. Fight like a tenant.
hulls
00 New hull. Let's see it dented.
01 Bigger ship. Bigger target. Same room.
02 Fresh paint. My floor loves fresh paint.
03 That's a lot of hull to lose.
04 Nice ship. Shame about the pilot.
05 New frame, same habits. We'll see.
06 Heavy hull. Throws heavy. Dies heavy.
07 Shopping out there? Spend it here.
08 Pretty. Pretty doesn't last six rounds.
09 You upgraded. The room didn't.
10 New hull smell. Gone by round three.
11 Bring the old one. It had character.
deaths
00 Died out there for free? Amateur.
01 Death out there doesn't pay. Here it's ticketed.
02 Back from the dead. Deposit's still due.
03 You died on a lane. Embarrassing.
04 Out there, nobody watched. Here, everybody.
05 Practising dying? Do it here. Paid.
06 Lived again. My bookie's furious.
07 Dying for nothing. Unprofessional.
08 They towed you home. I'd have charged.
09 The lane got you. The wall waits.
10 Dead and back. Popular trick.
11 Died for a crate? Die for a crowd.
pitBosses
00 You dropped my big one. I'll buy another.
01 Another boss. The insurers hate you.
02 Bosses cost me. You cost more.
03 That one had a family. Mechanically.
04 You broke my headliner. Encore.
05 Floor still smells of boss. Good.
06 Big one's in the skip. Next.
07 The crowd remembers. I invoice.
08 Champion's weekend. Don't get comfortable.
09 Boss down. Bets paid. Mostly against.
10 I'll bill you for the cleanup.
11 You killed it. The room liked that.
```

### The Static · `static` · NEW sheet `docs/worldbuilding/sheets/characters/static.md`

```yaml
id: npc_static
name: The Static (the voice of Lane Nine)
role: pirate radio host; the only person on the band who reads the news the clerks file
station_sector: nowhere fixed; "Nobody owns this frequency." (src/data/flavor/040-band.js the_static)
faction: unaffiliated (rides Crimson Reach tolerance)
voice_register: overdriven pirate roast; talks about "somebody", "a certain rope", "the 7741 ship", never to the pilot by name
the_tell: "Laughs a half second before the joke."
private_motive: |
  Ratings. A lane with a pilot worth roasting is a lane people tune in to, and people
  who tune in pay the Static's tolls in gossip.
what_they_do_not_know: |
  That the static between the stars (SYMBOLISM-MOTIFS.md) is the pile pulling, and the
  frequency hums louder every time the pilot docks.
canon_refs:
  - ../../vibe/SYMBOLISM-MOTIFS.md#the-static
  - ../../../src/data/flavor/040-band.js   # the_static
appears_in_chapters: [B0, B1, B2, B3]
```

- **Wants from the pilot:** a pilot worth roasting on air.
- **Call sign:** LANE NINE.
- **Portrait:** never a full face: a grinning lower jaw and a hand on a foam-taped mic in a pirate broadcast booth, a spray-painted smiley on the pop shield, blown out by a red on-air lamp on a cheap webcam.
- **Never says:** "Concord confirms."
- **Speaks:** the radio, 40 s after an undock, only when KAEL said nothing on that undock. Existing event lines on the band (static_77 "Lights came up at the Pit last night.", static_85 "New light in the belt. Somebody's home.") stay; nothing below repeats them.

```text
relics
00 Rumour on Lane Nine: somebody's hauling haunted mass.
01 Scales are crying all down the lane. Somebody's heavy.
02 A certain rope found a certain something. Hush.
03 Concord lost a crate it never had. Ha.
04 Every scale in Helios just flinched. Coincidence.
05 The Tessera's riding low tonight. Ask her why.
06 Grave robbing's a strong word. Archaeology's weak.
07 Old junk, new owner, loud radio. Love it.
08 Somebody looked down. Nobody looks down.
09 That ship's hauling ghosts. Ghosts don't pay tolls.
10 The Quiet wants it. Lane Nine wants an interview.
11 Mass with no manifest. Our favourite genre.
wanted
00 New face on the board. Ugly poster. Great pilot.
01 Concord's chasing a rope again. Place your bets.
02 Wanted list updated. Lane Nine approves.
03 That rope's worth money now. Don't tell the Reach.
04 Patrol lights on. Somebody's popular.
05 Another warrant. The printer's overheating.
06 Bad news for Concord, good news for ratings.
07 That's a bounty with a sense of humour.
08 The law's on somebody's tail. Lane Nine's on theirs.
09 Back on the board. Same bad photo.
10 Fines stacking like crates. Somebody's having a week.
11 Lane Nine's own outlaw. We'd print a shirt.
claims
00 Somebody staked a rock off Helios. Raiders, take notes.
01 Another rock lit. Landlord season.
02 A pilot with a deed. Deeds burn nicely.
03 Rock off Helios changed hands. Hands look shifty.
04 The rock was nobody's. Now it's somebody's. Drama.
05 Claim beacon pinging. Raiders love a ping.
06 Ore barge out of a new claim. Tasty.
07 Real estate. In this economy.
08 Raiders sharpening. Rock owners sweating.
09 New yard on the chart. Plumbing's a mess.
10 Somebody's farming rocks. Adorable.
11 Property's just loot that sits still.
hulls
00 New hull on the lane. Fresh paint, same pilot.
01 Somebody traded up. Insurance weeps.
02 That ship's too nice for this lane.
03 Big new hull. Big new target. Ratings up.
04 Old hull's up for sale. Ghost included.
05 Shiny registry. We give it a week.
06 The 7741 crew upgraded. Superstition downgraded.
07 Heavy hull spotted. Mind your toll booths.
08 New ship smell. Lane smell wins.
09 Rope on a bigger hull. Hide the freight.
10 Somebody bought a fast one. Patrols, stretch first.
11 That's not a ship. That's a statement.
deaths
00 The 7741 ship died again. Refuses to stay dead.
01 Tug hauled a pilot home. Still breathing. Lucky.
02 Somebody met a rock at speed. Rock's fine.
03 Recovery crews earned overtime tonight. You know who.
04 Obituary drafted. Obituary deleted. Busy night.
05 Lane claims another. Lane gives it back.
06 That pilot dies more than our ratings.
07 Wreck on the lane. Pilot not in it. Mystery.
08 Insurance pirates are circling. Ask Meridian.
09 Somebody died loud. We played it twice.
10 Ghost ship, ghost crew, ghost pilot. Same hull.
11 Dead and back by supper. Showbusiness.
pitBosses
00 Kiln's headliner got scrapped. Lane Nine had money on it.
01 Foundry boss in the skip. Kiln's buying a new one.
02 Boss ate its own ordnance. Lane Nine weeps with joy.
03 Pit tape's on every bar screen. Ratings up.
04 Kiln lost a big one. She'll invoice someone.
05 Another boss down. The Pit needs bigger bosses.
06 Crowd noise from Helios to Tethys. Big night.
07 The bookies are crying. Lane Nine is laughing.
08 Pit champion on our frequency. Wipe your feet.
09 That pilot makes the Foundry look easy. It isn't.
10 Scrap barge leaving the Pit. Heavy with boss.
11 Somebody's collecting Kiln's bosses. Kiln isn't amused.
```

## 5. The builder jobs (group `cast-sheets`)

| Row | Board | Prio | Builds | Depends on |
|---|---|---|---|---|
| CONTENT-CAST-TABLE-HELIOS | ember | 16 | `src/data/cast/index.js`, `kael.js`, `kessler.js`, `helios_dockmaster.js` and the line test | none |
| CONTENT-CAST-TABLE-BAR | ember | 17 | `wex.js`, `maren_vell.js`, `hale.js`, added to the index | HELIOS |
| CONTENT-CAST-TABLE-VOICES | ember | 18 | `kiln.js`, `static.js`, added to the index | BAR |
| CONTENT-CAST-TABLE-ROAD | ember | 26 | `sula_dree.js`, `slate.js`, `drift.js`, added to the index | VOICES |
| SIM-PILOT-DEEDS | engine | 15 | the three save rows; `recordPilotDeed`, `readPilotDeeds`, `readKilnSeen` and `writeKilnSeen` in survivalRecords.js; the mission bag's save, load and New Game walk the table so `castSeen` saves and a new campaign starts it empty | none |
| SIM-CAST-NOTICES | engine | 16 | `src/systems/castNotices.js`: counting the six deeds, the pick, the undock radio and the bar's pending line; registered in the schedule | SIM-PILOT-DEEDS, CONTENT-CAST-TABLE-HELIOS, SIM-RELIC-TABLE |
| PLAY-CAST-AT-BAR | ui | 17 | the bar opens with the pending line, published to the page in the dock reply; Maren Vell's bar card wears her face | SIM-CAST-NOTICES, CONTENT-CAST-TABLE-BAR |
| PLAY-CAST-WEIR-AND-FLOOR | engine | 19 | Hale and Dree at the weir, Kiln at the first breath | SIM-CAST-NOTICES, CONTENT-CAST-TABLE-VOICES |
| FX-CAST-PORTRAITS | art | 20 | five portraits: kael, helios_dockmaster, maren_vell, kiln, static | none |

The four tables run one after another because each adds its people to the same index file. ROAD comes last and is version 1, not first hour: Drift is met in hour 2 and Dree speaks only at a walked crossing. Until ROAD lands, the cast system skips any person the index does not hold.

## 6. Changes to existing rows

- **CONTENT-PEOPLE-RETURN.** Its "people notice what you did" half is now this group. Drop from its design: "first kill in Helios", "first fine" and any per-person deed lines; the six deeds and their lines live in `src/data/cast/`. Its KAEL first-relic call is KAEL relics line 0, spoken by SIM-CAST-NOTICES; do not write it a second time. The dockmaster's "That's your rock lit up. Keep it that way." is `helios_dockmaster` claims line 0, spoken on the next undock from Helios after the claim; do not write it a second time. PEOPLE-RETURN keeps: the story beats, the Book 2 warning and the Book 3 meeting at the Ceres Refinery bar with KAEL's three lines from section 2 of this brief. Add dependsOn SIM-CAST-NOTICES so its KAEL lines share the sender string `KAEL` and the face.
- **CONTENT-KILN-LINE-BANK.** Kiln's between-doors lines (what she says about the pilot's Adventure) live in `src/data/cast/kiln.js` and are spoken at the first breath by PLAY-CAST-WEIR-AND-FLOOR. They do not move into `barks.js`. Her first breath belongs to the cast notice only when she has one; otherwise her round lines run as the bank decides.
- **CONTENT-FIRST-CLAIM-HELIOS.** The dockmaster's offer stays the packet's seed, "Nobody wants it. That makes it yours.", sender `HELIOS DOCKMASTER`, category `personal`, so the new face shows on it.
- **DIRECT-LINE-BANKS.** Its bank starts from section 4 of this brief: 792 lines across eleven people. Do not rewrite them; add banks for the people this brief does not cover.
- **PLAY-ESCAPE-RADIO-BELL.** Maren Vell's "Lost them." / "Come home the long way." should use sender `Maren Vell` and category `personal`, so the face from FX-CAST-PORTRAITS shows on the escape.
- **PLAY-DROPPED-POD.** KAEL's "It's not heavy. It's just not yours." should use sender `KAEL` and category `personal`.

## 7. Calls, tradeoffs and disagreements

- **Briefs, not sheets.** The packet's file is the sheets folder; this job's orders were to write only the brief. Every play section is paste-ready above. The lead copies them into the sheets (section 3 names each).
- **One notice per meeting, no backlog.** A pilot who does four things between visits hears about the rarest one. The alternative, a queue, makes Kessler read out a list, which is a clerk explaining the game.
- **Deeds are profile-wide; memory is per campaign.** A second Adventure campaign meets everyone fresh (the first meeting records and says nothing), but the deeds are the pilot's. Kiln's memory is profile-wide because the Pit has no campaign.
- **Bar lines are picked when you dock, not when you open the bar.** That keeps the picking in the simulation, so the screen only shows. The cost: a pilot who docks and never opens the bar loses that notice. That is right; the person was there, the pilot walked past.
- **Drift is not in the first shift.** The packet lists him; his market is in Pallas Drift, a tier 2 sector the first shift does not reach. His lines are ready for hour 2. Making him a first-shift face would mean moving the market, which is not this brief's call.
- **Kessler's sheet says Tycho Relay; the code seats him at Helios.** The code wins: the sheet's play section says Helios. Same for Slate at the Forge Foundry instead of the Pit.
- **KAEL is Dak.** old-crew.md asks that the old crew stay dead; KAEL is the single exception, kept to a voice on the radio and one bar meeting.
