# 00 — Rulings: the owner's words and what follows from them

**The one rulings ledger.** The director started it on 2026-11-18, when the owner described the whole
game in one sitting (the "two maxima" message, preserved in `01_THE_GAME.md` §0). On 2026-12-13 the owner
directions ledger (doc 26) was folded in and retired to git history. Each ruling quotes the owner's own
words with their date, then says what follows. A later ruling that changes an earlier one is written
under its own date and named at the ruling it changes as an amendment. Ruling numbers (R1–R27, S1–S10)
and headings stay as they are, because code, tests and pages cite them. Proposals from reviewers, the
advisor or the lead are not rulings; the lead's own calls are marked as such.

Dates and speakers matter. The owner's latest request sets the goal. The conclusions underneath
older quotes reflect what the builders knew at the time. An old plan may explain why a choice
once made sense. Silence here leaves room for judgement. See [working together](../../AGENTS.md)
and [the performance plan](../../plans/first-hour/PERFORMANCE-PLAN.md).

| Date | Owner's words and rulings on this page | Amended by |
|---|---|---|
| 2026-11-18 | R1–R12 | R10 by 12-08 |
| 2026-11-20 | R13–R24 | R15 by R19 the same day; R17 by 12-07 and 12-08 |
| 2026-11-21 | R25 | — |
| 2026-11-29 and 11-30 | R26, R27 and the standing rules S1–S10 | — |
| 2026-11-30 to 12-04 | Owner directions folded in from doc 26 | — |
| 2026-12-07 | F is the Rope, right mouse is telekinesis, Tab selects (amends R17); the selection circle | the circle by 12-08 (neon clockwork, the particle pointer) |
| 2026-12-08 | Swarm power is earned in the run (amends R10 and R17); neon clockwork; the particle pointer | — |
| 2026-12-10 | One continuous chart; lead calls under the owner's delegation | — |
| 2026-12-13 | F attaches the Rope and F again lets it go, with a small launch; no throw on F (amends 12-07) | — |
| 2026-12-11 | The mouse aims the guns and never steers the hull; A/D turn the ship, W/S thrust; the pad right stick brings the nose round (Pilot is the default) | — |
| 2026-12-22 | Selling is parked; a report is not a result | director's calls 16, 18, 19, 20 and 41 of 12-21 wait |
| 2026-12-23 | Foundation on master, launch world in PR #1368. Independent alien aim, free Adventure climb, no talking haul. | Older work orders and marked-height restrictions below are historical. |
| 2026-12-31 | [Simple objects, player invention and builder judgement](#current-direction--31-december-2026) | The haul is one way to turn danger into a tool. |

**Which decision applies?** The owner's latest direction wins. [The build map](../../build_map.md#which-plan-to-use) routes the work. It distinguishes what to build now, which sheet owns each detail, and what belongs in the world PR. A job describes an implementation. An older job or a date in this history cannot overrule a newer design decision.

---

## Conflicts between the owner's latest words and the written design

### R1 — Progression: a skill tree and experience, alongside the rope

- **Was:** doc 10 D3 — "One ladder: your rope gets stronger. No experience points… Research points go."
- **Owner, 2026-11-18:** "there should be skill points and probably experience of some sort… skill and
  equipment trees… you could spread all your points and credits across the tree but you'd be kind of
  weak, you'd have to really find your niche and maximize it."
- **Ruling:** three ladders, each one a sentence a player can say, each one physical:
  1. **The Pilot Tree** — *how I fight.* One skill tree, shared by both doors, whose branches are
     fighting styles. Earned with experience from everything you do. Swarm fills it in minutes and
     resets it every run; Adventure fills it over tens of hours and keeps it. (`06_PROGRESSION_AND_ECONOMY.md`)
  2. **Line Class** — *what my rope can take.* Earned by tonnes moved, both doors, as now.
  3. **Ship and gear** — *what I fly and carry.* Bought, found, salvaged, forged.
- **What survives from D3:** its purpose. A new player can say how they get stronger in one breath:
  *"I level my pilot to specialise, my rope grows by hauling weight, and I buy or steal gear."*
  Research points still go. The radial Research screen is rebuilt as the Pilot Tree; equipment stops
  being researched and is bought, found or made instead.

### R2 — Jobs: Freelancer labor is the start of Adventure, and every job is physical

- **Was:** doc 10 D10 — "Fly-there-and-dock jobs (cargo, bulk, passenger, smuggling) stop being
  offered as headline work until they involve the Line."
- **Owner:** "you hit gigs or steal or work. You get money for missions, you mine asteroids, sell the
  stuff… you can become a trader. You can also be a pirate."
- **Ruling:** trading, hauling, bounty work, piracy and laser mining are the first economy of
  Adventure. D10's real complaint stays law: **no job may be a menu plus empty travel.** Cargo is
  carried visibly or towed; routes have interceptors; piracy is cracking a hauler and Lining its pods;
  a trade run can be ambushed and turned into a fight or an escape. (`05_ADVENTURE.md` §1)

### R3 — Buying: gear on the floor, skills on cards

- **Was:** doc 12 — "Nothing is bought in a menu."
- **Owner:** "the customization UI in Swarm needs to basically make that system accessible… relatively
  limited set of decisions at any one point."
- **Ruling:** two different things.
  - **Gear** (guns, Taps, the Crate, the Forge, doors, traps) is bought on the floor, mid-round, by
    flying to it. Doc 12 stands.
  - **Skills** (the Pilot Tree) are picked from three cards at level-up, in the breath between rounds,
    never over a live fight unless the player asks for it (`04_SWARM.md` §3).
  - The between-round **Armory / "Ship equipment" screen and its "Browse all" catalog are retired from
    Swarm.** The Bench every tenth round (refit, change ship, cash out) is the one menu.

### R4 — The yard: a place you play, inside and out

- **Was:** doc 17 §6 — "It is a place you can fly up to, never a management screen."
- **Owner:** the rover inside the asteroid, building next to materials, "the physical layout of the
  asteroid becomes a type of strategy puzzle… kind of like Mindustry", drones, security, passive income.
- **Ruling:** both are kept. The yard has an **outside** you fly around (lamps, a dock port, a hopper,
  drones flying real lanes, turrets you drilled to the surface) and an **inside** you play with the
  rover (the dig board). The board is a spatial puzzle driven by your own hands, not a dashboard. The
  current **Base Operations** and **Automation** screens (cr/min, "cap load", "headroom") are retired as
  primary interfaces. (`05_ADVENTURE.md` §3–§5)

### R5 — Guns: damage and kick are a trade, not a hierarchy

- **Was:** build-map row 482 ("guns become the nudge and the finisher"), `src/data/weapons.js` starter
  comment, doc 17 §3 ("A player who only shoots is always poor"), pinned by
  `test/zc-a34-guns-nudge.test.mjs`.
- **Owner:** "are you going to get the minigun which blasts tons of tiny bullets and soak them with
  constant damage but not knock them back visibly at all, or the cannon gun that wallops them… so hard
  they become a weapon themselves."
- **Ruling:** every gun sits on one curve — more damage, less kick; more kick, less damage. A pure-gun
  build can win a Swarm run (that is how Crimsonland is played). Kills by collision still pay more
  Scrap (doc 17 stays), so the physics path is richer and louder, but the gun path is not poor. The
  starter gun stops being deliberately weak. The pinned test is rewritten with this sentence in its
  message, per FEEL_CONTRACT D2. (`03_COMBAT.md` §3)

**Owner correction · 17 December 2026.** A working ordinary player gun keeps firing at its actual fitted rate while the trigger is held. Remove weapon heat and forced venting. Do not replace them with a reload wait, an empty-capacitor stall or a random misfire. Cooldowns on powers stay. This applies in Swarm and Adventure. It leaves the damage and kick trade intact. See [weapon boundaries](../../plans/first-hour/briefs/fh2.refvid.01-gun-reliability.md). Starter numbers and perk replacements are separate balance proposals.

### R6 — Planning documents

- **Was:** doc 10 §8 — "From here there are no new plan documents."
- **Owner, 2026-11-18:** "keep a set of running documents planning out all the changes and improvements."
- **Ruling:** this folder is that set. It amends `design/game/` where it says so and is updated in
  place as work lands (the ledger in `02_INSPECTION_LEDGER.md`). No other plan bank is started beside it.

---

## Conflicts between two things the owner has said

### R7 — "Start with everything" (2026-10-21) and "much of the game is locked behind doors" (2026-11-18)

- The 10-21 ruling was about **verbs**: the owner said gating powers behind tutorials or unlocks is not
  the fix for weak powers.
- The 11-18 vision is about **strength and specialisation**: "imagine the excitement when a player
  unlocks that badass weapon or ship that makes them a god in Adventure."
- **Reading that satisfies both:** every *verb* is available from the first minute in both doors — the
  Line, guns, boost, and all five powers in their base form. Progression unlocks *versions*: bends,
  heads, capstones, Forged guns, heavier hulls, a stronger rope. Nothing basic is researched or taught
  before it can be used; the god-tier forms are earned.

### R8 — "Sound off, never propose audio" (2026-10-21) and "no lapse in quality anyone would notice" (2026-11-18)

- **Reading that satisfies both:** the game must read completely with sound off — every sound has a
  visual twin — because that is how the owner plays. Audio still gets an A-list pass, because players
  and anyone watching a stream will have sound on. It is the **last** lane and never displaces picture
  or feel work (`09_SOUND.md`). Delete that file if the owner wants it gone.

### R9 — VISION "never collapse into an X4-style empire manager / a crafting treadmill / disconnected minigames" and the owner's asteroid industry

- **Reading:** R4, plus three hard rules. The interior board is entered from the ship and its work is
  seen outside (turret shafts fire in 3D space; drones fly real lanes). Industry exists to pay for the
  fight and is defended by fighting (raids are Swarm rounds on your own ground). There is no screen
  whose main content is income per minute.

---

## Conflicts between the owner's latest complaints and the feel contract

### R10 — The camera answers the player, not the room

- **Was:** FEEL_CONTRACT B9 — "Every collision with ΔV ≥ 8 WU/s produces hitstop and camera trauma
  scaled by exchanged momentum."
- **Owner (in the previous agent's session):** shaking on shots and hits "considering how many swarms of
  tons of objects and enemies are in this game, would just cause the whole screen to violently shake
  out of control all the time."
- **Ruling:** the camera moves for **your ship** (you were hit hard, you boosted, you were thrown) and
  for **your hero beats** (a throw kill on a heavy, a perfect release, a boss phase break) — one at a
  time, through `src/render/shakeAdmission.js`. Every other impact is felt **on the body that was hit**:
  a flash, a directional spark spray, a dent that stays, a tumble, a sound. Hitstop is presentation-only,
  ≤ 60 ms, at most once per 0.8 s, and only on hero beats. B9 is rewritten to this. (`03_COMBAT.md` §6)
- **Amended 2026-12-08:** a hero beat may stop the whole world for at most 60 ms through timeEffects, with
  a 0.8 s cooldown, because the fixed ticks stay exact (see "Owner ruling 12-08: Swarm power is earned in
  the run").

### R11 — Physics stays honest; the world stays calm because its actors are competent

- **Was:** FEEL_CONTRACT B6 — terrain is lethal regardless of who caused the speed (provenance-blind).
- **Owner:** NPCs "didn't really know how to control the flight physics so they're constantly crashing
  into each other and triggering chain reactions of pinball crashing and everything's exploding."
- **Ruling:** B6 stays — a hull that meets rock at speed is hurt, whoever caused it. The world stays
  calm by four means, in this order: (1) loose rocks rest until something disturbs them; (2) NPC pilots
  manage speed near obstacles and each other; (3) spawns are clear of bodies and collision courses;
  (4) **one safety net:** a contact between two bodies that neither the player nor a hazard has moved in
  the last 3 s cannot kill and cannot open a law incident (capped at 15 % of hull). That is the only
  provenance rule in the physics. (`03_COMBAT.md` §5)

### R12 — The rope never refuses: mass decides who moves

- **Was:** the "one weight rule" (2026-11-16, `src/data/lineProgression.js` `entityOverLineClass`,
  `src/systems/lineProgression.js` overclass heat and snap): a body heavier than the class ceiling
  (20 t at class I) shows **TOO HEAVY**, slows reel and turn, and snaps the line after ~8 s.
- **Owner:** "when you're small the tether makes you swing around THEM like a little mosquito or
  hummingbird they can't hit… when you play a huge ship… when you tether something and pull, YOU PULL
  THEM."
- **Seen at HEAD 301d3fb074:** a brown asteroid under the cursor in Swarm round 3 reads TOO HEAVY. The
  rope solver (Rapier, `src/core/constraints/masslineController.js` header) already makes the lighter
  body move — the progression overlay is what blocks the fantasy.
- **Ruling:** latching is always allowed. The aim tag names the relationship instead of refusing:
  **ANCHOR** (it is much heavier — you will swing around it), **TOW** (it is much lighter — it comes with
  you), **TUG** (evenly matched — whoever thrusts wins). Line Class becomes the rope's tension budget,
  winch power and reach. Overload makes the line pay out and slip; it never snaps on a timer.
  "TOO HEAVY" is deleted everywhere. (`03_COMBAT.md` §2)

---

## Rulings of 2026-11-20 (the owner's words that day, and what follows from them)

### R13 — One rule, and no rule may block work

- **Owner:** "We have one rule: make a good game… I just don't want any agent ever deciding there's a
  blocker, or leaving work behind without finishing it."
- **Ruling:** the root `AGENTS.md` is the only rulebook. Every review-before-landing step, hold,
  parked state, lane, claim and ordering rule in this folder and elsewhere is void, including the
  Codex-review steps and older pipeline rows in the retired program pages (git history). Work
  is reviewed after it lands and fixed forward.

### R14 — Built the way a game released today would be

- **Owner:** performance fixes "shouldn't be nuked to the stone age… make sure we have an appropriate
  modern solution for everything… you know what techniques wouldn't be caught dead in a modern
  A-list game."
- **Ruling:** slowness is fixed with architecture (data layout, shared queries, batching,
  time-slicing, streaming, prediction), never by making the game dumber, uglier or emptier. Every
  technique is chosen by asking what a current release does for that problem.

### R15 — Swarm is a horde; nothing holds enemies back

- **Owner:** "This is supposed to be a swarm shoot-em-up dogfight game, kind of like a spaceship
  Crimsonland… a lot of enemies are supposed to be able to attack at once." "In regular Adventure
  combat there's a radius that the enemies can even see… but in a mode like Swarm you'd want heat to
  be on the entire level… there just shouldn't be rules that only allow like 5 enemies to attack
  while the others are frozen."
- **Ruling:**
  - **Swarm:** every enemy in the arena knows where the player is and comes for them. No limit on
    simultaneous attackers, no attack permission, no spectators. (The first draft of this ruling
    sized the game for 200–300 attackers on screen. The owner withdrew that the same day: see R19.
    How many enemies a fight holds is set by R19 and by the measured frame budget.)
  - **Adventure:** enemies have senses (a perception radius, an alert state, allies called within
    earshot, a leash back to their post). Whoever is engaged fights; whoever has not noticed the
    player does not.
  - **Everywhere:** if an enemy is not attacking, the reason is visible in the world (it has not
    seen you, it is out of range, reloading, fleeing, blocked). Group coordination shapes where a
    crowd comes from; it never restrains the crowd.
  - Fairness comes from numbers: fodder hits lightly and dies quickly; the dangerous attacks keep a
    readable wind-up.
- **Amended the same day by R19:** the owner withdrew the 200–300 attacker sizing; a fight is a composed
  episode.

### R16 — Life near the player, calm at the start, no silent respawn

- **Owner:** "Some places feel overcrowded, not like a real place… agents would find weird proxies for
  'action in the first 30 seconds', which apparently just means to flood units into the first sector."
  And: sectors "too empty or too crowded"; rocks should "respawn at logical times" without a
  depopulated galaxy and without the "move a bit to the left and it respawns brand new" feel.
- **Ruling:** one owner decides who is in a sector, from a cast sheet with roles and doors. The
  opening is a working harbour seen at a distance; the player chooses the first fight. Killed ships
  stay dead until a replacement arrives through a gate. Worked rocks look worked and recover over
  hours of play; a belt never falls under about 40 % stock; rocks the player built in never change.
  This replaces both "Helios needs more density" (older plans) and "no new world content" (2026-11-19).

### R17 — The powers and the Line say what they do

- **Owner:** "I can't tell what any of the powers do." "My actions don't do what I'd expect."
- **Ruling:**
  - The five powers are **Pull, Shove, Pin, Bomb, Plow** on 1–5, and the **Line** on right mouse and
    F. One name each, everywhere.
  - Every power acts **on press, at the cursor**. "Aim first" (hold to preview, release to fire) is
    a Settings option, off by default.
  - **Pin** nails a point in space: cast on a body it stakes that body for a few seconds; cast on
    empty space it plants a post the Line can swing on.
  - **Bomb:** press 4 again to detonate. Shove does not detonate by rule.
  - **Plow** never changes mode silently.
  - The Line's two buttons are one button with one grammar (tap to latch, tap to throw, hold to reel).
  - Nothing steals keys 1–5 in flight. Esc never starts a round. No prompt prints a blank or the
    word "unbound".
  - State lives on the power's tile and in the effect itself, never in a floating status chip.
- **Amended 2026-12-07 and 2026-12-08:** F is the Rope, as noun and verb, everywhere; right mouse is
  telekinesis. In Swarm the 21 December call 4 supersedes the old ownership lock. Tab and Shift-Tab select. See "Owner ruling 12-07: F is the Rope, right
  mouse is telekinesis, Tab selects" and the 12-08 sanctioned changes.

### R18 — Plain words and human units

- **Owner:** "the UI is often filled with gibberish language."
- **Ruling:** `08_INTERFACE.md` §5's banned list stands and grows (Massline, Mass Seed, Gyre, Well,
  Repulsor, Cone and Rig as player-facing names are added). Distances read `m` and `km`, speeds
  `m/s`. US spelling. A check (`npm run check:plain-words`) fails on a banned word.

### R19 — A fight is a composed episode, not a head count

- **Owner (2026-11-20, later):** "I think that maybe the performance of this game can't handle a full
  'Crimsonland style' gameplay with hundreds of units… we'll have to tone it down and be logical…
  like in Mindustry where different enemies with different powers come out and the experience is
  kind of crafted by their abilities, your strategy must keep them in mind, same with tower defense
  games and strategy games… most combat scenarios should fall somewhere between the Freelancer
  style dogfights and Crimsonland swarm type of gameplay, and the combats are sort of atomic little
  episodes when they happen, but the arrangement of the enemies makes the atomic battle have its
  character."
- **Ruling:**
  - The unit of combat design is the **encounter**: a small cast of enemy kinds chosen because their
    abilities interact (a shield-bearer in front of gunners, a tug that ropes the player while
    rammers line up, a minelayer that makes rocks dangerous to throw). The mix is what the player
    reads and answers with the verbs. A fight that is "more of the same ship" is a failed fight.
  - Every enemy kind has one job a player can name after one meeting, one tell, and one best
    answer among the player's verbs. Kinds are few and distinct; variety comes from combinations.
  - **Scale sits between a dogfight and a swarm.** Adventure fights are a handful of ships. A Swarm
    round is a wave of dozens, arriving in composed groups. Nobody is asked to hit a number; the
    ceiling is whatever holds a smooth frame on the owner's laptop with every enemy thinking and
    shooting, and it is measured, not assumed.
  - What stands from R15: no attack caps, nobody parked, whole-arena awareness in Swarm, senses in
    Adventure. A fodder kind may still arrive in a crowd; the crowd is one ingredient, not the dish.
  - Fights are **atomic**: each has a start the player can see coming, a shape, and an end with a
    result (salvage, bounty, a changed sector). Between fights the world is calm (R16).
  - Engineering follows: instancing and impostors for hundreds of hulls is no longer a goal. Drawing
    each ship at the detail its size on screen needs still is.

### R20 — The economy runs on stored numbers, moves in readable trends, and breaks on events

- **Owner:** "Some stuff about the economy seemed like it was weirdly messing with performance… there
  has to be a way to do that in the backend of the station with stored values or something, not in
  gameplay." "The economy would actually have realistic price swings from events and they'd follow
  recognizable mathematical equations in their trends for a while and randomly turn on an event, so
  a player could sort of pattern match a possible trade route but it only lasts so long, and if you
  recognize an increasingly profitable trending route it could be a gold rush for a while until an
  event happens."
- **Ruling:**
  - No economy work in the flight step. A price is a closed-form function of (good, station, time)
    plus a short list of scheduled events, evaluated when a market screen, the map or a trade
    computer asks. Nothing simulates markets tick by tick while the player flies.
  - Each good at each station follows a **trend regime** for a stretch (steady climb, slow slide,
    seasonal swing, squeeze toward a spike, glut). A regime has a recognisable curve a player can
    learn to spot on a price chart, and it lasts a while.
  - **Events** end regimes: a convoy lost, a strike, a new mine, a blockade, a war front. An event is
    news the player can hear about (and sometimes cause), and it flips the affected goods into a new
    regime. Spotting a strengthening route early is a gold rush until the next event.
  - The player's own trading moves a price a little and it recovers, so one route cannot be milked
    forever.
  - Deterministic from the save's seed and clock, so an unvisited market reads the same whenever it
    is looked at and catches up exactly when visited (same rule as R16's world catch-up).

### R21 — Every rung of the ladder is its own game, and anything real and fun belongs

- **Owner:** "I wanted each stage of the economic ladder to have its own feel, like trading is its own
  minigame kind of with its own skills, and piracy takes some skills in combat, building is more
  strategy/puzzle, but it's all kind of realistic because they're like things you could do in real
  life if you were really in space. I guess that's a good rule of thumb, if it's something you could
  really do and it's fun why not have it in the game to do?"
- **Ruling:** hauling and trading (reading price charts, routes, news), mining (laser for a random
  mix, rover for the pick of the rock), piracy and bounty work (combat), salvage, building inside
  rocks (layout puzzle), drones and convoys (logistics with risk) each get their own skills, their
  own screen or play space, and their own way to be good at them. The test for adding an activity:
  could a pilot really do it out there, and is it fun? The test for keeping it: it shares the same
  ship, cargo, money and map as everything else, and it never fights another system for the
  player's ship, camera or keys (R23).

### R22 — Cargo is a bag you can see

- **Owner:** "In most games you have a popup hull or gear bag where packs of 20 items stack and then
  take a new slot, that's a good way of managing stuff in the hull and then click and dragging it
  off out of the bag drops it to free up space."
- **Ruling:** one cargo owner. The hold is a grid of slots sized by the ship. Like items stack to 20
  and then take a new slot. Opening the bag is one key in flight and it does not pause a calm
  flight. Dragging a stack out of the bag jettisons it as a real crate in space that can be picked
  back up, roped, or stolen. The same grid is what a station's trade and storage screens show. The
  action is reachable by controller and touch (select a stack, press Jettison). An older save's
  cargo migrates into slots.

### R23 — One hand on the ship, one hand on the camera

- **Owner:** "As long as the systems don't clash… there's too many triggers and weird things happening
  watching for events that my ship would be swinging weird ways and the camera would move weird
  sometimes, things like that, just sloppy game systems in general."
- **Ruling:**
  - The player's ship moves for three reasons only: the player's input, physics the player can see
    (a hit, a rope, a field with a visible source), and a scripted moment the player started
    (docking, a gate). Assists (aim help, flight stabilisers, auto-brake, path follow) go through one
    arbiter, are visible when active and can be switched off. Nothing else writes the player's
    velocity or heading.
  - The camera has one owner with one target and one zoom. Other systems ask it for a look (a kill,
    a boss entrance, a dock) through a single request queue with priorities and a return path; none
    of them moves it directly. In a fight the camera only answers the player (R10).
  - Triggers that fire on proximity or timers are listed in one place per sector, never stack on the
    same moment, and never take input away without a visible reason.

### R24 — The finish line

- **Owner:** "Chug through this game until you pass that it's optimal and fun and would sell
  confidently for at least $40." "This whole game needs good UI and graphics and VFX." "Recognize
  when you might need to build something new in order to get the best value out of the pieces that
  we have, in that case build it."
- **Ruling:** the game is judged by a repeatable capture of the first thirty minutes of each mode
  (frames, a smoothness trace, the words on screen), scored against the owner's ranked complaints
  and against what a stranger paying $40 would expect in that half hour. Lanes exist to move that
  capture; a lane that cannot show its change in the capture is not finished. Where the pieces need
  a missing part to pay off, the part gets built. The capture's recipe was `12_PIPELINE.md` § The
  measure (retired to git history).

## Rulings of 2026-11-21 (the owner's words that day, and what follows from them)

### R25 — The loading movie never hitches, even at the cost of load time

- **Owner:** "I'd rather the game loaded slightly slower as long as the video wasn't hitchy."
- **Was:** the loading movie streamed from the wire during the first loading session, hitching and
  standing on a frame while the boot's ~700 no-cache module revalidations and every asset competed
  for the same sockets (measured: 17 buffer stalls per cold boot; multi-second standing frames on a
  busy host). The in-memory copy that plays hitch-free only started at module-eval time, 14–25 s in.
- **Ruling:** the loading movie plays only from memory, from its first frame. The entry markup
  starts the in-memory fetch at parse time (the page's first download), the element never
  pre-streams (`preload="none"`), and the poster with its compositor drift carries the short wait.
  The wire is only the failure fallback when the fetch itself fails. Boot may pay slightly for it;
  the movie may not hitch for it. Pinned by `test/boot-media-playback.test.mjs`
  ("the entry markup never wire-streams the boot movie").

## Rulings of 2026-11-30 (the owner's words that day, and what follows from them)

### R26 — Every place commits to what it is: bounded places have gravity, open space is space

- **Owner, 2026-11-30:** "it just makes sense for all or at least most bounded levels like that to be in regular
  gravity, and then when you see space in the background or whatever it's recognizably space, but you can go down to
  places that have gravity." The Swarm Foundry was a factory floor that ended and left you floating in space, with
  conveyor belts (which imply gravity in the model itself) in zero-g: "the level is much better one way and kind of
  weak the way it was." And: "whatever a part of the game is trying to produce experientially, that should be hill
  climbed to that experience ... building on ideas and making it fit itself stylistically in all ways."
- **Ruling:** (1) A bounded place — a hall, an interior, a surface, a megastructure — is enclosed and has downward
  gravity for loose bodies (ships hover); you never see the edge of the world or the space sky from inside it. Open
  space is zero-g and looks like space. A player can tell which one they are in at a glance. (2) Gravity is real
  rigid-body physics, never a faked height that disagrees with collisions: "this game is entirely based on physics
  ... we can't do janky physics." (3) Every place and moment names the experience it is reaching for and is judged
  against that on real frames — props, mass objects, light, sound, enemies and words all serve it. A half-built idea
  is finished or cut, never left reading as unfinished.
- Built first in Madame Kiln's Foundry (FOUNDRY-HALL-1, FLOOR-GRAVITY-1); the gravity law is per arena so planet
  surfaces reuse it.

### R27 — Smooth play is never traded for a faster load

- **Owner, 2026-11-30:** "I'd love if the loading time wasn't so long, but in no case should we ever sacrifice gameplay
  framerate and stability for loading time. I'd rather wait 2 full minutes for it to load and play smooth after
  that. I think we can do better on both fronts though."
- **Ruling:** anything a run can show is built, uploaded and compiled before the veil lifts, even when that makes the
  load longer — no lazy first-sight compiles, no streaming that can land a stall or a late body in play, no "load
  faster by deferring work into the fight." Loading gets faster only by doing the same work better: parallel shader
  compiles, warm caches across launches, preparing the next run while the player sits on the title or Run Over,
  smaller/denser assets, better ordering. A change that shortens the load and adds a single gameplay hitch is
  reverted. With R25 (the loading movie itself never hitches) this is the whole loading contract.

## Standing rules (the owner, 2026-11-29 and 11-30)

The owner, 2026-11-30, on why his directions are written down: "I don't want you to get focused on one
thing I've told you and not pay attention to the others, they should be recorded ... don't make it so the
thing I told you 5 messages ago gets lost and not done so then I might as well have not said it at all."
These always apply. Words in quotation marks are his; the rest is the lead's short form, recorded the same
night in the directions ledger (doc 26). The ledger's eleventh row, the seat roster, was tooling, not a
ruling, and is dropped.

| # | The owner's direction | Where it is carried |
|---|---|---|
| S1 | Performance and stability first: no hitches, nothing moving at different speeds (first given 11-29) | the [performance plan](../../plans/first-hour/PERFORMANCE-PLAN.md): one world clock, world pace 0.99 |
| S2 | "We just can't have invisible objects": widen the loading radius if nothing smarter works | the performance plan: every visible body draws on its first picture |
| S3 | No runtime adaptive quality: one preset, made to run correctly (first given 11-29) | the performance plan: the preset is chosen once and never changes in play |
| S4 | Never write the word "demo" on anything | every player-facing string |
| S5 | Smooth play is never traded for load time ("I'd rather wait 2 full minutes for it to load and play smooth after that"), and do better on both | R27 |
| S6 | Bounded places have gravity; open space is space; every place commits to what it is | R26 |
| S7 | Physics must never look janky: real rigid-body physics only | R26 (2) |
| S8 | Hill-climb every place and moment to the experience it is reaching for; notice half-ideas yourself | R26 (3) |
| S9 | Prefer one good system to five; steady repo cleanup so agents stop getting confused | root `AGENTS.md` |
| S10 | Act as an equal creative partner; never ask him to judge technical risk; finish the task | root `AGENTS.md` and the owner's agent instructions |

## Owner directions, 2026-11-30 to 2026-12-04 (folded in from the directions ledger, doc 26)

Each row is something the owner asked for. Words in quotation marks are his; the rest is the lead's short
form from the ledger. Dropped from the ledger: status, seat and home columns, rows the lead raised himself,
defect reports (all fixed or carried by jobs), and instructions about agents, seats, usage and pull requests.
The full ledger is in git history (`git log --diff-filter=D -- design/overhaul/26_OWNER_DIRECTIONS_LEDGER.md`).
Where a direction became a ruling, the ruling is named.

| Date | The owner's direction |
|---|---|
| 11-30 | The first hour is professional; the show is 12-01 evening. |
| 11-30 | Swarm's first 15 minutes are the hook; a newcomer must survive Easy. |
| 11-30 | The Adventure opening, UX, controls and global polish; the developer pill and hitch toast are off for players. |
| 11-30 | Repo cleanup ("5 systems where 1 would do"); refresh ORIENTATION and MODULE_MAP. |
| 11-30 | The Foundry is an enclosed hall, not a deck that falls off into space, and five times the size of the first bounded hall: a real level (R26). |
| 11-30 | Bounded levels have downward gravity: blasted things fall to the floor, ships hover; planet surfaces later reuse the law; gravity must not be janky (R26). |
| 11-30 | Every other Swarm arena commits to inside-with-gravity or open-space-with-an-edge (R26). |
| 11-30 | Loading shorter without ever costing gameplay smoothness (R27). |
| 11-30 | Find the "dumb things" computed for nothing; things off screen stay deterministic until touched. |
| 11-30 | A lean player build and launcher and a dev build and launcher; pick the fastest runtime (Electron, Chrome, …). |
| 11-30 | The world must not slow down under load, and flight stays responsive (S1). |
| 11-30 | Shots landing must feel visceral, calibrated, satisfying. |
| 11-30 | Knocked-off-line enemies tumble end over end, bowling balls until they recover. |
| 11-30 | A satisfying vanquish (flames, pieces) when enemies die. |
| 11-30 | Debuffs like burning; a flamethrower or fire-area gun; weapon variety as a rich vein. |
| 11-30 | Towable hazards ("totems"): objects with a power around them (swirling electricity, a neutron-star chunk that sucks things in, fire, radiation, a shield bubble) that you latch and tow, so "wherever it goes behind me is mayhem". Swarm first, special places in Adventure later. Combine hazards for a different effect; a shield generator you tow close for a bubble; a gravity core. |
| 11-30 | Seen in a test: a small towed object just "comes along for the ride". Towing must matter: what you tow has weight, a job or a power. |
| 11-30 | Swarm ships make sense as a set: a balanced (janky, low-level) starter, a quick light nimble ship, a heavy juggernaut tank, not "3 random ships"; one turns way too fast to control. |
| 11-30 | A recognisable traits and stats system: a player understands which ships are good and roughly what gear does; "most games have an organisational system for customisation". |
| 11-30 | Review and tune ship handling and weapons, which were set long ago and are likely immature; find which parts of the game are weak against the rest and the higher-return improvements. |
| 12-01 05:50 | People will want to play after the show: put the lean show build, without developer tooling and made to run its best, live on the web. |
| 12-01 05:50 | Mobile and game controllers deserve planning. |
| 12-01 09:30–10:10 | The HUD looks slightly unpolished and stale (plain circles, simplistic shapes, the italic speed figure looks off), but do not redesign it: polish the same idea, "more complex, less lopsided, more intentional... shades and effects, bevel, borders, outdent... microinteractions and tiny frontend polish techniques... totally sleek". |
| 12-02 | Find the gap to a finished, professional game; what a player meets first and Swarm come first; do not regress what is good or mass-produce uninformed plans; look at the real screens and code. "I just want this game to feel professional throughout." |
| 12-02 evening | Speed is a number with a gauge round it. Hull is the ship's silhouette or wireframe "with color that goes down it", red when low. The instrument panel may shrink "only a tiny tiny bit". "The flyby stunt camera thing can be kind of gotten rid of or relaxed". The slow motion "when there's a lot of things on the screen like combat… helps performance also… a better idea". (Lead note, 12-15: the slow-down the owner asked for is live in `src/core/flightPacing.js` as a time effect — 0.88 while three hostiles are inside 900 units, 500 ms ease in and out. What was retired on 12-07 was the player-facing switch, not the effect.) |
| 12-04 | Grow up and finish it: a smooth, professional first hour. The first hour, including Swarm rounds 1-3 in the Foundry, is pristine in every way; kill the performance problems and the bad backend with a harsh, professional plan. |
| 12-04 | Do not get bogged down chasing a weird goal like "1 in 20 throws land" by booting script after script: "Cut the bullshit, prioritize iteration speed and actually progress." Then: "the measures need to get more drastic." (root `AGENTS.md`, Iterate fast) |

## Decisions the director made that the owner may want to overrule

These are judgment calls inside the owner's vision, made so work can proceed. Each is easy to flip.

1. **Swarm level-up picks wait for the breath between rounds** (with an option to pick at once in slow
   motion). The alternative is Crimsonland's instant pause at every level.
2. **Line Class stays as a separate ladder** from the Pilot Tree, because tonnes moved is the most
   SpaceFace-specific progression there is. The alternative is folding it into the Rigging branch.
3. **The Swarm run's money starts at zero** and is earned on the floor. Difficulty changes how many come and what a knock costs your haul; the easiest one also hits softer.
   Today's 2,400 / 750 / 250 / 0 starting purses go.

## Owner ruling 12-07: F is the Rope, right mouse is telekinesis, Tab selects (amends R17)

The owner, 2026-12-07 (about 07:00 and 08:20; the lead recorded his words the same morning): "the draw to
fly system never really worked ... the most important thing would be to wipe it, and tab selects enemies,
and shift-tab selects object". The selection "targets where I shoot ... the gun tracks where the enemy will
be and not where they are ... a usable auto-target [that] offloads that task of aiming." The right mouse
button had no good use and the tether on it was "wonky", so right mouse becomes telekinesis, a main feature;
on the slow time it brings: "Slow to almost frozen and speed up really fast again when disabled; a moment
to assess the situation and plan." And: "If you can get the F-tether, RMB telekinetic tractor throw UX, and
unit selection with power invocation, and get the UI/UX and performance of all the resulting gameplay
mechanisms, the enemy and units are intentionally designed and configured, then this game will be really
awesome."

Words in quotation marks are his; the bullets are the lead's short form of the same messages.

- The Rope is on F (named "Rope" everywhere since 12-08).
- Right mouse is telekinesis: the world eases toward a near-freeze, a right-drag boxes the bodies to move,
  a left-drag aims, release throws. One budget per use is split across the boxes' area and divided by
  mass, so a small box hits hard and a heavy body moves less. It grows by level and gains freeze, shatter
  and fire. A weak form unlocks a few levels into Adventure; Swarm can reach it fast. Until the pilot owns
  it, right mouse is locked.
- Tab selects enemies and Shift-Tab objects; the selection aims the guns with lead and focuses the powers.
- Draw-to-fly is wiped.
- Every system is built, wired in and finished, or deleted.

## Owner ruling 12-11: the pointer aims, it never flies the ship

His words, typed while playing (12-11 13:08Z): "the ship is flying at my pointer, I've never asked for the pointer to be a flight
direction mechanism". Answered by 85458c9df45 (Pilot is the default) and 6973fce85b1 (Helm Assist deleted).

- The mouse aims the guns and the Rope; the hull does not turn to chase the cursor.
- A and D turn the ship at its turn rate; W and S thrust along the nose.
- On a controller the right stick brings the nose round to the aim (twin-stick).
- A job that asks to make the hull follow the cursor contradicts this ruling: do not build it.

## Owner ruling 12-13: F attaches the Rope, F again lets it go with a small launch; there is no throw on F (amends 12-07)

The owner, 2026-12-13, playing: "it keeps saying 'f for throw' that's probably some made up nonsense from the fact that agents
keep talking about how it would be cool if ships threw things with the line, and that's just not a sensible feature because it's
hard to throw something with a slack line by pulling it ... f simply detaches the line and maybe boosts the ship a bit to make it
feel like you're launching yourself like spiderman, but whatever weird shit agents are trying to do is locking up the f button and
it does nothing and I'm trapped, stop doing weird shit that breaks the game".

- F attaches the Rope. Pressing F again detaches it, at once, every time, in every state: on a rock, an enemy, something too heavy
  to move, mid-reel, after a pause or a menu, in slow time. The pilot is never trapped on a line.
- On detach the ship gets a small, capped boost along its own motion (its facing when nearly stopped): a Spider-Man launch, never
  a teleport.
- Whatever was on the line keeps its own momentum. A swing that lets go still flings a rock, because that is physics, but there is
  no scripted throw, no release window and no hold behaviour on F. Throwing on purpose is right-mouse telekinesis (12-07).
- No text teaches F as a throw: controls cards, help, the HUD key row, drills and the loading screen say "F: rope it. F again: let go."
- Any page, brief, perk or test that describes a throw on F is superseded by this ruling.

## Flight art, 2026-12-26 UTC

The owner describes the division of control as “the keyboard controls the ship and the mouse controls the alien”.
They want “clean multi-layered energy rings with high-contrast color coding on dark backgrounds” and
“fast, sharp directional explosion streaks with a brief white-hot flash core”. They also want differences
between sectors, with horror in some places, scale, and light cast by the pilot when exploring in chase.

This changes the older restriction on rings. Selection belongs to the living swarm. A discharge,
engine or propagating shock front may have a luminous circumference of its own. Keep ordinary
untargeted traffic free of persistent halos. The [art direction](../bible/areas/art-direction.md)
records the production choices. Colours for hypothetical future teammates remain open.

**Owner, same brief.** Ships should “feel different and be different sizes” with “distinctive guns
defaulted but swappable on the ships”. Horror belongs to particular hulls and places. A salvager can
wear dried blood, a prison coach can have a grin on its plough, and a working port can still feel safe.
The lighting should stand up to close exploration and the game has to run on the owner's laptop.

**Production choices.** Keep one-press launch and let pilots choose their ship and gun on the first
Swarm visit. Preserve player fittings across upgrades. Use the same flight models for hangar pictures.
In a pressurised bay let light break across steel, glass and dust. Keep clear vacuum transparent.
Give the quiet period after an impact as much attention as its first bright frame.

## Owner ruling 12-07: selection is a circle under the unit (exception to "no rings")

**Amended 2026-12-26.** See [flight art](#flight-art-2026-12-26-utc) above for the new scope of rings.

Owner, 12-07: the selected enemy gets "a red and cool 3d cyberpunk transmutation/summoning circle marker
underneath", like an action-RPG or RTS selection; a selected object gets a smaller gray one; the game's own
focus may use blue. The circle is the pointer itself, swept onto the unit by Tab / Shift-Tab. This is the ONE
exception to the no-rings ruling: rings around things for any other purpose stay banned, and telekinesis
marks caught bodies with corner brackets. Plan: `plans/first-hour/briefs/sel.targeting.md`.

## Owner ruling 12-08: Swarm power is earned in the run, from stacking primitives (supersedes 11-20 "options, never stats" for the in-run draft)

The owner, 12-08: "you upgrade your shots bounce once, twice, three times and then the screen is filled with shots every
time you shoot ... your powers get more and more insane until you're like GOD"; "the fun comes from combining powerups ...
piercing bullets, bouncing bullets, double-bullets, triple-bullets, flaming bullets, knockback bullets ... they come from
stacking primitives"; "it has to be a randomized set of 3 powerups that appear and have successive levels of themselves ...
'+1 Shot' adds another bullet every time they fire, side by side ... and that stacks"; "whatever you think is most fun".

What follows (advisor call 1, plans/first-hour/README.md):
- **The in-run power curve.** Every Swarm run starts equal. Inside the run, the level-up hand of 3 deals ranked primitives with successive levels.
- **Unchanged:** outside the run, stars and challenges still unlock options, never stats.
- **R10's wording is amended.** A hero beat may stop the whole world for at most 60 ms through timeEffects, with a 0.8 s cooldown, because the fixed ticks stay exact.

**Sanctioned removals.** A reviewer must not fail these as "removing something a player could see":
- Swarm weapon levels;
- the Swarm perk loadout and its Hangar picker (chain_reactor and overclock return as cards);
- hangar rank code;
- the 15 Bench shelf recipes;
- trait modules on the Bench shelf (they return as primitives in the hand);
- the pilotPickAtOnce path;
- the four law-only Swarm rooms and SF_SWARM_DOOR_ALL_ROOMS;
- Gauntlet as a separate course (folded into Swarm);
- the soft locked-pointer ball, the DOM lead pip and #aim-reticle (replaced by an in-world lead glyph);
- the Line's diamond and pill while a selection is locked.

**Also sanctioned (advisor call 2, 12-08):**
- R17 is amended: F is "Rope" everywhere, as noun and verb. Display strings change; ids do not.
- The neutral Swarm announcer is deleted, and Kiln speaks instead.
- Helios's dock is no longer called "the Pit".
- "Reach" is used for place names only.
- The player Wasp hull gets a new display name (its id stays).
- Deed decals no longer overwrite the Hitch's personal mark; they go on a second panel.
- The missing-three power lines are deleted, and the drills fold into the one onboarding owner. This happens after the show.

## Owner ruling 12-08: neon clockwork is the house style; the selection circle is a mechanism, never fantasy (refines 12-07 "selection is a circle")

The owner, 12-08, on the red summoning circle: "that summoning circle thing looks really weird and incongruous in this
game, it has flame torches like a fantasy game, if we use patterns like that it has to be particle neon." Then: "the
mechanical look that we have with neon aspects making it like a neon industrial cyberpunk looks cool, when I mentioned
summoning circle I should have used words like clockwork ... almost like a neon steampunk clockwork vibe sort of that it
already largely has and we can lean into that." And: "obviously never 'steampunk' as in valves and dumb shit, nothing runs
on steam in this game, but stylistically steampunk often uses clockwork mechanisms aesthetically and we've hinted at this in
the designs before but we can use that more and make a distinctive style."

- The game's look is neon industrial with a clockwork lean ("neon clockwork"): machined, mechanical forms lit by neon.
  Borrow only the clockwork mechanism aesthetic. Never steam: no valves, pipes, boilers, pressure gauges, rivets-and-brass
  props or Victorian dressing. Nothing in this game runs on steam.
- Lean into it as a distinctive style: markers, power effects, UI ornament and machines can all use the clockwork language.
- Any circle, ring or pattern is a mechanism, not a spell: toothed gear rings, chronometer ticks, escapement steps,
  meshing gears, a dark worn-metal body edged and inlaid with neon. Rings turn at different speeds, some in ticking steps.
- Neon light moves as particles along the mechanism (racing along teeth and edges, lighting ticks as they pass).
- No flame spikes, torches, embers, runes, hexagrams or painted-occult looks anywhere.
- The 12-07 selection rules still hold: red on enemies, smaller gray on objects, blue for focus, swept on by Tab / Shift-Tab.

### Owner ruling 12-08 (later): the pointer and the marker are one living particle mechanism, never a solid model

The owner, after seeing the solid clockwork gear ring under an enemy: "You want it to be made of shifting particles and neon
light, not solid at all like that ... the idea is the pointer itself is a sort of neon shifting particle icon of some sort
and it sweeps across the screen to the selection and turns from maybe blue in its natural color to red making the marker
under enemies and grey under objects but if it's going to be animated and shifting, you can't make it a rigid 3d model, it
has to be somewhat modeled maybe but mostly particles." And: "I like the idea of a literally psychedelic shifting clockwork
light marker." And: "it has to be largely procedurally generated and responsive to movement of the pointer."

- The pointer and the selection marker are the same object. Its body is particles and neon light, procedurally generated
  every frame; at most a faint modeled guide underneath. No rigid mesh rings, no solid metal bodies.
- The particles keep the clockwork language as a pattern of light: they gather into toothed rings, chronometer ticks and
  escapement steps, then flow, shift and re-form. Psychedelic: hue drifts, shimmering, trails; never static.
- It reacts to the pointer: moving the pointer streams and smears the particles along the motion, speed spins the rings
  faster, stopping lets them settle back into the mechanism.
- Natural state is a blue pointer. On Tab or Shift-Tab it sweeps across the screen to the selection and re-forms under it:
  red under enemies, smaller and grey under objects. Releasing sends it back to the pointer.
- The 12-08 house-style ruling above still holds: neon clockwork, never fantasy, never steam.
- Scope for the 12-08 show (owner: "we don't have time for that full version"): the marker under enemies (red) and objects
  (grey) becomes the particle neon clockwork; the free pointer stays flat but is upgraded from the old sparkle into a
  designed blue neon instrument. The particle pointer and the sweep from pointer to selection come after the show.

## Owner ruling 12-10: one continuous chart of the terrain replaces the galaxy map, sector map and radar

The owner, 12-10, on whether three separate maps should become one: "I would prefer a professional map that resembles the
terrain. It's not discontinuous in the game, it shouldn't be separate in the map. I can see a zooming map down to the
local area working best."

- There is **one chart**. It replaces the separate galaxy map, the sector map and the radar as a separate system. It zooms
  continuously from the whole system down to the rocks beside the ship, with no switch between map modes.
- It is drawn from the same world data the game simulates (sector terrain, rock fields, stations, hazards, traffic), with
  level of detail by zoom, so it looks like the place and not like icons on a void.
- The HUD minimap is the same chart at local zoom in a corner of the screen, not a second system.
- It is modelled on how current A-list space games do continuous system and local maps, sized for this engine, in the
  neon clockwork house style (12-08).
- It stays legible and fully usable by keyboard, mouse, controller and touch (the input-reach law).
- Live chart jobs that only add an objective, a route line or a layer to the old maps are superseded by the chart chain
  `fh2-d-chart-*` in `plans/first-hour/fh2-jobs.json`; the old maps and their callers are deleted at the end of that chain.

## Lead calls under owner delegation, 2026-12-10

The owner delegated these to the lead after the plan unification. Each is easy to flip; each has jobs in
`plans/first-hour/fh2-jobs.json`.

1. **One loadout screen, the "Rig", for both doors.** The ship itself is the screen, with a try-before-you-fit preview.
   Swarm and Adventure use the same screen with different shelves. Swarm stays bound by the 12-08 rule: all in-run power
   is earned in the run. (`fh2-d-rig-*`)
2. **One shared UI layout kit** built from layout primitives every screen composes, so overflow and overlap cannot happen.
   Today's per-screen size jobs still land; afterwards screens move onto the kit one job at a time and the per-screen
   checks fold into the kit's own check. (`fh2-d-layout-kit-*`)
3. **The practice yard sits beside Helios**, the first-hour hub: free throwables, a crusher, drone targets and a records
   board. Not Dione; the Dione target-practice offer is retired. (`fh2-d-practice-yard-*`)
4. **Each town gets its own radio flavour** through line writing and callsign style in the existing comms system. No new
   recorded voices. (`fh2-d-radio-town-*`)
5. **Swarm pilots are looks only:** portrait, livery and a quip. No passive, no ultimate, no starting card. Everyone starts
   a run equal (the 12-08 ruling). (`fh2-d-pilot-looks-*`)
6. **No power routing between weapons, shields and engines.** It is stat micromanagement in a physics brawler. Dropped; no
   job builds it and any old plan that asks for it is void.

## Owner direction 12-20: an outlaw sandbox with alien powers, the Rope larger than life, a world you fly down into

The owner, 2026-12-20, to the director. Kept as written.

> I have a vision of a space sandbox adventure game with amazing powers and awe-inspiring visuals and worlds, where your
> skills as a pilot and dogfighter launch you into a badass space outlaw career, where you quickly become embroiled with a
> conspiracy related to old alien technology, which either in pure form or reverse engineered begins entering the game and
> granting amazing powers to the player to manipulate their environment and do damage, so the progression of all the powers
> and weapons and how they're fun in the sandbox of this world which has to have character and be beautiful. But there's a
> flip side with the swarm mode where you're run through the skill tree fast in an arcade style addictive game that's almost
> like crimsonland mixed with no man's sky, that exposes the player to all the coolest powers quick and it's more adrenaline
> but shows the player how fun the gameplay mechanics can be.

> Recently i showed a video to an agent wherein there's a space gameplay like ours but it can zoom in smoothly to fly third
> person and that gives us a huge opportunity if you use that because plenty of this world can be only accessible if you fly
> down or up into it and have to switch views, but it makes infinite possibilities with the world we make

> And we haven't quite really connected the building mode where it was supposed to be a space building and mining and
> construction mini game that added strategic elements to acquiring large funds for things in the game

> The tether is a big part of the gameplay, spinning on things and launching off of them, I personally think there's
> opportunities in the gameplay to make that awesome by making it larger than life, easy to spin around things, slight speed
> up when the tether connects or maybe faster acceleration by a tad while connected and culminating in a bit of a launch when
> disconnected

What follows. The director's order in [the build map](../../build_map.md#directors-order--20-december-2026) carries each point.

- **The Rope is larger than life.** Easy to spin around things, a small gain in speed on contact or a little more
  acceleration on the line, and a launch on letting go. This extends the 12-13 ruling and changes none of it: F attaches,
  F again always lets go, there is no scripted throw on F, and mass still decides who moves (R12). Job PLAY-SWING.
- **The smooth zoom from overhead into third person is a pillar.** Parts of the world are reached only by flying down or
  up into them and changing view. The view switch stays the pilot's own and never moves the ship by itself (R23). The
  first such place is built once the fight holds its speed.
- **The building, mining and construction game is the way to large funds in Adventure.** It is connected to the economy as
  one thin loop first, then widened.
- **Adventure is the sandbox career and the alien technology is where its powers come from. Swarm is the fast run through
  the same powers.** This restates section 2 of [the game](01_THE_GAME.md).

### Director's calls of 12-20 that the owner may want to overrule

Each is easy to flip. They set the order of work. None removes anything from the game.

1. **The shared fight comes first, in one room.** Speed, the Rope and a readable picture are made right in the Foundry
   before any other place gets time, because both doors use the same flight, Rope, guns and powers. The alternative is
   to work on Adventure's world and story at the same time.
2. **Every batch ends with a build that is flown and timed.** The Play button stays the owner's. The director names a
   candidate only when it beats the build on the button, and the owner moves it.
3. **Vertical flight and the yard loop start once the fight holds its speed** in the Foundry and at Helios. The
   alternative is to start them now and accept more work on a game that is still slow.
4. **Ranked last:** new story acts and endings, new places, phone polish and the reset-code tidy-up.
5. **Version 1 is Swarm complete plus Adventure's first shift:** Helios and its two neighbours, Contract 47-A through
   Book 3, the first relic, the outlaw first hour, one claim and one deep place. Cut and deleted: the Circuits racing
   board, the kinetic league, the orbital gallery, the Swarm Hangar, Fortify and the older Boss Circuit. Everything
   later stays on the list at a lower rank.
6. **Where the powers come from.** The old technology is matter that weighs more near other pieces of itself. The ship's
   Rope core is a piece. A relic is a found piece and changes what one power does. After the first, a relic is never on
   the lane, which is the story reason the world has places above and below ([Adventure](05_ADVENTURE.md), 9A.1).
7. **The break roll and the two views.** The owner suggested a rail-shooter roll for the chase view on 20 December. The
   director's numbers: double-tap a turn key, 0.45 s, 1.2 hull widths, a missile's lock breaks in the middle 0.25 s,
   1.2 s between rolls. It works in both views and the game never switches view ([Combat](03_COMBAT.md), 12).
8. **Superseded.** See the Adventure flight decision below. Scored Swarm remains planar.
9. **The first hour holds an outlaw's door and a builder's door:** a fence at the Helios bar and a first claim for 600 cr
   from the Helios dockmaster. Today both are a sector away.
10. **Kiln's bet moves out of round one** to the breath between rounds, as one line with one key.
11. **One name for each thing.** The glossary and the three voices in [the build map](../../build_map.md#the-whole-game-area-by-area)
    bind every string a player reads. Line and Massline never appear on screen.
12. **The code diet deletes by rule,** not one file at a time: tests that only pin a document's wording, scripts with no
    live caller, and documents that are old orders. History keeps all of it.
13. **A director board.** Jobs marked for directors go only to the largest creative models (Fable, Opus, GPT Astra,
    Gemini Neon). Their output is finished design detail and the builder jobs that follow from it.

### Director's calls of 12-21 that the owner may want to overrule

On 21 December the owner asked for the game to be turned round: "do not stop tweaking and adding to the plans until you're
confident the work described would create a smash hit game, at least a viral hit, and fix any bad ideas", in a style that is
punk and edgy, "vaguely cyberpunk mixed with the tv show Firefly", "maybe Cowboy Bebop sort of". The answer is
[the hit-game sheet](../../plans/first-hour/briefs/dir.hit-game.md). Its calls, each easy to flip:

1. **The Rope is the star, and one sentence sells it:** every wreck sticks to your wrecking ball. The other tools feed it.
   It is the October direction (chained wrecks; what you can move grows) made into the base rule instead of a late card.
2. **The owner plays it before anything is built on it.** Ten minutes, one question. The director's earlier automatic switch
   to Telekinesis after two tries is superseded by the 23 December playtest direction below.
3. **Swarm is finished first and can be sold alone.** Adventure's new work waits until five strangers have played. Its door
   keeps opening and its saves keep loading. This moves calls 3, 5 and 6 above later; it cancels none of them.
4. **R7 stands: every tool works from the first second.** On a new profile a tool's slot is absent from the glass until a
   round teaches it or the pilot presses its key. Hidden, never locked.
5. **The fight is seen from closer:** 160 at rest, 200 for a pack, 240 on the Rope, up to 300 with a ball of three or more on it,
   for a let-go haul or for a boss.
6. **The score is a prison sentence,** shown in years, on a charge sheet. The stored score does not change.
7. **Walking out.** After rounds 10 and 20 the pilot may leave with the deposit so far. It counts as a win and opens more than
   dying does. The deposit is three thirds, one for each ten rounds.
8. **Space dodges.** This changes call 7 above from a double tap of a turn key. The roll is short and works in both views.
   Shift is speed only.
9. **Amended.** The 22 December decision removes the freight's text and squawk. Nobody dies in the Pit. No machine voice reads anything aloud.
10. **Foundation-first (14 December) is replaced** as the order of work. About twenty-six engine and tidying jobs that no
    player meets wait at the back of the list.
11. **English only until a language is really done.** The other four are one percent checked, so players are not offered them.
    Swarm is translated first, because it is short.
12. **The Arc Coil near the Foundry's start arrives in round 6.** From the first second it would do the haul's job for it. The
    coils and fire in the far wings stay.
13. **The Rope goes back to thin and blue.** A job from the director's own order on 21 December made it a thick white beam,
    against the owner's words of 14 December: "a thin line, blue, turning red with stress. Not a thick beam." That was wrong.
    FX-ROPE-THIN-AGAIN undoes it.
14. **Nothing in a room stands as high as the lens.** The closer camera of call 5 would have sat inside the Foundry's crane and
    column tops. They come down; the camera does not go back up.
15. **The first two milestones were cut hard:** about forty open jobs for the first swing, under fifty for five strangers. A job stays there only if the owner, or a stranger in their
    first ten minutes, would meet it. The rest keep their place further down.
16. **A free edition you play from a link, and "Beat my sentence".** Built after five strangers have said yes. Going public, and
    where it is hosted, is the owner's to say.
17. **The first breath shows one hand of three cards** and nothing else. The Bomb does 120, full strength out to 90 and nothing at
    130. The Picket, a new enemy, first appears in round 12.
18. **Cellmates: two ships, one iron ball, one hull between them.** For two people at one screen, and for friends far away through
    the store's own play-together streaming. It is the headline of the free update, two months after Swarm goes on sale, and
    nobody starts it before then. After one evening with two people the question is "did you two laugh?"; a no deletes it.
19. **The store page goes up by 15 March 2027 at the latest,** before the free edition, because a page collects people while it waits.
20. **Short clips go out every week from the first week the haul looks right.** The owner posts them, or says no. Nothing in the
    game waits for it, but it is the only way anybody hears of the game before June.
21. **The free edition is public a month before the June festival,** not saved for it. On 7 June the sale is confirmed for September
    if 2,000 people have asked to be told and no crash is open; if not it moves to November.
22. **A harder setting costs you more of your haul.** Today it sends more ships, which is more ammunition. A knock now takes one
    ship on Matinee, three on House Rules, four on Late Show and five on No Refunds. Matinee also hits softer.
23. **In Lagrange the core slings a haul you let go near it.** A law of the room for everybody, not a card. It is the one place
    where anything is added to the haul's own speed, and it never aims.
24. **Kiln's bet takes an ante.** A fifth of your Scrap, back if you win. Before, a lost bet cost nothing.
25. **A streamer's chat can be the pilots.** Type a channel once and the names of people talking there are on the ships. Off until
    somebody types one, and it reads names only.
26. **Simplified Chinese on the first day of sale,** ahead of the other three languages, if a reader who grew up with it has checked
    it by 15 August. This narrows call 11.
27. **Before Swarm is sold, somebody flies all of it,** and three people take it home for two evenings. If two of them do not start
    it again by themselves, the sale moves a month.
28. **The painted rooms and the poster cards are the house look.** Everything outside the fight is a painted place with stencil
    letters on bare steel, and every card is a printed gig poster. The older plan to draw card pictures as line diagrams and
    legendary emblems is dropped. All of these pictures are made by a painting tool and the store page says so.
29. **The picture a player saves is a gig poster of their crimes:** the sentence in huge letters, their real ship in four inks. It
    has no figures table and no card list. It is made to be sent. (See 40: it shows the ball too.)
30. **Nothing celebrates a miss.** A haul let go that hits nothing gets no word, no big sound and no slow beat. A gun kill is
    quieter than a haul kill.
31. **One line of bail explains why anybody is in the Pit:** Kiln holds your bail money, and thirty rounds gets it back. "Deposit"
    keeps its place in the words.
32. **The ball over the Foundry is made of the ships you lost.** After the owner's yes. It weighs the same for everybody.
33. **A big haul swings on a longer Rope,** from nine ships up, and the camera gives it room.
34. **Only the boss gets a slow last moment.** The slow beat at the end of every round is cut, and so is the popup that asked
    about a dare before every launch: dares are taken from More.
35. **Two build names change:** a Rope build is a Tow Truck and a hull build is a Battering Ram, because in this game everybody has
    a wrecking ball.
36. **The first four rounds are a ramp, one size of ship at a time.** A Corsair ends round 2 and a Reaver ends round 3, each alone and by
    name. The Reaver bounces off a small haul that is held and breaks when it is let go. Before this, nothing in the ten minutes the
    owner is asked to judge needed a let-go at all.
37. **Greed costs something.** From round 3 a ship that a wall or a machine knocks off your haul is gone. Before, you could pick it up
    again two seconds later. Off a ship too big to break they only scatter, so the lesson of round 3 can be tried again.
38. **Staying is worth more than leaving.** What a run opens is one, two, four or seven things by how much of the deposit you kept
    (it was one to four). From the fourth run on a death before three rounds are cleared opens nothing.
39. **The whole ball stays in the picture** all the way round, below you too, so the view opens as the ball grows once three ships are
    aboard: to about 290 for a full one, never past 300, or 330 for the giants of more than ten.
40. **The picture a player sends shows their own ball of wrecks,** made of the ships that were in it, and the store picture is the same
    scene. Both are drawn by a script from the game's own ships. Nothing in either is generated.
41. **Whose hands made it is asked once.** The owner is asked by 1 February whether a human print artist makes the dealt card posters and
    two rooms, and whether a band plays the Foundry's four layers. If the answer is no, what exists stays and the store page says how
    the pictures were made.
42. **Past round thirty the bosses nobody has met come first.** Before, the first new one came at round 60.
43. **Call-ins, bomb magazines and the ordnance top-up stay for sale** after rounds 10 and 20, as one row on the Bench, when the
    separate armory screen goes.

### Owner, 22 December 2026: selling is parked, and a report is not a result

- **Owner:** "we don't need to be thinking at all about steam yet, the game is still so broken and shitty". "we're trying to
  establish what we need to do to converge the game to its optimal state".
- **Follows:** no store, price, date, trailer, clip, web edition or paid outside help until the owner says the game is good.
  Those jobs sit at 97. Calls 16, 18, 19, 20 and 41 above wait with them, and nobody asks the owner about them.
- **Owner:** "A lot of times agents do reports and save them in the docs with 4k+ other reports and they never ever get read".
- **Follows:** nobody adds a report file. A finding is fixed, or becomes a job in the job list, or corrects the line in the
  sheet or on this page that is wrong. What fits none of those is said in the reply and let go.
- **What converges the game** is a build the owner plays and one question about it, not a document. The next one is the haul.

### Current direction · 23 December 2026

- **The owner's split.** Build the foundation in this repo. Keep the larger world, sector assets, optional encounters and later room designs in [PR #1368](https://github.com/coldshalamov/SpaceFace/pull/1368). They are intended for the launch game. Separating design work makes no promise about a release date. Selling stays parked.
- **Two hands.** One flies the ship. The other moves the alien nanobot swarm bonded to its targeting system. The centre is the pointer. Only the particles lag. Preserve existing control preferences when offering independent right-stick aim. See [CTRL-04](../bible/areas/controls.md) and [UI-05](../bible/areas/interface.md).
- **Two views.** The [22 December decisions](https://github.com/coldshalamov/SpaceFace/blob/01f3f7f5cbecfaa7093a694deafda00e57205e70/design/overhaul/00_RULINGS.md#owner-direction-12-22-the-places-and-no-squawk) apply to the shared mechanics. Free vertical steering in Adventure chase, level flight at the current height overhead, one simulation throughout. No marked activation zone. Scored Swarm stays flat. Police harpoons must leave a way to escape. The freight stays silent. Keep the ending for later.
- **Play comes first.** A time, a completion count or an enemy count helps locate a problem. It never licenses an ambush at spawn. Give the pilot enough information and control to attempt, miss, recover and choose to try again. As a design decision, investigate the move that failed before changing the game's premise. The owner decides whether to build on the swing.

### Current direction · 31 December 2026

**Owner on judgement.** “if the rule is wrong in some future case it wouldn’t allow for intelligence to play its part”

**Owner on play.** “Super simple mechanics like this are easy to understand and work with” and “But the player should still feel like it’s THEM doing it for the most part”

The owner offered examples to think from. A damaged engine could leave ships burning after they cross its wake. Shoot it where it lies, tow it, sling it, or weaken it first so the next collision sets it off. More line could put the pilot beyond the worst of the heat but still close enough to ride the shock wave.

The earlier clockwork reference still helps with the machine and its dial. A damaged machine can leak hot material. The [Crucible](../../src/render/vfx/hazardFireVfx.js) keeps its copper turns and vents plasma from the split casing. The leak follows the motion of the load.

A gravity well could gather a devastating load without getting harder to tow. A short line could keep you inside a shield or healing field. A shield might drop from an enemy, or orbiting energy could swat shots aside. A pilot power could charge an object for a deliberate detonation. Heavier loads could make bigger blasts and become possible as the power grows.

The common thread is how much a pilot can invent from a few legible properties. A small launch along the pilot's flight path might help a release feel effortless. A precise throw through a small target can still be a feat. These examples leave the object list, controls and tuning open. The [first swing](../bible/areas/pillars.md#pil-06-how-do-we-know-the-swing-is-fun) still needs the owner's hands.

**Owner on the look.** From the message the owner sent to start the 31 December art pass. It is direction, not a list of rules.

> “the stylistic influences are king here, remember that”

- The goal is a game that is “diverse visually, but things should be intentional and not just 'spaceship A' cookie cutter designs”. The style is “kind of edgy and punk rock as well, a bit horror influenced”. The message says there are no hard style rules to satisfy.
- Some characters and factions should feel like science-fiction le Carré. McCarthy in space is primal and dark, “maybe more biblically sinister somehow”. Bacigalupi brings the grit and the wreckage of industry, not “the corniness of traditional steampunk”.
- It also names gangsters and low-lifes, yakuza tattoo graphics on ships, and bloodstains that might be paint. In *Firefly*, sleek chrome federation ships were the contrast to the ragtag smugglers.
- An M-rated feel comes from style more than from blood and gore.

**What this changed.** The look rules in [FORGE](../../tools/blender/forge/FORGE.md) had become one finish for the whole fleet. They are now defaults, to drop when they do not fit the ship's owner.

### One decision that is the owner's

The music is synthesised. The arrangement being built is what a real score plugs into. A game at this bar needs a
composer or licensed tracks. Nothing waits on the answer.
