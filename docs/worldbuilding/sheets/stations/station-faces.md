# Station faces · every kind of station has a counter, a clerk, a loudspeaker and three signs

**Player gets.** Docking somewhere new, the pilot knows what kind of place it is before opening a door:
who stands behind the counter and what they hold, what the loudspeaker jokes about, what the wall says
and what the crews sprayed back, what the bay behind the glass smells like, and, from outside, the one
thing the station does that no other kind does.

**Files.** This sheet touches no source. Its eleven builder jobs (group `station-faces`) name their own
files; rows already on the board carry the rest (see "Changes to existing rows").

**Check in play.** Dock at Helios, then Ceres Refinery, then Smuggler Den, then Customs Gate. Each dock:
the Concourse eyebrow names the kind, the clerk's name and object sit under the station name, the sign on
the window differs, a buy's receipt and a short purse are in that counter's voice, the loudspeaker never
repeats another kind's line, and the bay behind the glass is lit differently. Fly past each from outside:
Ceres pours, Customs Gate sweeps its mouth with a scan bar, Coalition HQ swings a searchlight.

Designed by DIRECT-STATION-FACES, 21 December 2026. Owner rulings, build_map.md ("The voice", "The
glossary") and `.devshots/fleet/lead-1220/director-calls.md` (C2: every place its own identity) take
precedence. The punk layer (plans/first-hour/briefs/dir.punk-layer.md) owns the decal atlas and the rule
that outside, only Helios's lip carries sprayed answers; this sheet keeps that rule.

---

## 0. What the game does today, and the call

| Today | Where | Call |
|---|---|---|
| Seven station types, one notice line each, a three-line PA rotation that reads like a form ("Keep your manifest ready and the transfer lane clear.") | `TYPE` and `stationPALine` in `src/data/stationLife.js:7-15, :81-89` | One face per kind with twelve loudspeaker lines, a bell line, two bay calls and two standing lines (section 3) |
| The fab type's callsign is "Foundry", the name of a Swarm room | `TYPE.fab` in `src/data/stationLife.js:11` | The fab kind is **the Plate Shop**, callsign "Shop" |
| `blackmarket` in the chart, `black_market` in copy: nine fences get the trade hub's voice | docs/systems/stations.md section 5 | One map, both spellings resolve to **the Backstairs** |
| Customs Gate and Dione Customs speak as the Coalition HQ barracks | both are `type: 'military'` in `src/data/sectors.js` | A per-station override makes them **Customs**, the eighth face |
| A short purse is "Insufficient credits" in the toast and "Refused — insufficient credits." on comms; five service desks say "Not enough credits for ..." | `handleTrade` in `src/systems/economy.js:3439`, `onTradeFailed` in `src/audio/handlers/world.js:219`, five toasts in economy.js | The counter's short line names the gap in cr; a refusal is the counter's refusal line |
| Every trade receipt is labelled TRADE CLEARED | 7 returns in `src/ui/station/tradeReceipt.js` | The label is the clerk's name; a clean sale ends with the clerk's sale line |
| The radio voice of a station (blockade, strike, grudge note) is "Dock control" or "Yardmaster" | `stationVoiceFor` in `economy.js:411` | Kept: that is the ring's controller on the radio, not the counter |
| Every station's bay behind the Concourse is the same room, same light | `SCENES.berth` and `BERTH_STATION_LOOKS` in `src/render/uiStage.js:85-238` | Seven class looks over the shared berth; the trade hub keeps the shared look, Helios keeps its harbour |
| The Concourse eyebrow says "Blackmarket" and "Trade Hub" | `titleWords(type)` in `src/ui/station/concourseModel.js:47` | The face's own label |
| From outside, stations differ by model only | FX-STATION-LIFE (open) builds shared life | Each kind gets one signature motion readable at the overhead camera (section 6) |

The live Helios frames (`.devshots/play-route/dir-2door-6d0a22e80e/05`, `06`) show the overhead camera:
a station is 60 to 200 px across. Outside, only big rhythmic light reads; words do not. So the words live
at the counter and on the berth board, and the outside gets one large motion per kind.

**53 or 35.** The chart (`SECTORS` in `src/data/sectors.js`) holds 35 stations; runtime berths (the Long
Berth and others through `stationInfoFor`) take the Concourse face and "the duty clerk". Every one of the
35 has a named clerk below.

## 1. The eight faces

| Face id | Label (eyebrow) | Callsign | Types and stations | The counter: role, register | Crowd Hz / gain |
|---|---|---|---|---|---|
| `concourse` | Trade hub | Concourse | `trade_hub` (6) and every runtime berth | Freight clerks at the weigh counter. A till with a pulse: polite, money first, counts out loud. Metaphor: the scale and the stamp | 820 / 0.16 |
| `smelter` | Refinery | Smelter | `refinery` (3) | The pour boss at the assay window. Shouted over the pour; heat, slag, timing; six words if it can | 460 / 0.10 |
| `claim` | Claim | Claim | `mining` (5) | The claim clerk at the dust lock. Dust-tired, counts shifts; wet and dry weight, seals | 530 / 0.10 |
| `plateshop` | Plate shop | Shop | `fab` (2) | The shop foreman at the parts window. Dry, exact, speaks in tolerances; fingers are a unit | 620 / 0.12 |
| `garrison` | Garrison | Watch | `military` except the two customs berths (1) | The duty sergeant at the sign-in desk. Clipped procedure; politeness that is a threat | 980 / 0.055 |
| `customs` | Customs | Desk | `station_customs`, `station_dione_customs` | The inspector with the scanner. Concord law, REF 44-C, mass and declarations; never raises the voice | 900 / 0.05 |
| `backstairs` | Backstairs | Backstairs | `blackmarket` and `black_market` (9) | The fence with no name. Low and sideways; never names the goods; prices are favours | 360 / 0.09 |
| `survey` | Survey | Survey | `research` (7) | The sample clerk behind glass. Hushed, careful, a little afraid of the samples | 720 / 0.065 |

Variety, by kind: the Concourse is bright and busy, the Smelter hot and loud, the Claim dusty and slow,
the Shop cold-white and exact, the Garrison hard and still, Customs clinical blue with a yellow line, the
Backstairs dark with one lamp, the Survey cold green and quiet. No two share a key colour, a sprayed
colour or a rhythm.

## 2. Who is behind the counter (all 35)

Name is what the receipt label and the clerk plate print (at most 16 characters). Role is at most
three words. The object is the one thing they hold; it is printed under the name and the writer leans on it.

| Station id | Station | Name | Role | Object |
|---|---|---|---|---|
| station_helios | Helios Station | Wex | Bay 7 clerk | the ticket spike |
| station_tethys | Tethys Trade Hub | Odile 4410 | freight clerk | a ticket punch on a lanyard |
| station_drift | Drift Market | Penrose 2207 | exchange clerk | a calculator with a cracked screen |
| station_reach | Reach Station | Big Lotte | counter boss | a ledger tied shut with cable |
| station_nereid | Nereid Waystation | Hobb | waystation clerk | a jar of spare fuses |
| station_dione | Dione Exchange | Sabine 0917 | quote clerk | a stopwatch for quotes |
| station_coalition | Coalition HQ | Sgt. Brandauer | duty sergeant | the visitor log on a chain |
| station_customs | Customs Gate | Hale | Gate 3 inspector | the handheld scanner |
| station_dione_customs | Dione Customs | Inspector Amsel | seal inspector | a seal punch |
| station_ceres | Ceres Refinery | Agathe Rusk | pour boss | heat gloves on a hook |
| station_expanse | Expanse Refinery | Teodor Nail | assay window | an ingot for a paperweight |
| station_hyperion_cut | Cut Refinery | Marrow | slag clerk | a jar of slag samples |
| station_beltout | Belt Outpost | Dusty Imre | claim clerk | a stack of assay bags |
| station_depot3 | Refuel Depot | Sister Okoro | fuel cantor | a tuning fork she taps on the fuel line |
| station_hyperion_claim | Cut Claim Outpost | Vance Odum | shift lead | a dust mask round his neck |
| station_rhea_cinder | Cinder Claim | Ruth Kettering | claim recorder | claim stakes in a bucket |
| station_nereid_claim | Shoal Claim | Pike | weigh clerk | a cracked hard hat used as a till |
| station_forge | Forge Foundry | Juno Takacs | shop foreman | a torque wrench |
| station_vesta_outlying_yard | Forge Outlying Yard | Lugs | parts window | a tag gun |
| station_smuggler | Smuggler Den | Nobody | the counter | a cloth over the scale |
| station_io_merc | Mercenary Outpost | Quartermaster | armourer | a crate of mismatched gun parts |
| station_sker | Sker Bazaar | Weigh-Slip Mags | slip seller | a stack of blank weigh-slips |
| station_ashcache | Ruined Cache Station | Clerk Ferro | addendum clerk | a contract missing page 9 |
| station_nyx_march | Nyx Fence | Seen | the fence | a hand lamp |
| station_kepler_scar | Scar Bazaar | Two-Coat Rafe | repainter | a paint can for serials |
| station_eris_margin | Margin Fence | The Margin | the fence | an eraser worn to the metal |
| station_proteus | Proteus Den | Low Tide | the fence | a bucket of serial plates |
| station_eunomia | Eunomia Fence | Corra | seed fence | a seed tray full of fuses |
| station_veil | Research Station Veil | Dr. Annick Sole | sample clerk | a jar labelled DO NOT |
| station_orcus_shadow | Shadow Cache | Brother Lumen | reading clerk | a pen on a chain |
| station_haumea_rift | Rift Observatory | Okafor | instrument clerk | a thermos of cold coffee |
| station_phoebe_echo | Echo Shrine | Keeper Imara | shrine clerk | a bell with no clapper |
| station_triton | Triton Wake Lab | Rourke | lab clerk | long tongs |
| station_sedna | Sedna Survey Post | Auditor 31 | variance clerk | a form in triplicate |
| station_bolus_rib | The Swallowed Rib | Gristle | rib clerk | a rib bone for a pointer |

Fallback for any other berth: name "The duty clerk", no role, object "a rubber stamp".
Canon kept: Wex runs Bay 7 (sheets/characters/wex.md), Hale inspects at Gate 3 (sheets/characters/hale.md).
Kessler, Slate, Drift and Maren Vell stay at the bar (dir.cast-sheets.md); none of them is a counter clerk.

## 3. The words, by face

Tokens: `{short}` = whole cr the pilot lacks, digits grouped with commas; `{item}` = the thing being bought,
no article ("Hull wash", "Fuel Cells"); `{berth}` = 7 in a loudspeaker line (the first bay slot, `BAY_SLOTS[0].berth`) and the slot's own berth (7 or 12) in a bay call;
`{callsign}` = the face's callsign; `{shift}` = the watch name from `stationShiftAt`. Rules for every line:
the clerks' register (build_map "The voice"); sale lines at most 32 characters (they end the receipt
strip); refusal and short lines at most 10 words with `{item}` = "Hull wash" and `{short}` = 40;
loudspeaker lines at most 12 words. Never: thanks, congratulations, "successfully", "Select a", "!",
capitals for shouting, credits (write cr), Line or Massline, wave.

The receipt: label = the clerk's name ("Wex"), line unchanged ("Sold 12 Iron Ore"), detail = the cr and
"as quoted" as today, then ` · ` and the sale line: "+240 cr · as quoted · Weighed, stamped, gone." A partial
fill or a moved price keeps its facts and gets no quip.

Which line plays: sale picks `sale[hash32(stationId, 'sale', seed) % 3]` with seed the receipt id; refusal
and short pick `% 2` the same way with seed the item. Loudspeaker: section 3.9.

### 3.1 Concourse (trade hub)

| Kind | Lines |
|---|---|
| sale | Stamped. It's yours now. · Weighed, stamped, gone. · Receipt's in the tray. |
| refusal | Not on our scale. Not our problem. · Wrong counter. Wrong stamp. Same smile. |
| short | {item}: cash up front. You're short {short} cr. · {short} cr short. The scale noticed first. |
| bell | {shift} has the floor. Counters open. Prices too. |
| inbound | {callsign} {berth}, berth {berth} is clear. Scrape it, buy it. |
| outbound | {callsign} {berth} away. Berth {berth} released. Invoice follows. |
| guarded | Manifest checks are doubled for one visitor. Nobody look. |
| welcome | Your usual berth was swept twice. Somebody tipped. |

Loudspeaker, in order:
1. Bay {berth} reminds pilots that Bay {berth} is not responsible.
2. Unclaimed freight is auctioned at the bell. Mostly to staff.
3. The scale on Apron 3 is accurate. Apron 3 has confirmed this.
4. Lost: one crate, blue, heavy. Finder keeps the paperwork.
5. Brokers are reminded the concourse is not a fence. Officially.
6. Fuel is priced per unit. Units are priced per day.
7. A crate at Gate C is humming. Gate C is closed.
8. Hull wash is available. Several hulls have been noticed.
9. Manifests filed after the bell are filed tomorrow.
10. Concourse lifts are out. The stairs are taking bookings.
11. Pilots sleeping in cockpits will be billed as berths.
12. Today's rates are posted. Yesterday's are collector's items.

### 3.2 Smelter (refinery)

| Kind | Lines |
|---|---|
| sale | Poured and paid. Don't touch it. · Still warm. Mind the ingot. · Out of the mould. Yours. |
| refusal | We melt ore, not excuses. · Not hot enough to buy that. |
| short | Pour's {short} cr short. Metal doesn't wait. · Cash before the ladle tips. {short} cr short. |
| bell | {shift} at the ladle. Last shift, step back from the edge. |
| inbound | {callsign} {berth}, apron's hot. Berth {berth} is clear. |
| outbound | {callsign} {berth} away. Berth {berth} cooling. |
| guarded | One visitor is on the slag list. The slag list is short. |
| welcome | A regular. The good gloves are on your hook. |

Loudspeaker:
1. Pour in ninety seconds. Loose sleeves are reported by the furnace.
2. Hot-work crews: the slag line remembers who crossed it.
3. Smelter {berth} is at heat. Visitors are at risk.
4. Lost glove, left hand, smoking. Owner presumed nearby.
5. Ingots are counted twice. Fingers are counted once.
6. The furnace is not a bin. The furnace disagrees.
7. Today's pour: iron, copper, one lunchbox.
8. Crucible three is cracked. Crucible three has been told.
9. Air in the casting hall is breathable. Mostly breathable.
10. Slag haulers have right of way. Slag haulers have mass.
11. Pour schedule posted. Pour schedule ignored by the pour.
12. The quench tank is not for drinking. Again.

### 3.3 Claim (mining)

| Kind | Lines |
|---|---|
| sale | Weighed dry. Bagged. Gone. · Assay says it's yours. · Sealed. Don't breathe on it. |
| refusal | Rock's not ours to sell. The claim says so. · That's not ore. That's hope. |
| short | Dust costs too. {short} cr short. · Assay's {short} cr more than you. |
| bell | {shift} on the rock. Dust seals, then names. |
| inbound | {callsign} {berth}, berth {berth} clear. Dust is free. |
| outbound | {callsign} {berth} off the rock. Berth {berth} released. |
| guarded | Claim boss has your hull number. On the wall. |
| welcome | Your berth's swept. First time this cycle. |

Loudspeaker:
1. Dust seals stay shut. The dust has opinions.
2. Ore is weighed wet. Pay is weighed dry.
3. Claim markers are not souvenirs. Neither are the crews.
4. Assay crew is at lunch. The ore can wait. It's ore.
5. Lost: one drill bit, eight kilos. Found: a hole.
6. Filters are changed every shift. Lungs are changed never.
7. Hopper {berth} is jammed. Hopper {berth} is being spoken to.
8. Blasting at the top of the hour. Ears, in your own time.
9. Days since a claim jump: four. A record.
10. The scale is calibrated. The scale is also tired.
11. Ore buckets have right of way. Buckets don't brake.
12. Water ration is on the board. The board is dry.

### 3.4 Plate shop (fab)

| Kind | Lines |
|---|---|
| sale | Torqued, tagged, yours. · Fits. I measured twice. · Tagged and off my bench. |
| refusal | Not to tolerance. Not leaving my bench. · We cut plate, not deals. |
| short | {short} cr short. The wrench is patient. I'm not. · Parts are paid before the bolts. {short} cr short. |
| bell | {shift} on the benches. Last shift, put the clamps back. |
| inbound | {callsign} {berth}, cradle {berth} is set. Come in square. |
| outbound | {callsign} {berth} off the cradle. Bench {berth} released. |
| guarded | One hull is on the do-not-weld list. It's on the list. |
| welcome | Your jig's still set. Nobody's touched it. |

Loudspeaker:
1. Tool lockers close at the bell. Count your fingers first.
2. Arc work on Bay {berth}. Look at it once.
3. Torque wrenches are signed out. Torque wrenches are missing.
4. Plate is cut to the millimetre. Arguments to the metre.
5. A hull left on Bench 6 has been improved. Without consent.
6. Welders have right of way. Welders don't look up.
7. The scrap bin is full. The scrap bin is also the stock.
8. Tolerances posted. Tolerances tolerated.
9. The shop is not liable for parts that fit too well.
10. Lost: one jig, square, heavy. It was holding something.
11. Hearing protection is available. So is shouting.
12. Rush jobs cost double. Slow jobs cost twice.

### 3.5 Garrison (military)

| Kind | Lines |
|---|---|
| sale | Logged. Initialled. Carry on. · Issued. Signed for. Yours. · Requisition stamped. Dismissed. |
| refusal | Not on the issue list. Not today. · Restricted. You're not. |
| short | Requisitions are paid in full. {short} cr short. · {short} cr short. The duty book doesn't round. |
| bell | {shift} has the watch. Relief, report. Visitors, stand still. |
| inbound | {callsign} {berth}, berth {berth} assigned. Approach as briefed. |
| outbound | {callsign} {berth} cleared out. Berth {berth} logged empty. |
| guarded | One visitor is under escort. The escort is armed. |
| welcome | A known hull. The gate sergeant nodded. |

Loudspeaker:
1. Visitors remain inside the marked lanes. No exceptions for rank.
2. Weapons are cold on the apron. Tempers likewise.
3. Patrol cutters launch without notice. That is the notice.
4. Lost: one sidearm. Owner on report.
5. The duty officer is available. The duty officer is busy.
6. Inspection at the bell. Polish is not armour.
7. Civilian berths are on the lower ring. As is gravity.
8. Saluting is not required of visitors. It is noticed.
9. Bay {berth} is a restricted bay. Bay {berth} is watching.
10. Drill in progress. If it is not a drill, also drill.
11. The mess closes at the bell. Complaints close sooner.
12. Coffee is rationed. Morale is improvised.

### 3.6 Customs

| Kind | Lines |
|---|---|
| sale | Declared. Duty paid. Carry it. · Sealed under REF 44-C. · Stamped clean. This time. |
| refusal | Declare it or wear it. · That seal isn't ours to break. |
| short | Duty's {short} cr more than you. · Fees before freight. {short} cr short. |
| bell | {shift} at the desk. Seals checked, ledgers swapped. |
| inbound | {callsign} {berth}, lane {berth} open. Hold for weight. |
| outbound | {callsign} {berth} cleared. Lane {berth} closed behind you. |
| guarded | One hull is flagged for a full sweep. Patience is mandatory. |
| welcome | Your manifest has never been short. We noticed. |

Loudspeaker:
1. All mass is declared. Undeclared mass is confiscated mass.
2. REF 44-C is in force. REF 44-C is always in force.
3. Scanner {berth} is calibrated. Pilots are not.
4. Sealed cargo stays sealed. Seals are counted.
5. Fines are payable at the desk. And at the next desk.
6. The amnesty bin is emptied hourly. Into the ledger.
7. Declare weapons, relics and livestock. Livestock includes passengers.
8. Variance over one tonne is a conversation.
9. Queue at the yellow line. The yellow line is long.
10. Customs is not responsible for what the scan finds.
11. Lost property is held thirty days. Then it is evidence.
12. Smiling at the inspector does not change the weight.

### 3.7 Backstairs (black market)

The loudspeaker here is a hushed rasp; the PA never says a name.

| Kind | Lines |
|---|---|
| sale | Never saw it. Never sold it. · It was always yours. · Nobody's. Now yours. |
| refusal | We don't have that. It's behind you. · Not here. Not ever. Maybe Tuesday. |
| short | Favours cost {short} cr more than you. · Short {short} cr. The lamp's going out. |
| bell | {shift}. Lamps down. Mouths too. |
| inbound | {callsign} {berth}, berth {berth}, lights off. Come in dark. |
| outbound | {callsign} {berth} gone. Berth {berth} never happened. |
| guarded | Somebody here owes. Somebody here knows it. |
| welcome | Friend of the house. The good lamp's on. |

Loudspeaker:
1. No names over the public address. That includes yours.
2. Lamps are off for your comfort. Ours too.
3. The scale is covered. Nobody weighs anything here.
4. Berth {berth} was never here. Neither were you.
5. Prices are favours. Favours are prices.
6. Concord is three jumps out. Concord says hello.
7. Lost: one transponder. Finder, keep it off.
8. Serial plates for sale. Also, serial plates sold.
9. Settle your berth before leaving. Or leave faster.
10. The den runs on cash and memory. We have both.
11. Someone's been asking for you. We said nobody.
12. Doors lock at the bell. Doors were never here.

### 3.8 Survey (research)

| Kind | Lines |
|---|---|
| sale | Logged, sealed, signed out. · Handle it like it's listening. · Sample released. Into your care. |
| refusal | Not for sale. Not for anyone. · That's in the cold locker. It stays. |
| short | {short} cr short. Instruments cost more than hulls. · The jar costs {short} cr more than you. |
| bell | {shift} on the instruments. Last shift, seal your benches. |
| inbound | {callsign} {berth}, berth {berth} is clean. It was clean. |
| outbound | {callsign} {berth} away. Berth {berth} going through decon. |
| guarded | Gloves stay on near one hull. You know which. |
| welcome | Your berth's been sterilised. As a courtesy. |

Loudspeaker:
1. Samples travel sealed. If the seal is talking, call containment.
2. The dish is listening. Speak only when spoken to.
3. Cold locker {berth} is at minus forty. Do not hug it.
4. Instrument time is booked. The instrument booked it.
5. A sample in Lab 2 has moved. Lab 2 is closed.
6. Gloves are worn in pairs. Samples are worn never.
7. The survey is not responsible for findings.
8. Lost: one specimen jar, labelled DO NOT. Do not.
9. Quiet hours in the reading room. The readings are loud.
10. Data is backed up twice. Once is in a drawer.
11. Decontamination is mandatory. Decontamination is cold.
12. The relic case is empty. The relic case is humming.

### 3.9 How the loudspeaker turns

`stationPALine(profile, index)`: index 0 is the watch bell, `${stationName}. ` + the face's bell line. Then,
for index 1 and up: when `index % 4 === 2` and the standing is `guarded` or `welcome`, that standing's line;
otherwise loudspeaker line `pa[(hash32(stationId) + index) % 12]`. A station therefore starts its rotation at
its own point, and two stations of one kind never speak in step. Bay calls use `inbound` and `outbound`. The
PA keeps the existing cadence (a line every 32 s, the bell on a real watch edge, the market desk once per
watch), so this changes words, never timing.

## 4. Signs: three officials and the sprayed answer to each

Officials are the clerk placard hand (Bahnschrift Bold Condensed, the hand of Helios's O13-O15); answers
are spray (Ink Free). Modes as in dir.punk-layer.md section 1: `over` strikes the named word and sprays
above it; `under` sprays under, left-aligned; `beside` sprays to the right, tilted +6 degrees.

| # | Official id | Official words | Mode (strike) | Answer id | Answer words | Face |
|---|---|---|---|---|---|---|
| O21 | `off-st-weighed-counter` | ALL FREIGHT WEIGHED AT THE COUNTER | over (COUNTER) | `rep-st-thumb` | THUMB | concourse |
| O22 | `off-st-prices-market` | PRICES SET BY THE MARKET | over (MARKET) | `rep-st-markup` | MARKUP | concourse |
| O23 | `off-st-unclaimed` | UNCLAIMED FREIGHT BECOMES STATION PROPERTY | under | `rep-st-so-did-we` | SO DID WE | concourse |
| O24 | `off-st-hot-work` | HOT WORK IN PROGRESS | under | `rep-st-cold-pay` | COLD PAY ON FRIDAY | smelter |
| O25 | `off-st-slag-property` | SLAG IS COMPANY PROPERTY | beside | `rep-st-so-was-rosko` | SO WAS ROSKO | smelter |
| O26 | `off-st-one-crew` | ONE POUR. ONE SHIFT. ONE CREW. | over (CREW.) | `rep-st-less` | LESS. | smelter |
| O27 | `off-st-claim-registered` | CLAIM REGISTERED. KEEP OFF. | under | `rep-st-filed-first` | WHO FILED IT FIRST | claim |
| O28 | `off-st-dust-seals` | DUST SEALS SHUT AT ALL TIMES | under | `rep-st-lungs` | OUR LUNGS AREN'T | claim |
| O29 | `off-st-quota-met` | QUOTA MET THIS SHIFT | beside | `rep-st-whose-scale` | BY WHOSE SCALE | claim |
| O30 | `off-st-tolerance` | TOLERANCE 0.1 MM | beside | `rep-st-ours-is-zero` | OURS IS ZERO | plateshop |
| O31 | `off-st-count-fingers` | COUNT YOUR FINGERS BEFORE SIGNING | under | `rep-st-ten-nine` | TEN. NINE. EIGHT. | plateshop |
| O32 | `off-st-tools-signed` | ALL TOOLS SIGNED OUT | under | `rep-st-never-back` | AND NEVER BACK | plateshop |
| O33 | `off-st-marked-lane` | VISITORS STAY IN THE MARKED LANE | under | `rep-st-or-what` | OR WHAT | garrison |
| O34 | `off-st-protects-commerce` | THE COALITION PROTECTS COMMERCE | over (COMMERCE) | `rep-st-itself` | ITSELF | garrison |
| O35 | `off-st-salute` | SALUTE THE FLAG | beside | `rep-st-which-one` | WHICH ONE | garrison |
| O36 | `off-st-declare` | DECLARE OR FORFEIT | beside | `rep-st-or-wear-it` | OR WEAR IT | customs |
| O37 | `off-st-inspection` | INSPECTION PROTECTS THE LANE | over (LANE) | `rep-st-inspector` | INSPECTOR | customs |
| O38 | `off-st-variance` | NO VARIANCE OVER ONE TONNE | under | `rep-st-twelve-four` | 12.4 T WENT THROUGH | customs |
| O39 | `off-st-no-weapons` | NO WEAPONS BEYOND THIS POINT | beside | `rep-st-left-one` | LEFT ONE BY THE DOOR | backstairs |
| O40 | `off-st-decommissioned` | THIS STATION IS DECOMMISSIONED | over (DECOMMISSIONED) | `rep-st-open` | OPEN | backstairs |
| O41 | `off-st-serials` | SERIAL NUMBERS MUST BE VISIBLE | under | `rep-st-which-ones` | WHICH ONES | backstairs |
| O42 | `off-st-samples-sealed` | SAMPLES TRAVEL SEALED | under | `rep-st-so-did-marta` | SO DID MARTA | survey |
| O43 | `off-st-do-not-tap` | DO NOT TAP THE GLASS | beside | `rep-st-taps-back` | IT TAPS BACK | survey |
| O44 | `off-st-relic-handling` | RELIC HANDLING: AUTHORISED STAFF | under | `rep-st-handles-you` | IT HANDLES YOU | survey |

Where they appear. **Inside** (the counter wall): the Concourse window shows one pair, official and answer,
chosen by `hash32(stationId, Math.floor(simTime / 600)) % 3`: a different sign each world day, so return
visits read new paint. **Outside** (the berth board FX-STATION-LIFE builds): the face's three officials in
turn, one per 90 s, **alone**: outside, only Helios's lip is answered (dir.punk-layer.md 3.4, kept).

Paint, per face (official / answer; no answer colour repeats another face or any punk-layer place):

| Face | Official | Answer |
|---|---|---|
| concourse | cream `0xe8dcc0` | lime `0xb6e34a` |
| smelter | slate `0x9a948a` | white-hot `0xfff1c9` |
| claim | dust `0xc9b27c` | safety green `0x3fd46a` |
| plateshop | steel `0xb8c4d0` | arc violet `0xa98bff` |
| garrison | white `0xe9edf2` | duty red `0xff4a3a` |
| customs | customs white `0xe9e2cf` | line yellow `0xffd84a` |
| backstairs | faded `0x8f8a80` | UV purple `0xc04dff` |
| survey | clinical `0xdfeaff` | lab mint `0x4dffd2` |

The sign plate on the window: 360 px wide at most, plate `#1c1f24` at 0.82 alpha, 2 px border `#3a3631`,
four 4 px rivet dots at the corners, rotated -1.5 degrees, top-left of the window 24 px in from the
window's left edge and 16 px under its top. Official: `"Bahnschrift", "Arial Narrow", sans-serif`,
`font-stretch: condensed`, weight 700, 22 px, letter-spacing .06em, the face's official paint. Answer:
`"Ink Free", "Segoe Print", cursive`, 26 px, the face's answer paint, `text-shadow: 0 0 4px` the same colour
at 35 percent (overspray). `over`: a 3 px bar in answer paint through the struck word, the answer above it,
rotated -4 degrees; `under`: the answer under the official, left-aligned, rotated -4 degrees; `beside`: to
the right, rotated +6 degrees. No animation. `aria-label` reads "Sign: <official>. Sprayed under it:
<answer>." Contrast on the plate is 4.5:1 or better for every colour above.

## 5. The bay behind the glass

The berth stage (`SCENES.berth`, `src/render/uiStage.js:85`) is one dock interior with three practicals and
two props (gantry, container rack). Each face lays a class look over it; Helios's station look
(`BERTH_STATION_LOOKS.station_helios`, harbour plate, 3200 K) still lays over the Concourse look on top.
Camera, hull seat and the practicals' positions never change. Key and practical numbers multiply the base
(key 3.8; practicals 70, 46, 34).

| Face | Interior prop | Key colour x scale | Fog colour x density scale | Practicals (colour x scale, base order) | Prop slot A (fit 26, replaces the gantry) | Prop slot B (fit 11, replaces the rack) | The room |
|---|---|---|---|---|---|---|---|
| concourse | (shared) | (shared) | (shared) | (shared) | (shared) | (shared) | the shared bay: warm, busy, clean |
| smelter | `place_dock_interior_grit` | `0xff9a4a` x 1.15 | `0x2a1206` x 1.4 | `0xff6a1a` x 1.4, `0xffb070` x 0.7, `0xff3a0a` x 1.2 | `place_radiator_bank` | `place_slurry_tank` | furnace light from below, smoke-thick |
| claim | `place_dock_interior_grit` | `0xffc070` x 0.9 | `0x2a2416` x 1.8 | `0xffb45e` x 1.0, `0xd9a23a` x 0.8, `0xffcf8a` x 0.6 | `place_worklight_tower` | `place_ore_bulk_container` | sodium through dust, nothing sharp |
| plateshop | `place_dock_interior` | `0xdfe8ff` x 1.1 | `0x101826` x 0.8 | `0x9db8ff` x 1.3, `0xffd8b6` x 0.6, `0x7a9cff` x 0.8 | `place_repair_scaffold` | `place_parts_rack` | cold arc-white, crisp edges |
| garrison | `place_dock_interior_military` | `0xf0f4ff` x 1.2 | `0x0a1220` x 0.6 | `0xff3b30` x 0.5, `0xcfe3ff` x 1.0, `0xcfe3ff` x 0.6 | `place_sensor_mast` | `place_hull_rack` | hard white, one red duty lamp, still |
| customs | `place_dock_interior_military` | `0xe6f2ff` x 1.15 | `0x0b1626` x 0.7 | `0x5ad1ff` x 1.2, `0xe9e2cf` x 0.7, `0xffd84a` x 0.5 | `place_customs_pylon` | `place_cargo_pod_hazmat` | clinical blue, the yellow-line lamp low |
| backstairs | `place_dock_interior_grit` | `0xffa860` x 0.45 | `0x0d0a12` x 1.3 | `0xffb05a` x 1.6, `0x8a3cff` x 0.3, third black `0x000000` x 0.01 (never 0: the stage skips a zero practical, which would change the light count and compile a new shader) | `place_illicit_transfer_frame` | `place_scrap_cage` | dark; one hand lamp does the lighting |
| survey | `place_dock_interior` | `0xd8fff0` x 0.9 | `0x061a1a` x 0.9 | `0x65dbff` x 1.0, `0x9affd8` x 0.7, `0xdfeaff` x 0.5 | `place_observation_blister` | `place_cold_locker` | cold green-white, quiet |

All fifteen props are committed parts under `assets/ships/release/parts/places/` and indexed in
`src/render/assetIndex.json`. Tradeoff, variety against load: a first dock at a new kind decodes three new
GLBs (280 to 900 KB each; `place_ore_bulk_container` is the largest at 896 KB) under the existing berth prewarm; the stage was already sized
for three props, so the frame cost is unchanged.

## 6. Life seen from outside

FX-STATION-LIFE (open) builds the shared life: sleds, a crate arm, a welder, window rows, the berth board,
the dark black-market lamps, the Wanted floods. Its per-face numbers, read from
`STATION_FACES[face].outside` (see Changes):

| Face | `sleds` | `windowsLit` | `flood` | `welders` | Board (`signs`) |
|---|---|---|---|---|---|
| concourse | 3 | 0.45 (Helios 0.33, punk-layer) | `0xffd49a` | 1 | O21-O23, one per 90 s |
| smelter | 2 | 0.25 | `0xff8a3d` | 1 | O24-O26 |
| claim | 2 | 0.20 | `0xffb45e` | 0 | O27-O29 |
| plateshop | 2 | 0.35 | `0xdfe8ff` | 3 (arc violet `0x9db8ff`) | O30-O32 |
| garrison | 1 | 0.60, whole rows only | `0xf0f4ff` | 0 | O33-O35 |
| customs | 1 | 0.50 | `0xe6f2ff` | 0 | O36-O38 |
| backstairs | 2 | 0.08 | off (the one hand lamp, item 6) | 0 | O39-O41 |
| survey | 1 | 0.30 | `0x65dbff` | 0 | O42-O44 |

On top, each kind gets **one signature** the overhead camera reads at 60 px (new module
`src/render/stationClassSignature.js`; additive quads with the beacon lamp's material signature, so no new
shader compiles; one draw per signature (six for the claim's buckets); no dynamic lights; `r` is the station's
radius; `top` is the model's top, measured once, and every quad rides 0.02 r above it so the hull never hides
it; motion runs on `simTime`, so stills are repeatable):

| Face | Signature | Numbers |
|---|---|---|
| smelter | **The pour.** The hopper mouth flares | quad 0.35 r x 0.18 r at local (0.55 r, top, 0.2 r), `0xff6a1a`; every 24 s from t mod 24 = 0: rise 1.5 s (smoothstep) to 1.6, hold 3 s, decay 4 s (exp, k = 0.9), rest at 0.15 |
| customs | **The scan bar.** A bar sweeps the station's mouth | a strip 0.05 r wide and 0.6 r long at local (x, top, 1.15 r), `0x5ad1ff` at 1.4, x sweeping -0.8 r to +0.8 r in 1.2 s, every 12 s; hidden between sweeps |
| survey | **The blink.** One cold lamp on the dish | 0.08 r square at local (0, top, 0), `0x65dbff` at 1.8, on 0.12 s every 4 s |
| garrison | **The searchlight.** A pale wedge sweeps the approach | wedge 2.4 r long, half-angle 7 degrees, from local (0, top, 0.9 r), yaw 40 sin(2 pi t / 8) degrees, `0xe8f0ff` at alpha 0.22 |
| claim | **The ore line.** Six buckets ride a loop round the rock | six boxes sharing one geometry and one unlit material `0x4a4238` (no per-station buffers to free), 0.06 r, on an ellipse (1.25 r, 0.9 r) at y 0, 0.12 rad/s, spaced 60 degrees |
| concourse, plateshop, backstairs | carried by FX-STATION-LIFE: the departure board, three arc welders, the one moving hand lamp | (no new mesh) |

Reduced motion: the pour rests at 0.15, the scan bar and the blink hide, the searchlight holds at 0 degrees,
the buckets stop where they are.

## 7. Tradeoffs, settled

- **One sign per visit, not three.** A wall of three plates is a paragraph; one plate is a glance. Return
  visits (a new world day) show the next sign: discovery, not a lesson.
- **Words at the counter, light outside.** At the overhead camera a station is 60 to 200 px, so outside
  the kind is told by one big motion, never by text the pilot cannot read.
- **Answers inside only.** The punk layer's restraint (only Helios's lip is answered outside) stands; the
  counter wall is where the crews talk back.
- **Named clerks per station, words per kind.** Thirty-five names cost a table; per-station line banks
  would cost thousands of lines and blur the kinds. A kind is learned from its words; a station is
  remembered by its clerk and the object in their hand.
- **Officials in the atlas, answers out.** The atlas has about 680 free rows; 24 placard officials take
  about 512. The 24 station answers are drawn only by the Concourse (DOM), so they carry `"atlas": false`
  and stay out of the texture.
- **Signatures are additive quads on `simTime`.** No dynamic lights on the Intel iGPU, one draw per
  signature, the beacon lamp's already-compiled material, deterministic for stills.

## 8. The jobs (group `station-faces`)

| Id | Board | p | Builds |
|---|---|---|---|
| CONTENT-STATION-FACES-DATA | ember | 21 | `src/data/stationFaces.js`: faces, clerks, words (sections 1-3, 6 numbers) and its test |
| CONTENT-STATION-PA | ember | 22 | the loudspeaker and bay calls from the faces (3.9) |
| CONTENT-STATION-COUNTER-WORDS | ember | 22 | short and refusal lines at the market and five service desks, spoken on comms |
| CONTENT-STATION-SALE-RECEIPT | ember | 23 | the receipt is labelled with the clerk's name; a clean sale ends with their sale line |
| FX-STATION-CLERK-PLATE | ui | 23 | Concourse eyebrow names the kind; the clerk, role and object under the station name |
| FX-STATION-SIGN-CELLS | art | 24 | O21-O44 and their answers in the punk library; officials packed into the atlas |
| FX-STATION-SIGN-WALL | ui | 25 | one sign pair on the Concourse window (section 4) |
| FX-BERTH-LOOKS-CIVIL | art | 27 | class looks: survey, garrison, customs (section 5) |
| FX-BERTH-LOOKS-CREW | art | 28 | class looks: smelter, claim, plateshop, backstairs |
| FX-STATION-SIGNATURE-GLOWS | art | 29 | the pour, the scan bar, the blink |
| FX-STATION-SIGNATURE-MOVERS | art | 30 | the searchlight, the ore line |

## Changes to existing rows (the lead applies these)

- **CONTENT-VOICE-STATIONS**: drop `src/data/stationLife.js` from its files (CONTENT-STATION-PA owns that
  file's words). The six economy.js copies it lists (catalog :11991, :12009, :12020, :12021, :12031, :12034:
  munitions, hull wash, bribe, cargo policy, insurance, survey fix) are built by CONTENT-STATION-COUNTER-WORDS;
  strike them. It keeps the bombs.js copy (catalog :11662, `src/systems/bombs.js:932`): add that file to its
  files and word it `counterLine(dockedStationId, 'short', { short: cost - credits, item: def.name })` from
  `src/data/stationFaces.js`. Add dependsOn CONTENT-STATION-FACES-DATA.
- **FX-STATION-LIFE**: add dependsOn CONTENT-STATION-FACES-DATA and FX-STATION-SIGN-CELLS. Every per-station
  number it uses comes from `stationFaceFor(stationId).outside` (`sleds`, `windowsLit`, `flood`, `welders`;
  section 6 table) and the board's three officials from `stationFaceFor(stationId).signs`. Item 4 at Helios (`station_helios`) lights one window in three (punk-layer ask).
  Item 5 at every station but Helios shows the face's `signs` officials alone, one per 90 s, built
  with `buildPunkDecalGeometry` in the face's official paint (section 4); Helios keeps O13-O15 answered on
  its lip. New item 8 (the punk layer's ask of this job): Helios's station body carries `patch-paintover`
  patches only, grey `0x8a8d90`, two to four per face, never with words.
- **LIFE-61** (stationLife.js, stationArrival.js): no change; it lands after CONTENT-STATION-PA and keeps
  the face words.

## Disagreements (building on the call anyway)

- The packet says 53 stations; the chart holds 35, and runtime berths take the Concourse face. Every chart
  station has a clerk.
- The punk layer reserves sprayed answers outside for Helios. Crew kinds (claim, smelter, backstairs) would
  earn outside answers too; kept as the punk layer called it, and the answers live at the counter.
- The garrison keeps the existing callsign "Watch"; the customs desk is split from it by station id rather
  than by a new chart type, so `src/data/sectors.js` (seven open writers) is not touched.
