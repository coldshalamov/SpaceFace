# 05 — Adventure: from hired hand to the thing everyone's afraid of

**Director, 2026-11-18.** The owner's arc: *labour → capital → god-tier combat in a world at war.*
Docs 13–17 (jobs, outposts, arenas, the story, the ladder) stay the content. This page adds the spine
the owner described and fixes how the parts that exist present themselves.

## 0. The arc

| Stage | Hours (target) | You are | You earn by | You want next | The moment |
|---|---|---|---|---|---|
| **Hired hand** | 0–2 | the new hauler with a rope | jobs, bounties, trade runs, salvage, laser mining | your first Rope head, a second gun, Class II | the raider into the rock; a first paid job |
| **Prospector** | 2–5 | a miner who knows rocks | the rover: cherry-picking the valuable vein | your first claim | the scan that shows platinum under the iron |
| **Owner** | 4–15 | owner of one to three working rocks | your yard's output, plus work | drones, defences, a heavier hull | the first night your yard runs while you're away |
| **Power** | 12–30 | a feared independent | yard income, heists, war contracts | the Swarm favourites, earned | bolting the Tumbler onto your hull |
| **Influence** | 25+ | a faction's problem | the war, your own lanes, raiding theirs | an ending | the warfront moves because of you |

The yard arrives when labour starts to repeat (about hour 3–4), not at hour 12 (doc 17 §2 is amended
here). Doc 17 §4's "hours" table otherwise stands.

---

## 1. Labour — Freelancer's familiar jobs, all physical (ruling R2)

| Work | What it is | What makes it physical |
|---|---|---|
| **Jobs** | Doc 13's written town jobs and heists | already authored around the rope |
| **Bounties** | a named target in a named place | a fight in a place with things to throw |
| **Trade** | buy low, sell high between stations | cargo is **mass**: a full hold makes you heavy (you swing differently, you win collisions); big lots are towed pods; routes carry interceptors; contraband draws customs |
| **Piracy** | crack a hauler, take its pods | guns or Breaker to split the pods loose, the Rope to carry them, law heat to outrun |
| **Salvage** | wrecks — yours, others', old battles | pods and chunks first; Tear (Rope Class VI) pulls whole parts off later |
| **Laser mining** | quick and random | the rock's mix comes out of the beam (§2) |

- **Every kind of work pays within a third of every other** per hour at the same stage (doc 17 §2).
  Measure with the economy bench (`06` §5) before tuning prices.
- **No job is a menu plus empty travel.** If the route between two places has nothing on it, the job
  is not offered until it does.

## 2. The graduation: laser → rover

The owner's mechanism exists in code: the laser cuts a weighted random mix from the rock's ore table
(`src/data/mining.js` `oreTable`, `02` C10). It is untaught. Make the graduation a moment:

1. Early on you can only mine one or two materials, so the laser is all you need.
2. As the Industry branch opens more materials, the valuable one becomes a quarter of what the laser
   brings up; your hold fills with cheap stuff.
3. The scanner's assay shows a rock's strata from space before you commit:
   *"Iron at the surface · platinum deep · two gas pockets."*
4. A job teaches the switch: Kroll at Ceres pays only for copper.
5. **The rover:** you set down on the rock and the camera dives into a lit cut-away (§3). You dig
   exactly to the vein you want.

## 3. Inside the rock — the board (ruling R4)

The law exists (`src/data/sites.js`: every machine reads its 8-cell contact ring; matrix, basalt, ore
veins as annuity or lump, gas as power or feedstock). The presentation and feel do not (`02` C5, C6).

### 3.1 How it looks

- **Dark inside, lit by you.** The rover's lamp is the main light; machines glow and light the rock
  around them; gas pockets glint; ice refracts the lamp. This is the most natural showcase in the game
  for "light that lands" (`07`).
- **Real geology, not a tiled photo.** Strata as bands that follow the rock's curve, veins that branch
  and thin, pockets with membranes, fracture lines in basalt. The grid appears only as a faint overlay
  while placing. Replace the repeated rock texture with visible seams.
- **The rock's silhouette is its own** (not a rectangle with ragged edges), so every claim is
  recognisable.

### 3.2 How it feels

- The rover moves at ~0.12 s per cell with acceleration (today `MOVE_CRUISE_INTERVAL_S` 0.24 s in
  `src/systems/drill.js`). Digging resists by material — matrix fast, basalt slow — with debris and
  sparks. No credit charge per move.
- One objective line. The tool bar shows only what you can build now.

### 3.3 The rules the board teaches (owner's sentences, built on `sites.js`)

| Block | Left in place it… | Dug out it gives… |
|---|---|---|
| **Matrix** ("dirt") | feeds silicate to touching extractors; lets a bigger chamber stand next to it | silicate |
| **Basalt** | anchors turrets; machines touching it shrug off raid damage | mineral mass, slowly |
| **Ore vein** | pays its ore forever to a touching extractor (the annuity) | a lump of ore now |
| **Gas pocket** | powers a touching generator; feeds refineries | a vent — it blows if you drill it carelessly (the tells exist) |
| **Ice** | cools a touching refinery or fabricator so it runs twice as fast | water |
| **Crystal / copper vein** | carries power through solid rock along its length, no cable | crystal / copper |
| **Buried wreck** (rare rocks) | an intact reactor powers everything you tunnel to it | salvage |

- **Chains, not conveyors.** Machines joined by a dug corridor share power and stock. The chains the
  owner described: gas pocket → generator → refinery → fabricator; generator → turret shaft →
  surface turret; extractor → hopper → dock port.
- **Bring it or dig it.** Machines are built from what the rock gives you or what you carry in your
  hold; the special parts (control units) are bought at stations, so hauling matters.
- **Backfill.** Carry synthetic blocks (made at a fabricator or bought) and refill cells you dug out —
  restoring a contact you wasted when you strip-mined like a noob.
- **Persistence.** Unclaimed rocks regrow slowly (`DRILL_GEOMETRY_RECOVERY_PER_S` exists); claimed rocks
  never regrow and never reset.
- **Readable consequences.** Hover a machine and its contacts light with what each gives. Hover a cell
  with the drill and the board says what digging it costs a nearby machine.

## 4. The yard outside — a place you fly to

A claimed rock looks claimed from the cockpit: lamps in the rock, a dock port, a hopper visibly
filling, a derrick, turrets standing on the shafts you drilled to the surface (they fire in 3D space),
transport drones leaving on a lane to the nearest station, security drones circling.

- **Fortify comes home.** Swarm's Fortify devices (Gravity Beacon, Repulsor Pylon, Tesla Pair, Kinetic
  Turret, Reflector Fin — `src/data/swarmFortify.js`, `02` B16) become yard defences you **tow into
  place** with the Rope.
- **Raids.** When your stock is worth stealing and your defences are thin for the sector, someone
  notices: Static says so on the radio, then a **named Swarm round is fought on your ground** with your
  lane, your traps and your turrets (doc 17 §6). Win and the wrecks go in your hopper; lose and one
  module is damaged, never the whole yard. If you are elsewhere, your defences fight without you and
  the result is written into the yard (wreckage, a scorched module) for you to see when you return.
- **Retired screens:** Base Operations and Automation (`02` C7, C8). What they showed moves to the yard
  itself, to a Chart layer "My works" (one icon per claim: producing, raided, stalled), and to a
  dock-side line when you land: *"Your drones brought in 340 copper — 6,800 cr."*

## 5. Money from capital — no ceiling, real risk

`src/systems/automation.js:18` routes passive income through one global token bucket (~113 cr/min,
~6.8 k cr/hour, shown as "shared ceiling" and "cap load" — `02` C8). That ceiling makes the owner's
"really get powerful" impossible. Replace it with limits a player can see and fight:

1. **Drones carry finite loads** on real lanes, and lanes can be intercepted. Loss rate follows sector
   danger. Security drones and escorts cut it.
2. **Upkeep** — fuel, repairs, and the parts that wear.
3. **Markets saturate.** Selling 500 units of iron at Helios drops its price there; prices recover over
   time and differ by station, which keeps trade routes alive.
4. **Raids** (§4).

Target: a well-built yard in a dangerous sector earns three to five times what labour pays by hour
ten. A self-running yard is the "Vice City business" feeling — and it exists to pay for the fight.

## 6. The god-tier, earned

Each Swarm favourite has an **Adventure story**, not a shop row:

- **The Tumbler** (the gravity-blast long gun, `03` §10): a prototype in a vault aboard a derelict in
  a frontier sector — a heist.
- **Forged guns:** a Vesta job plus materials your yard produces (doc 11 §7).
- **Bends:** Zell at Sker, or earned from a town's people.
- **Heads:** the first under 5,000 cr (doc 17); the story heads from places.
- **Heavy hulls:** bought, or taken — and a heavy hull changes how the rope plays (`03` §2).
- **The unlock is staged.** In the hangar the part is bolted onto your hull where everyone can see it;
  Static mentions it; the next town has noticed. Then the places that beat you in hour two become your
  playground.

## 7. The world at war

- **Factions: fourteen become four or five that matter** (`src/data/factions.js` lists 14 at
  301d3fb074). The rest become local colour inside those. Each faction holds lanes and stations; a
  warfront between two of them moves.
- **Your yard can supply a side.** Deliveries strengthen that side's patrols in neighbouring sectors.
- **Heat, GTA-style.** Law answers in tiers — a patrol, interceptors, a cutter, a capital ship — and
  the Ghost branch (`03` §11) is how you shake it.
- **Heists** (doc 13) are the set pieces; stealth is how the clever player does them.

## 8. The first hour (with doc 20)

Doc 20's storyboard and D6 stand. The ledger's findings (`02` C1) add:

- **The opening is not empty.** Stage it within sight of Helios's lights (today the opening is
  ~1,100 WU from the station), with working traffic doing jobs, so the first minutes look like a busy
  harbour at golden hour (README ruling 2).
- **One voice.** The stale "Latch the loose rock." line, world news ("OFFICIAL DENIAL") and the
  "Overhead | Circuits" control are silent during lessons.
- **Every verb from the start (R7),** each introduced by a situation, never by a gate.
- **The claimed-salvage beat waits for the player's choice** before any heat or theft fires (ACCEPT-07).

## 9. Death makes a job (doc 10 D8)

Your wreck and cargo stay where you died; you wake at the nearest berth with a line to the wreck; a
salvor is already heading there. Unchanged; inspect it (`02` C17).

## 9A. Director's pass · 20 December 2026

A review of every Adventure system against this page found the same thing in each: the systems
exist, and almost nothing in the first hours makes a pilot want the next one. This section is the
missing connective design. **Since 22 December [the world pages](world/README.md) are the plan for every place in it, and they win over this section.** Each part names its jobs in [the work list](../../plans/first-hour/fh2-jobs.json).
Names follow the [build map glossary](../../build_map.md#the-whole-game-area-by-area): Rope, Wanted, relic, the lane.

### 9A.1 The spine: where the powers come from

The owner's vision: old alien technology, pure or reverse-engineered, enters the game and grants the
powers. Today the story is paperwork about weights and nothing in it gives a power. The call:

- **The old technology is matter that weighs more near other pieces of itself.** That is why Contract
  47-A's cargo does not match the scale. It is why the pilot's ship can move anything: its Rope core
  is a piece. It is why a parolee was handed that ship: somebody wants a piece flown around until
  the scales move.
- **This sits on the canon.** The sealed hull fragments filed under REF 44-C and the 3.1 kg
  "unclassified composite" on the pilot's own manifest
  ([the Vethari](../../docs/worldbuilding/story/VETHARI.md)) are pieces. The call here adds what a
  piece does in the pilot's hands.
- **A relic is a found piece. Fitting one changes what one power does.** No new currency and no new
  tree. A relic rides the power it changes and is listed under that power on the Rig. It shows on the hull.

| Relic | Changes | What the pilot can now do |
|---|---|---|
| The Filament | the Rope | A taut Rope is a live wire. A hostile crossing it is stunned and burned. The cable shows a white core. |
| The Coupler | Pin | A pinned ship is chained to its stake. Rope the stake and you swing the ship. |
| The Equation | Pull | One Pull becomes a volley: what arrives is thrown on through. |
| The Handshake | Telekinesis | Two separate groups held at once, thrown to two places. |

- **The first relic is in the first hour.** A dead hull one flight from Helios on the Ceres side. The
  clue is something a pilot can see: loose rocks hang in a line toward it. It is cut free with the
  verbs: rope the housing and pull, or throw a rock through it.
- **The Pit is the shop window.** The same Filament is a Swarm legendary, so a Swarm player has
  already wanted it.
- **Carrying relics makes you interesting to the law.** Each fitted relic adds one point of variance.
  A lawful scan of a ship with variance and no paperwork raises "Unweighed cargo", with an amber
  warning first so the pilot can run. A fence sells a Variance Adjustment, one sector at a time.
- **After the first, a relic is never on the lane.** Traffic, patrols and scans all live on the lane,
  so whoever hid the old technology hid it out of the way. Your pointer leans toward a piece before you see it. A relic site off the lane shows a small up or down chevron on the chart once a rumour
  or a scan names it. This is the story reason the world has height.

Jobs: CONTENT-RELIC-SPINE, CONTENT-RELIC-BENDS, SIM-RELIC-VARIANCE, CONTENT-RELIC-BELOW.

### 9A.2 The first shift, beat by beat

One opening, one voice, one job at a time. Today two openers run on top of each other, four voices
speak in the first twenty seconds and the first dock offers four threads at once.

| When | What happens | What the pilot now knows | Jobs |
|---|---|---|---|
| 0 to 2 min | Awake near Helios's lights with KAEL on the radio. Fly. Rope the loose load. Bring it in. | The Rope, and that mass decides who moves | PLAY-ONE-OPENER |
| 2 to 5 min | The first frame of Helios is a picture. A hauler's tow has snapped: rope its load to the dock arm for 200 cr, or keep the load. | The world has people who want things, and a choice with a price | FX-HELIOS-FIRST-FRAME, CONTENT-HELIOS-WANTS |
| 5 to 10 min | Docking is an approach. One clerk, one job: the first 47-A ticket. | The clerks' voice. One thing to do | FX-DOCK-APPROACH, PLAY-ONE-OPENER, CONTENT-BRIEFS-IN-VERBS |
| 10 to 20 min | The first ticket: a cargo that will not weigh what its papers say. The reward arrives with a reveal and a line from the giver. | Something is wrong with the weight. Story pays in parts | CONTENT-STORY-PAYS |
| 20 to 30 min | A quiet fixer is now at the bar. The second ticket is turned in and the dockmaster offers a rock for 600 cr: "Nobody wants it. That makes it yours." | There is an outlaw's door and a builder's door, both at the first station | PLAY-OUTLAW-HOUR, CONTENT-FIRST-CLAIM-HELIOS |
| 30 to 45 min | A dead hull with scrappers all over it. You pull [the coil](world/blocks/pointer.md) out on your Rope and it runs up the line to you. | Where the powers come from, and that KAEL is still out there | CONTENT-RELIC-SPINE, CONTENT-PEOPLE-RETURN |
| 45 to 60 min | The fixer's sealed crate to Ceres. A patrol hails. Run, and hear "Lost them." A fitting is marked as the thing being saved for. | Being wanted is survivable and fun. There is always something to buy next | PLAY-OUTLAW-HOUR, CONTENT-MID-SHELF |
| Hours 2 to 3 | The Cathedral at Ceres, entered through the Mill. The Sweep. The lower deck of the Morrowglass, and the second relic below it. | The world has wonders, and places you can only fly down into | FX-SECTOR-WONDER, CONTENT-TWO-VIEW-JOBS, the vertical jobs in 9A.5 |

Story jobs are told in things you do, by people. No units, codes or form numbers in a beginner's
first hour. Radio is sentence case, three short lines at most.

### 9A.3 Outlaw life

The pitch is an outlaw career, and today every fence is two sectors away and Helios answers a first
offence with three ships in a second.

- **A fence at Helios**, at the station bar, once the first ticket is in. Her first job is one sealed
  crate to Ceres.
- **The law answers in steps:** a hail and a fine; one patrol; interceptors; a cutter only for a pilot
  who stays and fights. Each step is announced before it arrives.
- **Getting away is an event.** Break line of sight long enough and the game says "Lost them." Wanted
  cools from there.
- **A fourth career, the Runner**, offered by the fence, in the same six-step shape as the day jobs:
  from a sealed crate, to lifting a tagged load off a moving hauler with the Rope, to running a
  customs line with a relic aboard, to breaking a ship out of impound, to hitting a convoy.

Jobs: PLAY-OUTLAW-HOUR, CONTENT-OUTLAW-LADDER.

### 9A.4 People and the world between them

- **People remember.** One sheet per named character says who they are, what they want and how they
  talk. A second visit never repeats the first. KAEL calls back after the first relic, the first time
  the pilot is wanted, and the first claim. (CONTENT-PEOPLE-RETURN)
- **Helios has four ships that each want something** the pilot can change, started by flying near
  them, never by a menu. (CONTENT-HELIOS-WANTS)
- **A jump is something you ride.** The gate's arms close on the hull, it winds, and the ship is fired
  down a lane with the destination growing ahead. The pilot may roll and slide in the lane. The
  loading hides behind it (R27). (FX-GATE-TRANSIT)
- **A find opens somewhere or bolts on.** In order of preference a discovery pays with a place, a
  part, a person, a look. Credits only as the last resort. (CONTENT-FINDS-OPEN-DOORS)
- **Every sector has one wonder,** and the canon already names them
  ([sector wonders](../../docs/worldbuilding/sheets/worlds/sector-wonders.md)). The rule this pass
  adds: a wonder moves, can be seen from the gate, can be flown to and touched, and answers one verb.
  Helios has [the roofs](world/blocks/helios.md), where whatever you drop is caught and sold back to you. Ceres has the Cathedral; its mouth is the Mill, rock halves grinding on a shared orbit
  with a gap a ship can thread. Vesta has [the river of metal](world/blocks/vesta.md), a trench you fly
  flat out, and it gives back what you throw in. (FX-HELIOS-FIRST-FRAME, FX-SECTOR-WONDER)
- **Salvage is done with your hands.** A hulk has seams. A thrown rock, a ram or a Bomb opens one and
  spills its parts as bodies. A panel can be roped and pulled free. (PLAY-SALVAGE-BY-HAND)

### 9A.5 Two views, and places above and below

The owner's pillar: there are two views, and behind the ship you can fly up and down, which from above you
can't. So parts of the world are found only that way. It is ordinary flying and never a prompt or an event. The two views are a pair. Overhead, the cursor is a hand over the whole
room. Behind the ship, it is one opponent, guns forward, speed and the roll (`03` section 12). The
game never changes the view for the pilot (R23). A place or a job can make one view the smart choice.

- **Height is everywhere in Adventure, behind the ship** (the owner, 22 December). Each sector is one big volume, and a
  place with floors and roofs is a smaller one inside it. From above the game stays flat, and so does Swarm
  ([two views](world/blocks/ground.md)). Traffic and loose things keep to the lane until something moves them off it.
- **Two keys move the ship up and down** behind the ship, under the left hand: up to 32 units a second, reached at 64
  and braked at 80, with the hull pitching up to 24 degrees. Releasing holds altitude. **To climb fast you point the nose
  up** (PLAY-CLIMB-WITH-THE-NOSE): 32 a second is for hovering. Then **fly to
  sight**: hold one button and the ship goes where the sight looks.
- **Guns, blasts, powers and the Rope work in depth** everywhere height does. Overhead stays a level fight at
  the ship's own height. A swing may carry the ship up and over.
- **The first deep place is under the Morrowglass.** Two hatch leaves, a lower deck, a rotor held by
  four clamps and a handle. Break the clamps with guns or a thrown body, rope the handle and fly away
  from it, then carry the rotor out without wrecking it. It pays by how whole the rotor arrives, up
  to 1,800 cr. The second relic is behind the cradle.
- **Two jobs that each belong to one view.** The Sweep (Ceres, 900 cr): thirty drifting mines across a
  lane and a convoy due in three minutes; box the mines and throw them into the derelict. It is a
  room-sized problem, and overhead sees all of it. The Needle (Vesta, 1,100 cr): a courier runs the
  slag trench, gates drop behind you, and the way out is a gap under a crane. It
  is a chase, and the roll is the answer.

Jobs, in order: SIM-HEIGHT-STATE, PLAY-RISE-DESCEND, SIM-HEIGHT-COMBAT, SIM-HEIGHT-EVERYWHERE, PLAY-FLY-TO-SIGHT,
CONTENT-UNDERDECK-SHELL, CONTENT-UNDERDECK-JOB, FX-UNDERDECK-LOOK, CONTENT-RELIC-BELOW,
CONTENT-TWO-VIEW-JOBS.

### 9A.6 The yard, connected to the money

The owner's vision: building and mining is the strategic way to large funds. It was never connected.

- **The first claim is at Helios**, two minutes from the dock, already bored, with one free drill
  socket. Today the first claim is a sector away and most pilots never find it.
- **What the yard makes goes into ships.** Three goods the machines already make (plate, coil, a
  refined core) become build parts. Larger fittings and the better hulls list a parts bill beside the
  price. Bring the parts and the price drops by a third. Six fittings and two hulls can only be built
  with parts. No new currency.
- **The claim is a place.** Each machine has a body on the rock with one working motion. Cable lanes
  are lit; a starved lane is dark. The pilot can fly up and see it earning.
- **A raid is a fight on your ground.** It is announced once, "Raiders at Claim 7.", with a chart mark
  and a time to arrival, only when the pilot can do something about it. Arriving in time starts a
  small Swarm round with the machines as cover and as things to throw.
- **Away from the yard** (this settles section 4): defences fight without the pilot, and nothing is
  destroyed unseen. An absent raid can take stock and switch a machine off. It never deletes one. The
  next dock receipt says what was taken and from which machine.
- **Fortify** devices come back as towable yard defences after version 1. The Swarm Fortify code is
  deleted now, because nothing on the ordinary route opens it.

Jobs: CONTENT-FIRST-CLAIM-HELIOS, CONTENT-WORKS-FEED-SHIPS, FX-YARD-IS-A-PLACE, PLAY-YARD-ALARM and
the `review-the-yard` group.

### 9A.7 Added to the bar

Inside the first hour a new pilot has fitted a relic and can say what it changed, has run from the
law once and got away, and owns a rock. Inside three hours they have flown down into a place, seen a
wonder, and watched their claim earn from the cockpit.

## 10. Done when (the Adventure bar)

1. A fresh player can say what they are working toward at minutes 20, 60 and 180.
2. At hour 3–4 a player claims a rock, and the claim is visible from the cockpit.
3. The board passes a stranger's look: they can say why a machine produces more than its neighbour.
4. Income has no global ceiling; a yard can be raided and defended; the numbers in §5 hold in the
   economy bench.
5. Every Swarm favourite has a place in Adventure where it is earned, shown in the catalogue.
6. Each of the five towns passes the Stranger Test (doc 09 §6).
7. The owner ticks the card five out of five in Adventure's first hour and again at hour three.
