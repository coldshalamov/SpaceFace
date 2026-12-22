# The outlaw career as set pieces: six Runner jobs, three heists, four hunters, and what Wanted looks like

> **22 December 2026.** The [world pages](../../../design/overhaul/world/README.md) win over this sheet wherever they describe the same place. **The four hunters keep how they fly and lose their names and lines** ([being jumped](../../../design/overhaul/world/blocks/dogfights.md)). Pek's two deals are gone. Heist 3, the Drawer, is gone, so the Runner ends on the Strongbox. The Post Lift is gone: you lose the law by going down through the roofs or dropping a lift behind you ([the city](../../../design/overhaul/world/blocks/helios.md)). What happens when you are caught is [the boot](../../../design/overhaul/world/blocks/boot.md), if the owner says yes.

Director brief DIRECT-OUTLAW-SET, 2026-12-21. Builder jobs: `.devshots/fleet/lead-1220/specs/DIRECT-OUTLAW-SET.spec.mjs` (group `outlaw-set`).

**What the player gets.** Breaking the law goes somewhere. Each Wanted level changes who comes, what the station loudspeaker says, what the counter charges and which docks stay shut. At levels 2 to 5 a named person comes for the pilot the first time, and each one asks for a different answer. Sable Vohn never shoots: she ropes you and drags you to a desk. Grier Holt never fires first: she flies on your wing until you shoot her or lose her in the rocks. Pek Wayland doesn't fight at all: he sells you the exit, or sells your exit to someone else. Aven Derric fights in a six-second rhythm with a two-second hole in it. The Runner career, offered by the Helios fixer, is six jobs that climb from a sealed crate to three heists. Each heist has a quiet way and a loud way, and each one ends on a fact about the weight conspiracy that the pilot can see.

**Hooks.** 1 (the thing trying to kill you is your ammunition): Aven's Bastion is an anchor to swing round, and Sable's own line can be pinned on a rock. 2 (mass decides): Sable's tow is a tug-of-war you win by roping a rock heavier than both ships, and every heist ends with something heavy on the Rope. 5 (an outlaw career with a clerk's paperwork): this whole brief.

**Files.** This brief, plus 15 jobs in the spec. Each job names its own files. The play sections for the four rival sheets are under "For the lead" as paste-ready blocks: this job writes only the brief.

**What to check in play (the lead, once, after the batch lands).** In Adventure, at Helios, after the first 47-A ticket:
- Reach Wanted 2 outside Helios's offence ladder. Within about 20 s Sable arrives; the tether tell flashes for one second and her line latches. Rope a rock: she stalls, and after 4 s her line parts. Break it three times, or shoot her to 35%, and her receipt pod drifts off her stern.
- Dock at Helios at Wanted 2 (the fixer's berth stays open to a wanted pilot). Within four loudspeaker lines one is "Bay 7 has not seen anything. Bay 7 would like to keep it that way." The counter prices are a tenth worse.
- Reach Wanted 3. Grier sits on your wing, and the search circle follows you. Hide 8 s in a rock field: "No contact. The contract doesn't say rocks."

## 1. What each Wanted level looks like in the world

Live today (law.md section 3; PLAY-OUTLAW-HOUR): the search circle (1,200 to 3,700 wu), the Helios offence ladder (hail and fine, then one patrol, then the full response), the bounty-tier warrant hunter and two sweep ships, tether-net checkpoints at 3 and 4, and the impound yard at 5. Lawful berths take the fine at the door at level 2 and refuse at 3 and above. A berth with a fence is always open. This section adds the people, the words and the prices.

| Level | Tier | Who comes (live, plus new) | Lawful shop prices: buy x / sell x | Docks |
|---|---|---|---|---|
| 1 | scan | the hail and the spot fine; a patrol on the second offence | 1.00 / 1.00 (the fine is the price) | all open; the desk offers the fine |
| 2 | bounty | warrant hunter, two sweep ships; **first time ever: Sable Vohn** | 1.10 / 0.90 | lawful: fine at the door, or refused if short (live) |
| 3 | nets | net checkpoint, hunter waves; **first time ever: Grier Holt** | 1.25 / 0.80 | lawful refuse; fence berths and Backstairs open |
| 4 | nets | as 3; **first time ever: Pek Wayland** | 1.40 / 0.70 | as 3 |
| 5 | impound | the yard and the hook, crewed waves; **first time ever: Aven Derric** | 1.60 / 0.60 | as 3 |

A "lawful counter" is a station whose faction is in `LAWFUL_STATION_FACTIONS` (Concord, Meridian, Drift, Free) and whose type is not `blackmarket`. A fence drinking in a lawful station's bar does not change its counter: the fence is the other door. The Backstairs keeps book prices, and that is what a fence is for. The docks keep the live rule: a berth with an appeared fence is always open. The prices go into the causal half of `stationTradeMultParts` (src/economy/stationConditions.js), so the quote, the sale and automation all see the same number. The causal half only ever makes a price worse, and so does Wanted.

**Where a wanted pilot hears it.** The loudspeaker and the counter are met docked. A lawful berth takes the fine at the door at Wanted 2 and refuses at 3 and above, but a berth where the fixer has appeared is always open, so Helios (after the first 47-A ticket) is where a pilot hears every level and pays every markup. That is the right place: the fixer's back table is one door away from the counter that just raised its prices. Other lawful berths are heard at Wanted 1, and at Wanted 2 when the door fine leaves the level standing.

**Loudspeaker.** Lawful stations only, clerk register, at most 12 words (the seed line at level 2 is 15 words with its tokens. It is kept as the lead wrote it, and this is noted under Disagreements). `{berth}` is the berth token from station-faces 3. At Wanted 1 or above, the PA slot that station-faces 3.9 gives to the standing line (`index % 4 === 2`) speaks `wantedPA[level][(hash32(stationId) + index) % 3]`. A `guarded` or `welcome` standing waits until the pilot is clean again.

| Level | Line 0 | Line 1 | Line 2 |
|---|---|---|---|
| 1 | Scanner {berth} has a reading. The reading has a fine. | Fines are taken at the door. Exact change preferred. | One hull is on the scan list. The list is short. |
| 2 | Bay {berth} has not seen anything. Bay {berth} would like to keep it that way. | A bounty is posted. The board is not taking questions. | Hunters dock at the far apron. The far apron is not responsible. |
| 3 | A hull matching yours is wanted. Ours is not that hull. | Nets are out on the lane. Mind the knots. | Lawful berths are closed to one visitor. The visitor knows. |
| 4 | Bounties are paid in cash. Witnesses are paid in silence. | The bounty board has one name on it. Large type. | Pilots are asked not to stand near the wanted hull. |
| 5 | The impound yard is open late. For one pilot. | Hooks are rated for one hull. One hull is overdue. | The bounty is now worth more than the hull. |

Backstairs at Wanted 2 or above, the same slot, one line: "Somebody's famous. Nobody here reads the board."

**The door (dockDeny `wanted_fine`).** The text is sentence case, with no capitals and no "Ref 44-C" outside Concord. Generic: level 2 and short of the fine, "Warrant at the gate. Fine first, berth after." plus "Fine {fine} cr, you hold {credits} cr." when short Level 3 and above, "This warrant's past my stamp. Try a berth that doesn't ask." Concord (`faction_scn`): level 2, "Warrant held at the gate, Ref 44-C. Fine first, berth after. Fine {fine} cr, you hold {credits} cr." Level 3 and above, "Ref 44-C: this warrant is above the desk. Berth stays shut."

Tradeoff: **prices instead of a closed counter.** A shut market at Wanted 5 would be clearer, but it would end the evening for a pilot with nowhere to sell. A bad price is a choice the pilot can still make, and it sends them to the fence, where the career lives.

## 2. The four hunters

They come from the rival sheets, they join the live warrant-hunter cast (`WARRANT_HUNTERS`, src/data/warrantHunters.js), and the live wave system brings them (src/systems/warrantHunterWaves.js). Each rival has a `debutLevel`. While the pilot's Wanted level is at or above it and the rival has never come, that rival's debut wave is armed (lowest level first, so a pilot who jumps from 1 to 3 still meets Sable first). It lands 20 s later and obeys every live hold: the opening grace (`openingHostileQuiet`), being docked, the director being busy, and the Helios offence ladder holding hunters until the third offence. After the debut the rival joins the ordinary pick pool for nets and impound waves. Until then, `pickWarrantHunter` skips them, so no recorded replay changes its pick.

Rivals are never written out (the cast is stable). Beaten, they leave something behind, and they come back with a grievance line.

| | Sable Vohn | Grier Holt | Pek Wayland | Aven Derric |
|---|---|---|---|---|
| id | `wh_sable_vohn` | `wh_grier_holt` | `wh_pek_wayland` | `wh_aven_derric` |
| Debut | Wanted 2 | Wanted 3 | Wanted 4 | Wanted 5 |
| Ship (name, hull) | *Last Receipt*, Pelican | *Honest Wage*, Hornet | *Probable Cause*, Mule | *Conditional Release*, Bastion |
| Enemy row (new) | `rival_sable` (copy of `tether_control_raider`, `shipId: 'ship_pelican'`) | `rival_grier` (copy of `patrol_lawman`) | `rival_pek` (copy of `mule_trader`) | `rival_aven` (copy of `bruiser_brawler`) |
| Edge-arrow kind | Sable | Grier | Pek | Aven |
| Faction | `faction_free` | `faction_scn`, licensed | `faction_free` | `faction_quiet` |
| Look on the black (art direction; not built here, see section 5) | scorched brown-black hull, one orange tow-boom lamp `#FF8A2A` at the stern | white, never scorched, one gold stripe `#F2C14E` nose to tail | plates in seven colours, a cargo net bulging off the stern | Quiet violet `#7A5FB0`, registry lasered off the bow; in the two seconds the comms strip shows "—" |
| The tactic | **Ropes you back.** Never fires. The tether tell flashes for 1.0 s, then her line latches from up to 240 wu, reels to 120 wu, and she burns for the nearest lawful station | **Reads the contract.** Never fires first. Flies 160 wu off your wing. While she can see you, the search circle stays on you and its clock does not run | **Sells the exit.** Never fires. Offers, for 600 cr, to carry your Wanted for 90 s: the search circle follows his transponder, every hunter in the wave chases him, and your clear clock runs double | **The two seconds.** A 6 s cycle: 2.0 s with the channel shut ("—" on the comms strip) while the Bastion holds still, then 4.0 s planted fire at 1.6 times the rate |
| The answer | Rope a rock: anchored, she stalls. Taut and under 10 wu/s for 4 s, her line parts. Or out-thrust her, or shoot her stern to 35%, when she cuts. If she drags you within 300 wu of the station, the bounty is taken through the ordinary payment; if you cannot cover it, Wanted stands and she leaves you at the desk | Lose her: 8 s unseen in a rock field (the live hide rule). Or shoot first. Then she is weapons free, a pulse-laser flyby at 320 wu | Pay, and run the other way. Refuse, or let the 25 s offer lapse, and 30 s later he sells your vector: the next wave opens with "Pek says you'd come this way." Shoot him and he spills his net | Use the two seconds: close in, Rope the Bastion and swing round it (an anchor), or put a rock between you. A thrown body of 60 mass or more that hits him in a planted salvo unplants him and ends it |
| Opening line | Sable Vohn. Your bounty's my next contract. Hold still. | Grier Holt. Licensed. I don't fire first. Line four says you will. | Pek Wayland. Six hundred and I'm you for a minute. | Aven Derric. The Quiet bought your warrant. Nothing personal. |
| Beaten line | Fine. You're heavier than you look. | Drive's out. I'll bill the repair to your file. | Okay, okay. Take the junk. It's all junk. | Take the hull. Leave my name out of it. |
| Extra lines | delivered you: "Desk's that way. Pay the nice clerk." | weapons free: "Resisting. That's line four." · lost in the rocks: "No contact. The contract doesn't say rocks." | paid: "Pleasure. I'm you now. Don't wave." · at 90 s: "Somebody caught me being you. Worth it." · refused: "Fair. Your vector's worth something to somebody." · tip line on the next wave: "Pek says you'd come this way. Cut your drive." | (the channel close says nothing: the comms strip shows "—") |
| Left behind | **Sable's receipt**: a 30-mass canister off her stern. A fence pays 400 cr for it. Log line: "Bounty co-signed at the Helios bar, back table." | **Grier's license page**: a 20-mass sleeve. A fence pays 600 cr. Log line: "Grier's license was signed out of Drawer 44." | **The net**: five scrap pickups (`cmdty_scrap_metal`, 2 units each, scooped like any cargo drop) and one 26-mass pod, the tow-log page. A fence pays 900 cr for the page. Log line: "The tow log names the Variance Adjustment." | **Aven's ledger card**: a 10-mass chip. Nobody buys it, and it stays in the log. Log line: "A ledger card. Derric, K. Balance owing." |
| tierUp | Bounty went up. So did my interest. | The paper got thicker. So does my patience. | Bounty's up. So's my rate. | They raised the price. On both of us. |

Grievance lines (keys `disabled`, `rammed`, `netted`, `outran`, `paid`):

| | disabled | rammed | netted | outran | paid |
|---|---|---|---|---|---|
| Sable | You cooked my winch. New winch. Same contract. | You rammed a tug. Tugs remember. | You put my own line round my hull. Cute. | You outran a Pelican. Nobody brags about that. | You paid. I logged it. You're back on the board. |
| Grier | You opened my hull. I repaired it. I keep the count. | You rammed a licensed hull. That's a new line. | You tied my wings. The contract didn't cover knots. | You lost me in rocks once. I've read up on rocks. | You paid. The license says I come back anyway. |
| Pek | You shot a man selling you a favour. Price went up. | You rammed my plates. Three of them weren't mine. | You took my cargo net. It had my lunch. | You ran from the one guy helping. Bold. | Good customer. Same deal, new price. |
| Aven | You left me drifting. The Quiet docked my pay. | You rammed a Bastion. I felt that in the ledger. | You swung round me like a post. Noted. | You got clear. They added it to my balance. | You paid. The money went to the Quiet. Not to me. |

**A keepsake pays** when it sits within 150 wu of a station that hosts a fence while the pilot is within 300 wu. It pays once (`economy:grantCredits`), the log line plays as a `comms:popup` from the fence, by name, and the hunter memory records it, so it pays once. Aven's card has no price: its line plays at the first station it is brought near. Keepsakes live 600 s if nobody ropes them.

Tradeoffs:
- **One debut per level, not a rival every wave.** Four named people spread across a career read as a cast. A name on every wave reads as a generator. The six existing hunters remain the everyday paper.
- **Three of the four never open fire.** That is the point. It is variety in what the pilot does (pull, hide, pay, time), not in how much damage comes in. Only Aven is a gunfight, and he arrives at the level where the pilot has earned one.
- **Debuts move replays only if a replay reaches Wanted 2.** The debut and tactic rows are marked as moving replays, and they land one at a time.

## 3. The Runner: six jobs as scenes

The ladder itself (shape, validator, defs, FSM) belongs to CONTENT-OUTLAW-LADDER. This section gives it the scenes. The giver is the Helios fixer (`fence_maren_vell`; see Disagreements for her name). She speaks in Quiet fragments of 2 to 5 words (dir.cast-sheets.md). Every scene passes the sentence "you [verb] the [thing] to [place] while [pressure]".

| # | Name | Test sentence | Where (live system) | Quiet way | Loud way | Wanted if seen | Step bonus | Completes on | Offer line | Closing line (the conspiracy fact) |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | The Sealed Crate | You carry the fixer's sealed crate to Ceres while Helios customs sweeps the lane. | Helios to Ceres; the fixer's sealed-crate job (live, PLAY-OUTLAW-HOUR) | stay outside the customs cone | get scanned and pay the spot fine | 1 | 190 cr | the fixer's deniable job settles thanked | Crate. Ceres. No looking. | Delivered. Same drawer as the others. |
| 2 | The Lift | You Rope the capsule out of the air between the Tethys launcher and the Concord catcher, and drag it to the Quiet receiver while the catcher's crew closes. | Tethys capsule run (PQ-019C, live) | case three of the four facts and take the fence-side leg | meet it on the open arc and fight the crew | 2 | 290 cr | the heist settles fenced at `fence_receiver` | Tethys throws a capsule. Catch. | Four units in. The papers said three. |
| 3 | The Heavy Passenger | You carry a relic through the Gate 3 weir while its scale reads your ship heavy. | Gate 3 weir (gateThreeWeir.js) plus SIM-RELIC-VARIANCE | carry the fixer's stamped slip, and the weir files the read as tolerance | run the weir and break its net (mass 80 or speed 70) | 1 | 510 cr | crossing the weir with a relic aboard | Small passenger. Heavy. Gate 3. | The weir read you heavy. Somebody wrote it down. |
| 4 | The Hook | You Rope a client's tug off the impound hook at Lot 9, Helios, while the floodlight sweeps the yard. | Heist 1 (section 4) | Rope the tug while the hook is down on the pad and the light faces away | shoot the cable winch and tow it out under the lot cutters | 3 | 700 cr | `runner:hookLotCleared` | Tug on a hook. Helios lot. | The tug's out. Its last cargo was weighed twice. |
| 5 | The Strongbox | You cut the strongbox out of the SWITCHBACK train and tow the whole thing to the side receiver while the escorts brace the chain. | Heist 2 (section 4): SWITCHBACK, Ceres belt (live) | the service release on both couplers | shoot the joints | 2 | 900 cr | `convoyRaid:settled` with outcome `stolen_escape` or `stolen_collateral` | Ceres convoy. One box. Whole. | Box open. Four seals. One says forty-four. |
| 6 | The Drawer | You drop six tonnes forty floors onto Drawer forty-four and carry what's inside up the shaft while the tower files the noise. | Heist 3 (section 4): the Ledger Core, Helios (CONTENT-LEDGER-CORE-JOB) | Rope the shackle | shoot the shackle | 0 | 1,200 cr | the Ledger Core's part grant (`ships:grantModule` with `defId: 'mod_sensor_scrambler_s'`) | Drawer forty-four. Bring it up. | Your ticket's in there. Dated before your job. |

Rules for all six:
- The pay is 1.6 times the hunter's step reward for rungs 1 to 3 (120, 180 and 320, rounded to 190, 290 and 510). Rungs 4 to 6 have no hunter figure, so they are set at 700, 900 and 1,200. Completion bonus: 1,500 cr and +8 rep with `faction_quiet`. The Runner has no role hull. Its capstone is the Drawer, whose part is the reward.
- Each offer card states its cost in one line under the offer line: "Wanted {n} if seen." Rung 6 reads "Nobody sees this one."
- Each rung's closing line plays from the fixer, on comms, when the rung completes. Lines are sentence case, at most 12 words, and include no name.
- A failed rung goes into the ladder's ordinary timed recovery (`DEFAULT_RECOVERY_COOLDOWN_S` 30). On a fail, the fixer says "Messy. Again, later."

Tradeoff: **rungs 1, 2 and 5 reuse live jobs.** A new scene for every rung would give six fresh places, but the Tethys run and SWITCHBACK are already among the best-built set pieces in the game and today nobody is sent to them. Routing the career through them puts finished work in front of the pilot. The new work goes where nothing exists: the hook, the rivals and the words.

## 4. Three heists

### Heist 1 · The Hook (Helios, Lot 9; Runner rung 4)

The place. Lot 9 is the Helios impound lot: one crane gantry over an inspection pad, with a floodlight on a mast. A client's tug hangs from the crane's hook block. It is the *Brill's Due*, a Hawser (`ship_hawser`). Two lot cutters (`customs_cutter`, level 3) sit parked at 300 wu.

Where. Helios sector-local anchor (2400, -1800). Every body is seated through `findClearSpawnPoint`. The lot is a standing heist anyone can find (it pays 600 cr from Oskar Brill once per save); the Runner's rung 4 sends the pilot there and completes on its event.

| Body | Spec |
|---|---|
| gantry | static, `type: 'ship'`, team 0, radius 40, mass 8000, hull 1e6, `data.lotGantry: true`. Visual dressing row `placeId: 'place_repair_scaffold'`, `placeScale: 0.9` |
| winch | on the gantry, radius 6, hull 50, `data.lotWinch: true` (shooting it is the loud way) |
| the tug | `ship_hawser` spec, team 0, `data.lotTug: true`, `scanLabel: "Brill's Due · impounded"`, `tetherable: true` (the hook block on its back is a render follow-up) |
| crane cable | a real line, `tether_standard` in `npc_tow` mode from the gantry to the tug, reeled to 90 wu |
| floodlight | a visual wedge 520 wu long, half-angle 9 degrees, sweeping yaw 0 to 180 degrees and back over 16 s on `simTime` |

The cycle, on `simTime mod 64`: from 20 s to 36 s the hook is down and the cable is off. A Rope pull then moves the tug freely: mass decides. At 36 s the cable is re-made if the tug is still within 60 wu of the pad and nobody has a Rope on it.

| Step | Quiet way | Loud way |
|---|---|---|
| 1. Case | Watch one cycle from outside 520 wu: the hook comes down every 64 s | none |
| 2. Free it | Rope the tug while it is down and the floodlight's yaw is more than 90 degrees from your bearing | Shoot the winch (hull 50): the cable parts at once, whatever the cycle |
| 3. Out | Tow the tug past the lot fence (260 wu from the gantry) | same, with both lot cutters weapons free and Wanted from a `vessel_theft` report if a lawful hull sees it |
| 4. Hand off | The tug more than 900 wu from the gantry: every line on it is cut, the tug powers up and flies off, 600 cr, and `runner:hookLotCleared` fires | same |

Alarm: inside the floodlight wedge within 520 wu, or shooting the winch, wakes both cutters (`ai.roe = 'weapons_free'`, `forcePlayerTarget`).

Lines:

| When | Sender | Line |
|---|---|---|
| within 1,200 wu | LOT 9 | Lot 9 is closed. Lot 9 is always closed. |
| alarm | LOT 9 | Hook's moving. Hook is not supposed to move. |
| cutters launch | LOT 9 | Lot cutters out. Someone's towing our evidence. |
| hand off | OSKAR BRILL | That's my tug on your Rope. I owe you a drink. |

The same hook at Wanted 5. The live impound yard's lock becomes the hook: it scans as "Impound hook · your registry plate" and uses the same rule (a hook model is a render follow-up). Today "steal" means touching the lock pad. It becomes: Rope the hook and drag it at least 220 wu from the yard centre. The prompt words change from "cut the lock" to "Rope the hook".

### Heist 2 · The Strongbox (SWITCHBACK, Ceres belt; Runner rung 5)

The seed is "the vault is the cargo". SWITCHBACK's marked carriage is the strongbox. Guns cannot open it, so you take all of it. The steps are live (src/features/convoyRaid). This job changes its name, its words and its reveal.

| Step | Quiet way (live) | Loud way (live) |
|---|---|---|
| 1. Look | Inspect the couplers: the strongbox and both of its joints are marked | same |
| 2. Cut it out | Match within 12 wu/s and come within 32 wu of each coupler, and hold for 1.2 s (the service release) while the escorts are more than 500 wu away | Shoot the joints: 65 points each, and the train braces |
| 3. Away | Tow the strongbox through the side-fork gate | same; a seen theft files `payload_theft` (live) |
| 4. Open it somewhere quiet | Slow it inside the Quiet's side receiver. The receiver opens it and pays 1,650 cr (live) | same |

New words, in the radio's and the clerks' voice (replacing the form text in `SWITCHBACK_BRIEF` and `SWITCHBACK_RECEIPTS`):

| Key | Line |
|---|---|
| brief | Four carriages crossing the Ceres belt. The double chevron is the strongbox. Escort it to the freight receiver and get paid. Or cut both its couplers while matching speed, or shoot the joints. Tow it through the side fork and slow it in the receiver. |
| `lawful_delivery` | Strongbox at the receiver. Escort pay's in. |
| `lawful_defense` | Strongbox in, raiders off it. Escort pay and a bonus. |
| `lawful_partial` | Strongbox in. Some freight wasn't. Pay's short. |
| `stolen_escape` | Box open. Four seals. One says forty-four. |
| `stolen_collateral` | Box open. You broke things getting it. Pay's short. |
| `failed_theft` | The strongbox never reached the receiver. Nothing's owed. |
| `convoy_lost` | The strongbox is gone. The rest of the train isn't. |
| `abandoned` | You left the lane. The escort contract closed. |
| `declined` | The lane stays open. Nobody asked anything. |
| `invalid_restore` | unchanged |
| choice `theft` label | Inspect the couplers (unchanged); its `playerLine` becomes: I want a look at the strongbox. |
| marked carriage `scanLabel` | {serial} · Strongbox · bonded · cut both couplers |

### Heist 3 · The Drawer (Helios, the Ledger Core; Runner rung 6)

The place and the puzzle belong to dir.deep-places.md section 2 (CONTENT-LEDGER-CORE-JOB). The six-tonne counterweight hangs on one shackle at the top of a 470 wu shaft, and Drawer 44 sits at the bottom. The Runner frame adds the quiet way and the loud way:

| Step | Quiet way | Loud way |
|---|---|---|
| 1. In | Descend through the Post Slot past the counterweight (the gaps are about 34 wu) | same |
| 2. Drop it | Rope the shackle and pull it 30 wu off its post: no shot, and nothing is filed | Shoot the shackle (hull 30): the tower hears it |
| 3. Take it | The lid breaks; touch the REF 44-C crate (the part grant, live) | same |
| 4. Up | Climb out of the slot | One customs cutter (level 4) waits at the slot. HELIOS PATROL DESK: "Shots in the Ledger Core. Cutter to the slot." |

## 5. Build order and checks

Order follows the director's order: Wanted's words and prices first, because they reach a first-hour pilot. Then Sable and Grier (Wanted 2 and 3 are reachable in hour one), then Pek and Aven, then the hook, then the heist words.

| Job | Builds | After |
|---|---|---|
| CONTENT-WANTED-WORLD | `src/data/wantedWorld.js`: the level table, the lawful-counter rule, the gate words | none |
| PLAY-WANTED-PRICES | the counter prices, in the causal half of `stationTradeMultParts` | WANTED-WORLD |
| CONTENT-WANTED-PA | the loudspeaker slot | WANTED-WORLD, CONTENT-STATION-PA |
| CONTENT-RIVAL-HULLS | four enemy rows, `rival_sable` to `rival_aven` | none |
| CONTENT-RIVAL-CAST | four cast entries, debut levels, the Pek tip line, a pick that skips unmet rivals | RIVAL-HULLS |
| SIM-RIVAL-DEBUT | the debut wave, `src/systems/warrantRivals.js`, `rivalsDebuted` in the hunter memory | RIVAL-CAST |
| SIM-SABLE-ROPES-BACK | her line, her tow and the desk | RIVAL-DEBUT, WANTED-WORLD |
| SIM-GRIER-SHADOWS | the wing, the search that follows you, the rocks that lose her | SABLE, PLAY-ESCAPE-RADIO-BELL |
| SIM-PEK-SELLS-EXIT | the 600 cr decoy offer, the hunters chasing him, and the tipped wave | GRIER |
| SIM-PEK-DECOY-SEARCH | the search circle follows Pek for 90 s; the clear clock runs double | PEK |
| SIM-AVEN-TWO-SECONDS | the 2 s / 4 s rhythm, NPC fire-rate multiplier | PEK, PLAY-HULL-DIG-IN |
| CONTENT-RIVAL-KEEPSAKES | what each leaves, paid at a fence | AVEN |
| SIM-IMPOUND-HOOK | `src/law/impoundHook.js`, Wanted-5 steal by Rope | none |
| PLAY-HOOK-LOT | the Lot 9 plant | IMPOUND-HOOK, SIM-TOWER-POST-LIFT, SIM-THE-HUSH (the plant list) |
| CONTENT-STRONGBOX-WORDS | SWITCHBACK's words | none |

The rival jobs form one chain because they share `warrantRivals.js`; each moves replays only where a replay reaches a new Wanted level outside Helios, and they land one at a time.

Not built here, on purpose: the rival paint in section 2 (scorch, gold stripe, seven-colour plates, Quiet violet, Sable's orange boom lamp) and the hook models wait on the punk-layer decal kit (dir.punk-layer.md); the lead opens one frame of each rival in the batch play to see which mesh it draws (an authored whole ship by hull, or the source row's procedural silhouette) before that row is written. Until then the edge-arrow name, the tether tell and the comms dash carry the read.

## Disagreements

- **The fixer's name.** Commit 8176d4060c renamed her display name to "Ilsa Dunne", to avoid "Captain Maera Vols" at the same bar. The cast sheet, the character sheet and three open rows say "Maren Vell". "Ilsa Dunne" also collides with Ilsa Greve, the Kepler Scar fence. No line in this brief names her. Builders read `fence.name`. The lead should pick one name. (My call: Maren Vell, because canon and three rows already use it.)
- **The Bay 7 line is 15 words with its tokens**, over the 12-word loudspeaker cap. It is the lead's seed, so it is kept.
- **The packet allows edits to `docs/worldbuilding/sheets/rivals`.** This job's instructions limit it to the brief, so the sheet play sections are below, for the lead to paste.
- **Pek is canon's smuggler, not a hunter.** He is in the hunter cast because he takes bounty work the way he takes every job. He comes, but he never shoots. **Aven, in canon, hunts only once the Quiet tags the pilot (B4 or B6).** Here he debuts at Wanted 5 with "The Quiet bought your warrant", which is the same tag reached by being loud.
- **The impound at Wanted 5 never takes the pilot's ship away** (the pilot keeps flying). The seed "the pilot's ship hangs on a hook" is built literally as the client's tug in rung 4, and as the pilot's registry plate on the Wanted 5 hook.

## Changes to existing rows (the lead applies these)

- **CONTENT-OUTLAW-LADDER.** Keep its files, the validator change and the six-step shape. Replace its rung list with section 3's table: names, step bonuses (190, 290, 510, 700, 900, 1,200), completion bonus (1,500 cr and +8 `faction_quiet`), the offer lines, the "Wanted {n} if seen." cost line, the closing lines and the completion signals. Add `+src/careers/ladders/runnerLadderDefs.js` and `+src/careers/ladders/runnerLadderFsm.js` to its files: the FSM listens for the completion signals. Move the rebalance of the lawful ladders (`CAREER_BANDS`, scripts/lib/balance/careerCohorts.js) out into a new row of its own. It is separate work, and it keeps this row within 120 minutes. Add dependsOn SIM-RELIC-VARIANCE for rung 3. Add this note: "Rung 4 completes on `runner:hookLotCleared` (PLAY-HOOK-LOT); rung 6 on the Ledger Core part grant (CONTENT-LEDGER-CORE-JOB)."
- **CONTENT-LEDGER-CORE-JOB.** Add the loud way. If the shackle broke to gunfire, spawn one `customs_cutter` (level 4, `faction_scn`, `ai.forcePlayerTarget = true`) at the Post Slot (y 0, at the place centre) on the first tick the player's y is above -40. Line, sender HELIOS PATROL DESK: "Shots in the Ledger Core. Cutter to the slot." A shackle broken by the Rope spawns nothing.
- **CONTENT-STATION-PA.** No change of scope. CONTENT-WANTED-PA lands after it, in the same file.
- **FX-STATION-LIFE.** Its "Wanted floods" read the level from `heatLevelFor(state.player.heat)` and light from level 2: lawful stations at `0xff4a3a` (duty red) and fence berths dark. The level drives the floods; a raw heat number does not.

## For the lead: rival sheet play sections (paste each under a new `## Play` heading at the end of the named sheet)

### docs/worldbuilding/sheets/rivals/sable-vohn.md

- **Comes for the pilot:** the first time Wanted reaches 2. She works bounties as contracts, one ahead of everyone.
- **Ship:** *Last Receipt*, a Pelican. Scorched brown-black, one orange tow-boom lamp `#FF8A2A`.
- **The tactic:** never fires. She ropes the pilot (a one-second tether tell, latch from 240 wu, reel to 120 wu) and burns for the nearest lawful desk. Anchor on a rock and her line parts after 4 s taut and slow.
- **Opens:** "Sable Vohn. Your bounty's my next contract. Hold still."
- **Beaten:** "Fine. You're heavier than you look." **Delivered you:** "Desk's that way. Pay the nice clerk."
- **Leaves:** her receipt. "Bounty co-signed at the Helios bar, back table." The Quiet posts on its own runners.

### docs/worldbuilding/sheets/rivals/grier-holt.md

- **Comes for the pilot:** the first time Wanted reaches 3.
- **Ship:** *Honest Wage*, a Hornet. White, never scorched, one gold stripe `#F2C14E`.
- **The tactic:** never fires first. She flies 160 wu off the wing, and while she sees the pilot the search circle stays on them. Lose her in the rocks for 8 s, or shoot first and meet a flawless interceptor.
- **Opens:** "Grier Holt. Licensed. I don't fire first. Line four says you will."
- **Beaten:** "Drive's out. I'll bill the repair to your file." **Lost:** "No contact. The contract doesn't say rocks."
- **Leaves:** her license page. "Grier's license was signed out of Drawer 44." Her clean license is the conspiracy's paper.

### docs/worldbuilding/sheets/rivals/pek-wayland.md

- **Comes for the pilot:** the first time Wanted reaches 4. He took the bounty and plans to sell the pilot the exit.
- **Ship:** *Probable Cause*, a Mule in plates of seven colours, a cargo net bulging off the stern.
- **The tactic:** never fires. For 600 cr he carries the pilot's Wanted for 90 s and runs the other way. Refuse, and he sells the pilot's vector to the next hunter.
- **Opens:** "Pek Wayland. Six hundred and I'm you for a minute."
- **Beaten:** "Okay, okay. Take the junk. It's all junk."
- **Leaves:** his net: five scrap drops and the Tetherers' tow-log page. "The tow log names the Variance Adjustment." He never knew what he had.

### docs/worldbuilding/sheets/rivals/aven-derric.md

- **Comes for the pilot:** the first time Wanted reaches 5. The Quiet buys the warrant and sends him.
- **Ship:** *Conditional Release*, a Bastion in Quiet violet `#7A5FB0`, its registry lasered off.
- **The tactic:** a 6 s cycle. For 2.0 s the channel is shut and the Bastion holds still. Then 4.0 s of planted fire at 1.6 times the rate. The two seconds are his hesitation, and the pilot's way in.
- **Opens:** "Aven Derric. The Quiet bought your warrant. Nothing personal."
- **Beaten:** "Take the hull. Leave my name out of it." He drifts and never flees.
- **Leaves:** his ledger card. "A ledger card. Derric, K. Balance owing." This sets up B7.
