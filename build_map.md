# SpaceFace Build Map — the big chunks of work

**This file is the plan of work.** Big chunks for powerful agents live here, as do ideas that still
need a plan made from them. Status of what is landed or in flight lives in the [owner directions ledger](design/overhaul/26_OWNER_DIRECTIONS_LEDGER.md) and the [first-hour plan](design/overhaul/25_FIRST_HOUR_PLAN.md). Small, exact polish jobs belong
on the INFERENCE board ([`design/program/INFERENCE_IDEAS.md`](design/program/INFERENCE_IDEAS.md) and
[`design/program/INFERENCE_PLANTS.md`](design/program/INFERENCE_PLANTS.md)), run under
[`INFERENCE_LANES.md`](design/program/INFERENCE_LANES.md) with the workflows in
[`design/inference-workflows/README.md`](design/inference-workflows/README.md).

> **Current build plans — the Director's cut (2026-12-02).** This map is the index and the long-term
> plan. The plans below are its detailed extension and **the current order of work**; read them beside
> this page, before the rest of the map:
>
> | Start here | What it settles |
> |---|---|
> | [`DIRECTOR-BRIEF.md`](design/program/codex/DIRECTOR-BRIEF.md) | What the game is short of, the seven promises, what to protect, how to judge work |
> | [`PRIORITIES.md`](design/program/codex/PRIORITIES.md) | The order: the first route before everything else; Track A and Track B run together |
> | [`LEAD-ANSWERS.md`](design/program/codex/LEAD-ANSWERS.md) | Every open question the plan library raised, settled |
>
> The Director's-cut plans (each marked `Director's cut · 2026-12-02` or ending in a `Director's
> review`) **are the current build plans**: [CX-001](design/program/codex/CX-001-sixty-on-the-laptop.md)
> the frame, [CX-010](design/program/codex/CX-010-the-line-hummingbird-and-wrecking-ball.md) the Line,
> [CX-018](design/program/codex/CX-018-impact-without-shake.md) impact,
> [CX-019](design/program/codex/CX-019-the-camera-never-loses-the-fight.md) the camera,
> [CX-024](design/program/codex/CX-024-run-over-and-again.md) Run over,
> [CX-106](design/program/codex/CX-106-the-first-five-minutes-scored.md) the first five minutes,
> [CX-113](design/program/codex/CX-113-boss-design-sheets.md) the Iron Maw,
> [CX-131](design/program/codex/CX-131-title-scene-decided.md) the title,
> [CX-138](design/program/codex/CX-138-hud-content-contract.md) the HUD,
> [CX-144](design/program/codex/CX-144-level-up-cards-decided.md) the cards,
> [CX-181](design/program/codex/CX-181-the-foundry-is-a-place.md) the Foundry,
> [CX-182](design/program/codex/CX-182-shadows-and-the-floor-remembers.md) shadows and marks.
> They win over older text in the library or this map. [`WISH-THE-REPLAY.md`](design/program/WISH-THE-REPLAY.md)
> is the separate one-agent brief the owner dispatches; Codex does not build it.

The design it serves: [`design/overhaul/01_THE_GAME.md`](design/overhaul/01_THE_GAME.md) (what the
game is) and [`design/game/`](design/game/README.md) (docs 09–20, what the work must produce). The
[rulings](design/overhaul/00_RULINGS.md) override older wording wherever they conflict. Completed
work is struck from here and recorded in [`build_map_done.md`](build_map_done.md).

Landed since this map was consolidated (2026-11-27) also appears in `build_map_done.md`; an open
row below whose work already landed gets struck in the same commit that lands it.

# The current plans: the Director's cut and the Codex library (extension of this map)

Written 2026-12-01 for Codex while the lead is away until 2026-12-05 23:00, and cut over on 2026-12-02
against photographs of today's screens and a read of the shipped code. Start with
[`design/program/codex/README.md`](design/program/codex/README.md), then
[`DIRECTOR-BRIEF.md`](design/program/codex/DIRECTOR-BRIEF.md),
[`PRIORITIES.md`](design/program/codex/PRIORITIES.md) and
[`LEAD-ANSWERS.md`](design/program/codex/LEAD-ANSWERS.md). **The waves below say what can run in
parallel; `PRIORITIES.md` sets the order.** Each plan names its build-map chunk.
[`design/program/WISH-THE-REPLAY.md`](design/program/WISH-THE-REPLAY.md) is the separate one-agent
brief and sits outside this library on purpose: Codex does not build it.

| Wave | Plan | Chunk | The player-visible outcome |
|---|---|---|---|
|  | [CX-000](design/program/codex/CX-000-START-HERE.md) |  | START HERE: the handoff from the lead (2026-12-01 evening) and Codex's first day |
|  | [DIRECTOR-BRIEF](design/program/codex/DIRECTOR-BRIEF.md) |  | The Director’s cut (2026-12-02): what the game is short of, the seven promises, what to protect, and the rule for replacing shipped work. **Read before any plan** |
|  | [PRIORITIES](design/program/codex/PRIORITIES.md) |  | The order of work: the first route before everything else. **This sets the order; the waves below only say what can run in parallel** |
|  | [LEAD-ANSWERS](design/program/codex/LEAD-ANSWERS.md) |  | Every `LEAD-QUESTION` settled |
| B | [CX-181](design/program/codex/CX-181-the-foundry-is-a-place.md) | H/B | # CX-181: The Foundry is a place. The same hall, relit with stored light, with machines that kill and a first screen that shows one |
| B | [CX-182](design/program/codex/CX-182-shadows-and-the-floor-remembers.md) | H/B | # CX-182: Every body touches the floor, and the floor remembers. Laid shadows and lasting marks, in two draws |
|  | [CX-139](design/program/codex/CX-139-the-refusals-consolidated.md) | M (a guard on every plan) | # CX-139: The refusals, consolidated. What Codex must never build, however reasonable it seems |
| 1 | [CX-006](design/program/codex/CX-006-show-route-gate.md) | M (machinery) | # CX-006: The show-route gate. One command proves the first hour still works |
| 1 | [CX-007](design/program/codex/CX-007-player-bots.md) | M | # CX-007: Player bots that play like a person and report whether the game was fun |
| 1 | [CX-080](design/program/codex/CX-080-the-convergence-loop.md) | M | # CX-080: The convergence loop. How Codex knows the game got better, every hour, without a human |
| 1 | [CX-083](design/program/codex/CX-083-green-suite-zero-reds.md) | M | # CX-083: An honest green suite. Zero red tests on master, every test meaning something |
| 1 | [CX-109](design/program/codex/CX-109-review-and-integrate-every-pr.md) | M | # CX-109: Review and integrate every open PR and post-merge branch, measured, the owner's way |
| 2 | [CX-001](design/program/codex/CX-001-sixty-on-the-laptop.md) | A | # CX-001: Sixty on the owner's laptop. The Swarm frame rebuilt as a short draw list, with nothing dumber, uglier or emptier |
| 2 | [CX-002](design/program/codex/CX-002-ten-seconds-to-title.md) | A | # CX-002: Ten seconds to the title, five seconds into a run, and a first picture that sells it |
| 2 | [CX-003](design/program/codex/CX-003-finish-sim-hotpath.md) | A | # CX-003: Finish PR #1139 (the sim hot path) with exact equivalence, and land it |
| 2 | [CX-004](design/program/codex/CX-004-nothing-pops-nothing-vanishes.md) | A | # CX-004: Nothing pops in, nothing vanishes, and nothing moves at a different speed than the world |
| 2 | [CX-005](design/program/codex/CX-005-flight-responds-instantly.md) | A/B | # CX-005: Flight responds instantly. Input to motion within one frame, and the ship never ignores you |
| 2 | [CX-008](design/program/codex/CX-008-long-session-soak.md) | A/M | # CX-008: Two hours of play, no leak, no hitch growth, no crash |
| 2 | [CX-009](design/program/codex/CX-009-never-crash-never-lose-progress.md) | A/M | # CX-009: Never crash, never lose progress. Every failure recovers in place |
| 2 | [CX-056](design/program/codex/CX-056-the-one-voice.md) | I/J | # CX-056: The one voice. Deadpan ledger, loud physics. Every word a player reads |
| 2 | [CX-081](design/program/codex/CX-081-one-system-per-idea.md) | M | # CX-081: One system per idea. Delete the duplicates, the dead code and the retired machinery |
| 2 | [CX-082](design/program/codex/CX-082-owner-performance-overlay.md) | M/A | # CX-082: An owner performance overlay. One key shows what the frame is spending, in plain words |
| 2 | [CX-084](design/program/codex/CX-084-docs-agents-can-trust.md) | M | # CX-084: Documentation agents can trust. The front door, the maps and the rules match the code, with stale orders deleted |
| 2 | [CX-090](design/program/codex/CX-090-the-ten-minute-card.md) | M | # CX-090: The ten-minute card. The owner's own checklist, made into a harness Codex can run every day |
| 2 | [CX-104](design/program/codex/CX-104-release-discipline.md) | M | # CX-104: Release discipline. Every build is reproducible, versioned and checked, and a bad one can be rolled back in a minute |
| 3 | [CX-010](design/program/codex/CX-010-the-line-hummingbird-and-wrecking-ball.md) | B | # CX-010: The Line. It is the most complete system in the game; measure whether throws land, then tune what exists |
| 3 | [CX-011](design/program/codex/CX-011-every-gun-trades-damage-for-kick.md) | B | # CX-011: Every gun trades damage for kick, measured, and a cannon is also a cue |
| 3 | [CX-012](design/program/codex/CX-012-the-room-is-a-weapon.md) | B/C | # CX-012: The room is a weapon. Every arena has kill machines, and a room kill pays more than a bullet |
| 3 | [CX-013](design/program/codex/CX-013-the-tumble-and-the-tumbler-gun.md) | B | # CX-013: The tumble: knocked ships go end over end like TIE fighters, and the Tumbler gun makes it a build |
| 3 | [CX-014](design/program/codex/CX-014-gravity-wells-black-holes-planets.md) | B/E | # CX-014: Gravity wells, black holes and planets are stage weapons you can see and use |
| 3 | [CX-015](design/program/codex/CX-015-readable-at-any-density.md) | B/I | # CX-015: Readable at any density. Find your ship in half a second, read every hit in one frame |
| 3 | [CX-018](design/program/codex/CX-018-impact-without-shake.md) | B | # CX-018: Every hit lands on the thing hit. Most of it is built; this plan closes five real gaps, with no shake and no stopped time |
| 3 | [CX-019](design/program/codex/CX-019-the-camera-never-loses-the-fight.md) | B | # CX-019: The camera never loses the fight, never shakes, and frames what matters |
| 3 | [CX-020](design/program/codex/CX-020-thirty-composed-rounds.md) | C | # CX-020: Thirty composed rounds. Each round has a name, a cast, a twist and a moment, and a bot proves it |
| 3 | [CX-021](design/program/codex/CX-021-six-bosses.md) | C | # CX-021: Six bosses that each teach a verb and die like a set piece |
| 3 | [CX-024](design/program/codex/CX-024-run-over-and-again.md) | C | # CX-024: Run Over → Again in five seconds, with a summary that makes you want one more |
| 3 | [CX-028](design/program/codex/CX-028-enemy-roster-roles.md) | B/C | # CX-028: An enemy roster where every kind has a job, a silhouette and a counter |
| 3 | [CX-030](design/program/codex/CX-030-adventure-first-hour.md) | D | # CX-030: Adventure's first hour plays clean from undock to the second job, with zero dead ends |
| 3 | [CX-052](design/program/codex/CX-052-powers-force-made-visible.md) | B/H | # CX-052: The five powers at the A-list bar. Force made visible, on surfaces and bodies |
| 3 | [CX-053](design/program/codex/CX-053-no-placeholder-shapes.md) | H | # CX-053: No placeholder shapes anywhere a player can reach. Every box, slab and pod is a real asset |
| 3 | [CX-054](design/program/codex/CX-054-the-title-is-a-lit-place.md) | H/I | # CX-054: The title is a lit place. The first ten seconds sell the game |
| 3 | [CX-055](design/program/codex/CX-055-one-finish-every-screen.md) | I | # CX-055: One finish across every screen: the HUD's polish everywhere, on a phone, with a controller |
| 3 | [CX-057](design/program/codex/CX-057-teach-by-play.md) | I/C/D | # CX-057: Teach by play. The first ten minutes teach every verb without a wall of text |
| 3 | [CX-064](design/program/codex/CX-064-side-modes-finished-or-hidden.md) | D/M | # CX-064: Side modes are finished or not reachable: the rover, Field Build, third-person and planets |
| 3 | [CX-070](design/program/codex/CX-070-web-release.md) | M/I | # CX-070: The web release. Strangers open a link and play a smooth, complete game: fast, cached, honest about limits |
| 3 | [CX-085](design/program/codex/CX-085-the-electron-shell.md) | M/I | # CX-085: The Play SpaceFace shell. It launches like a real game: one click, full screen, the right icon, never a dev window |
| 3 | [CX-092](design/program/codex/CX-092-gun-families-complete.md) | B | # CX-092: The gun families complete. Every family distinct in damage, kick, rhythm, sound and look |
| 3 | [CX-106](design/program/codex/CX-106-the-first-five-minutes-scored.md) | C/D/I | # CX-106: The first five rounds, scripted second by second. Five lessons, each one the easiest way to win, ending in a boss you feed |
| 3 | [CX-113](design/program/codex/CX-113-boss-design-sheets.md) | C | # CX-113: Boss design sheets. Exact phases, telegraphs, timings, weak points and deaths for all six (implements CX-021) |
| 3 | [CX-114](design/program/codex/CX-114-the-thirty-rounds-table.md) | C | # CX-114: The thirty rounds, decided. Name → twist → cast → gates → the moment (the lead's table; Codex implements, never redesigns) |
| 3 | [CX-115](design/program/codex/CX-115-gun-families-decided.md) | B | # CX-115: The gun families, decided. Damage, kick, rhythm, heat, status, look and sound per family (implements CX-011/CX-092) |
| 3 | [CX-120](design/program/codex/CX-120-enemy-sheets-decided.md) | B/C | # CX-120: Enemy sheets, decided. Size, speed, attacks with exact telegraphs, behaviour and the counter for every kind (implements CX-028) |
| 3 | [CX-121](design/program/codex/CX-121-interface-states-decided.md) | I | # CX-121: Interface states, decided. Every control's look in every state, plus each show-route screen's primary action (implements CX-055) |
| 3 | [CX-131](design/program/codex/CX-131-title-scene-decided.md) | H/I | # CX-131: The title scene, decided. Camera, staging, light and the tug loop, in numbers (implements CX-054) |
| 3 | [CX-137](design/program/codex/CX-137-the-numbers-sheet.md) | B/F | # CX-137: The numbers sheet. Starting values for every tunable the plans named without a number (CX-103 tunes within ±20%) |
| 3 | [CX-138](design/program/codex/CX-138-hud-content-contract.md) | I | # CX-138: The HUD content contract. Exactly what the HUD shows in each mode, and nothing else (guards CX-055 and every plan that adds UI) |
| 3 | [CX-144](design/program/codex/CX-144-level-up-cards-decided.md) | C/I | # CX-144: Level-up cards, decided. What a card shows, how three are chosen, and how the six seconds feel (implements CX-022/023) |
| 3 | [CX-145](design/program/codex/CX-145-death-time-and-saves-decided.md) | E/F | # CX-145: Death, time and saves in Adventure, decided. The rules Codex must not invent (affects CX-034, CX-037, CX-041, CX-073, CX-099) |
| 3 | [CX-147](design/program/codex/CX-147-door-pause-settings-decided.md) | I | # CX-147: The Swarm door, the pause menu and Settings, decided. Content and order (a content contract; the layout stays as today) |
| 3 | [CX-153](design/program/codex/CX-153-flight-feel-decided.md) | B | # CX-153: Flight feel, decided. Time to speed, turn, stop and boost per hull class, and what the assist does (guards CX-005/047) |
| 3 | [CX-154](design/program/codex/CX-154-powers-and-statuses-numbers-decided.md) | B | # CX-154: The five powers and the statuses, in numbers (implements CX-052, CX-017 and POWERS-PHYSICS-1's targets) |
| 3 | [CX-155](design/program/codex/CX-155-enemy-bodies-decided.md) | H/B | # CX-155: Enemy bodies, decided. Which existing hull each enemy kind wears, and its role marker, so no new art is invented (implements CX-028/120) |
| 3 | [CX-177](design/program/codex/CX-177-the-collision-law.md) | B | # CX-177: The collision law. Bumps are free, slams hurt, and nothing pinballs unless the player started it |
| 3 | [CX-178](design/program/codex/CX-178-shields-and-hull-decided.md) | B | # CX-178: Shields and hull, decided. How damage is absorbed, recovered and shown (guards every combat plan) |
| 4 | [CX-016](design/program/codex/CX-016-towable-hazards-totems.md) | B | # CX-016: Towable hazards. Latch an Arc Coil, a gravity totem or a brazier and drag it into the fight |
| 4 | [CX-017](design/program/codex/CX-017-statuses-as-physics.md) | B | # CX-017: Statuses that matter. Fire spreads, cryo slows mass, shock arcs, and each meets the room |
| 4 | [CX-022](design/program/codex/CX-022-destination-builds-in-one-run.md) | C/F | # CX-022: Every destination build is reachable in one Swarm run, and feels like its sentence |
| 4 | [CX-023](design/program/codex/CX-023-crate-and-forge.md) | C | # CX-023: The Crate and the Forge. Spending scrap on the floor mid-round is fast, juicy and readable |
| 4 | [CX-026](design/program/codex/CX-026-swarm-arenas.md) | C/H | # CX-026: Five Swarm arenas, each a lit industrial room with its own machines and a sky you'd recognise |
| 4 | [CX-027](design/program/codex/CX-027-swarm-between-runs.md) | C/F | # CX-027: Between Swarm runs. What carries over (a little), what resets (almost everything), and why you queue again |
| 4 | [CX-029](design/program/codex/CX-029-line-heads-and-multi-line.md) | B/F | # CX-029: Line heads and the second Line. Chain, Coupler, Hook and Magnet, and the Bolas |
| 4 | [CX-031](design/program/codex/CX-031-road-cast-and-towns.md) | D/E | # CX-031: The road has a cast and the towns have a recipe, so travel is never empty |
| 4 | [CX-032](design/program/codex/CX-032-mining-laser-and-rover.md) | F | # CX-032: Mining. The laser is quick and random, the rover is exact, and the player naturally graduates |
| 4 | [CX-036](design/program/codex/CX-036-swarm-to-adventure-catalogue.md) | F | # CX-036: The shop window. Everything you used in Swarm appears in Adventure's catalogue with where to get it |
| 4 | [CX-037](design/program/codex/CX-037-economy-that-adds-up.md) | F | # CX-037: An economy that adds up. Labour, then capital, then the monster ship, on a curve that feels earned |
| 4 | [CX-042](design/program/codex/CX-042-stations-as-lit-places.md) | D/H | # CX-042: Stations are lit places you arrive at. Helios first, from the approach to the berth to the screens |
| 4 | [CX-043](design/program/codex/CX-043-the-chart-and-navigation.md) | D/I | # CX-043: The chart and navigation. A map you can read in a second, and travel that never gets you lost |
| 4 | [CX-045](design/program/codex/CX-045-pilot-tree-specialise-or-stay-ordinary.md) | F | # CX-045: The Pilot Tree. Six styles, capstones that break rules, and the math proves specialising wins |
| 4 | [CX-046](design/program/codex/CX-046-line-class.md) | F | # CX-046: Line Class. Tonnes moved in either door raise one shared rank that unlocks Line techniques |
| 4 | [CX-047](design/program/codex/CX-047-hulls-light-and-heavy.md) | F/H | # CX-047: Hulls. Light, medium and heavy ships play differently on the same rope, and each hull has an identity |
| 4 | [CX-049](design/program/codex/CX-049-salvage-and-wrecks.md) | F/E | # CX-049: Salvage. Every wreck is a physical prize you can tow, crack open and sell |
| 4 | [CX-050](design/program/codex/CX-050-three-reference-frames.md) | H | # CX-050: Light like the three reference frames: every glow has a source and lands on a surface |
| 4 | [CX-051](design/program/codex/CX-051-one-effects-language.md) | H | # CX-051: One effects language. Muzzle flashes, thrusters, explosions and sparks are force made visible, the same way everywhere |
| 4 | [CX-058](design/program/codex/CX-058-settings-that-respect-the-player.md) | I | # CX-058: Settings that respect the player: one preset chosen once, full remapping, real accessibility |
| 4 | [CX-061](design/program/codex/CX-061-radio-and-barks.md) | J/I | # CX-061: Radio and barks. One voice, the right mode, never twice, never over the action |
| 4 | [CX-068](design/program/codex/CX-068-madame-kiln-hosts-the-pit.md) | C/J | # CX-068: Madame Kiln hosts the Pit. Swarm is a show with a host who notices what you do |
| 4 | [CX-071](design/program/codex/CX-071-phones.md) | I/M | # CX-071: Phones. Landscape twin-stick play that feels native, at a steady frame rate, with readable text |
| 4 | [CX-072](design/program/codex/CX-072-controllers.md) | I | # CX-072: Controllers. Full parity, the right glyphs, and rumble that tells you mass |
| 4 | [CX-086](design/program/codex/CX-086-ships-move-like-machines.md) | H/B | # CX-086: Ships move like machines. Thrusters fire where the physics says, hulls bank, and engines show effort |
| 4 | [CX-087](design/program/codex/CX-087-rocks-and-fields.md) | H | # CX-087: Rocks and fields. Asteroids look heavy, varied and lit, because they are the game's ammunition |
| 4 | [CX-088](design/program/codex/CX-088-region-skies.md) | H/E | # CX-088: Region skies you'd recognise in a screenshot. Each region has its sky, its sun and its light |
| 4 | [CX-089](design/program/codex/CX-089-difficulty-as-composition.md) | C | # CX-089: Difficulty as composition. Easy, Normal and Hard change who shows up and how they fight, never their hit points |
| 4 | [CX-091](design/program/codex/CX-091-living-traffic.md) | E | # CX-091: Living traffic. Helios and the lanes are busy with ships doing visible work, calm until you touch them |
| 4 | [CX-093](design/program/codex/CX-093-pickups-glow-from-within.md) | B/H | # CX-093: Pickups and canisters glow from their own material, read at a glance, and can be thrown |
| 4 | [CX-094](design/program/codex/CX-094-the-shipyard.md) | F/I | # CX-094: The shipyard. Your hull on a lit stand, parts fitted in place, choices you can feel before you buy |
| 4 | [CX-097](design/program/codex/CX-097-lanes-are-fun.md) | D | # CX-097: Lanes are fun to fly. Drafting, lane boost, and choosing your line through the field |
| 4 | [CX-099](design/program/codex/CX-099-jobs-are-physical.md) | D/F | # CX-099: The job board. Every job is a physical verb, eight kinds, so the work itself is fun |
| 4 | [CX-103](design/program/codex/CX-103-balance-by-bots.md) | F/C | # CX-103: Balance by bots. A weekly sweep of every build, gun, power, hull and round, tuned in data within the rulings |
| 4 | [CX-105](design/program/codex/CX-105-signature-moments-and-the-incident-report.md) | B/L | # CX-105: Signature moments. The game reliably produces twenty moments people want to share, recognises them, and files an incident report |
| 4 | [CX-107](design/program/codex/CX-107-the-line-has-a-mastery-ceiling.md) | B/C | # CX-107: The Line has a mastery ceiling. Swing-traversal, five named techniques, and Line Trials with ghosts and medals |
| 4 | [CX-116](design/program/codex/CX-116-pilot-tree-nodes-decided.md) | F | # CX-116: The Pilot Tree, decided. Every node of the six styles and Industry (implements CX-045; keep existing node names where they match) |
| 4 | [CX-117](design/program/codex/CX-117-fifteen-hulls-decided.md) | F | # CX-117: The fifteen hulls, decided. Mass class, handling, mounts and one signature rule each (implements CX-047) |
| 4 | [CX-118](design/program/codex/CX-118-look-parameters-decided.md) | H | # CX-118: Look parameters, decided. Light, material, sky and post values per scene, so the look never drifts (implements CX-050/051/088) |
| 4 | [CX-122](design/program/codex/CX-122-economy-numbers-decided.md) | F | # CX-122: Economy numbers, decided. Prices and pays that make CX-037's curve real (credits; tuned only by CX-103 within ±20%) |
| 4 | [CX-123](design/program/codex/CX-123-swarm-scrap-economy-decided.md) | C | # CX-123: Swarm's scrap economy, decided. What kills pay, what the Crate and the Forge cost, and how a run ramps (implements CX-023) |
| 4 | [CX-126](design/program/codex/CX-126-line-trial-courses-decided.md) | B/C | # CX-126: The ten Line Trial courses, decided. Name, place, the line through it, and the technique each teaches (implements CX-107) |
| 4 | [CX-128](design/program/codex/CX-128-rover-minigame-decided.md) | F | # CX-128: The rover minigame, decided. Two minutes, exact blocks, fuel and depth (implements CX-032) |
| 4 | [CX-133](design/program/codex/CX-133-map-glyphs-decided.md) | I | # CX-133: Map glyphs, decided. One glyph per thing across the minimap, the chart and the HUD (implements CX-043) |
| 4 | [CX-135](design/program/codex/CX-135-effects-sheet-decided.md) | H/B | # CX-135: The effects sheet, decided. Size, life, count and colour for every common effect (implements CX-051/018/013) |
| 4 | [CX-136](design/program/codex/CX-136-arena-layouts-decided.md) | C/H | # CX-136: Arena layouts, decided. Floor, gates, machines, cover and rock spawns for the five arenas (implements CX-026) |
| 4 | [CX-140](design/program/codex/CX-140-phone-and-pad-feel-decided.md) | I | # CX-140: Phone controls and pad rumble, decided. Layout in px and rumble in numbers (implements CX-071 and CX-072) |
| 4 | [CX-146](design/program/codex/CX-146-station-tabs-decided.md) | I/D | # CX-146: Station tabs, decided. What Jobs, Market, Shipyard and People show, row by row (a content contract; the layout stays as today) |
| 4 | [CX-149](design/program/codex/CX-149-names-decided.md) | J | # CX-149: Names, decided. Rivals, ships, wrecks, rocks and places Codex may draw from (no other names may be invented) |
| 4 | [CX-157](design/program/codex/CX-157-forged-guns-decided.md) | B/F | # CX-157: Forged guns, decided. One Forged variant per family: a stat step and one named trait (implements CX-023/036/092) |
| 5 | [CX-025](design/program/codex/CX-025-daily-seed-and-run-card.md) | C | # CX-025: A daily seed, a local best board, and a run card people can share |
| 5 | [CX-033](design/program/codex/CX-033-asteroid-build-puzzle.md) | F | # CX-033: The asteroid build puzzle. Build inside a rock, where what is next to what decides everything |
| 5 | [CX-034](design/program/codex/CX-034-drones-and-yard-raids.md) | E/F | # CX-034: Drones carry the money, pirates hunt the drones, and your yard gets raided by named Swarm rounds |
| 5 | [CX-035](design/program/codex/CX-035-wingmen.md) | D/G | # CX-035: Wingmen you hire and command. They fly competently, use the Line, and obey one radial |
| 5 | [CX-038](design/program/codex/CX-038-the-world-remembers.md) | E/G | # CX-038: The world remembers. Factions, named rivals, and places that change because of you |
| 5 | [CX-039](design/program/codex/CX-039-ghost-stealth.md) | B/D | # CX-039: The Ghost. Cold drift, shadows, sabotage, and the shot from out of sight |
| 5 | [CX-040](design/program/codex/CX-040-refining-and-processing.md) | F | # CX-040: Refining. Raw ore becomes worth more, if you have the skill, the building and the right neighbour |
| 5 | [CX-041](design/program/codex/CX-041-asteroids-restore-world-persists.md) | E | # CX-041: Asteroids heal slowly, yards stay forever, and the galaxy never runs out |
| 5 | [CX-044](design/program/codex/CX-044-comms-hail-threaten-bribe.md) | D/E | # CX-044: Comms. Hail, threaten, bribe or request, with physical outcomes and no dialogue trees |
| 5 | [CX-048](design/program/codex/CX-048-your-gear-shows-on-your-hull.md) | F/H | # CX-048: Your gear shows on your hull, with your kill tally and your scars |
| 5 | [CX-059](design/program/codex/CX-059-accessibility-deep.md) | I | # CX-059: Accessibility beyond settings: threat cues that don't rely on colour, captions with speakers, one-handed play |
| 5 | [CX-060](design/program/codex/CX-060-campaign-arc-through-play.md) | J | # CX-060: The campaign arc, told through fights. From hired labour to owner, against the people who used to beat you |
| 5 | [CX-063](design/program/codex/CX-063-faction-identities.md) | J/H | # CX-063: Factions you can tell apart at a glance: hulls, colours, lights, voices and how they fight |
| 5 | [CX-065](design/program/codex/CX-065-adaptive-music.md) | K | # CX-065: Adaptive music. The score breathes with the fight, per place, with no gaps or jumps |
| 5 | [CX-066](design/program/codex/CX-066-mass-aware-sound.md) | K | # CX-066: Mass-aware sound. Heavy things thud, light things ping, the Line creaks, and every power has a signature |
| 5 | [CX-067](design/program/codex/CX-067-ui-sound.md) | K/I | # CX-067: UI sound. Every press, hover, open and roll has a quiet, consistent sound family |
| 5 | [CX-073](design/program/codex/CX-073-save-portability.md) | M | # CX-073: Saves travel. Export, import, and the web and Electron builds sharing one format |
| 5 | [CX-074](design/program/codex/CX-074-high-preset-earns-its-name.md) | H/A | # CX-074: The High preset earns its name on a discrete GPU: the same game, richer, never different |
| 5 | [CX-078](design/program/codex/CX-078-achievements-that-teach.md) | I/F | # CX-078: Achievements and statistics that teach the game's depth instead of counting chores |
| 5 | [CX-098](design/program/codex/CX-098-yard-defence-layout.md) | F/E | # CX-098: Yard defence. Turrets, traps and choke points you lay out, tested by raids you fight in |
| 5 | [CX-101](design/program/codex/CX-101-the-world-at-scale.md) | E/D | # CX-101: The world at scale. Six regions of places that pass the Town Recipe, generated from data and validated by bots |
| 5 | [CX-108](design/program/codex/CX-108-the-story-spine.md) | J | # CX-108: The story spine. The Reach runs on debt, and the Pit is where debts are paid in spectacle (lead-written; use, don't extend) |
| 5 | [CX-119](design/program/codex/CX-119-sound-direction-decided.md) | K | # CX-119: Sound direction, decided. Every family's character and every place's music, so no sound is a guess (implements CX-065/066/067) |
| 5 | [CX-124](design/program/codex/CX-124-towns-and-residents-decided.md) | E/D | # CX-124: Towns and residents, decided. What each of the 18 towns is, its hazard, its landmark, and one resident with a want (implements CX-031/101) |
| 5 | [CX-125](design/program/codex/CX-125-campaign-missions-decided.md) | J | # CX-125: The campaign's missions, decided. Every mission in Acts I-V: the objective, the verbs, the failure mutation and the radio lines (implements CX-060 with CX-108's canon) |
| 5 | [CX-127](design/program/codex/CX-127-asteroid-works-view-decided.md) | F/I | # CX-127: The asteroid works view, decided. How the build puzzle looks and is controlled (implements CX-033's UI) |
| 5 | [CX-134](design/program/codex/CX-134-faction-palettes-decided.md) | H/J | # CX-134: Faction palettes and markings, decided. Exact colours and one marking each (implements CX-063) |
| 5 | [CX-142](design/program/codex/CX-142-moments-of-the-adventure-decided.md) | J/I | # CX-142: Adventure's crafted moments, decided. The ticket paid, the raid warning, the wingman's voice, and the endings (implements CX-034/035/108) |
| 5 | [CX-148](design/program/codex/CX-148-codex-and-records-screens-decided.md) | I | # CX-148: The codex, catalogue, achievements and statistics screens, decided (a content contract; the layout stays as today) |
| 5 | [CX-150](design/program/codex/CX-150-world-progression-decided.md) | E/G | # CX-150: World progression, decided. Region unlocks, ore by region, the front's sectors and standing levels (implements CX-032/038/062/101/125) |
| 5 | [CX-152](design/program/codex/CX-152-yards-in-the-world-decided.md) | H/F | # CX-152: Yards in the world, decided. How a player's asteroid works and drones look from the cockpit (implements CX-033/034/041 visuals) |
| 5 | [CX-156](design/program/codex/CX-156-adventure-encounters-decided.md) | D/E | # CX-156: Adventure encounters by region, decided. Who you meet, how many, and how dangerous (implements CX-031/062/101 combat content) |
| 5 | [CX-158](design/program/codex/CX-158-cosmetics-and-swarm-hulls-decided.md) | F | # CX-158: Cosmetics and Swarm hull availability, decided (every unlockable look, and when each hull appears in the Pit) |
| 5 | [CX-159](design/program/codex/CX-159-the-crowd-and-the-house-lights.md) | C/H | # CX-159: The crowd and the house lights. The Pit feels like a show through light in the room, never through HUD |
| 5 | [CX-160](design/program/codex/CX-160-the-line-in-daily-life.md) | B/D | # CX-160: The Line in daily life. Hitch a ride, rescue the pods, anchor to the world: the hero verb beyond combat |
| 5 | [CX-166](design/program/codex/CX-166-kilns-wagers.md) | C | # CX-166: Kiln's wagers. Before some rounds, Kiln offers a bet: a self-imposed rule for a bigger payout, accepted with one key |
| 5 | [CX-175](design/program/codex/CX-175-the-practice-yard.md) | D/B | # CX-175: The practice yard. A sandbox beside Helios where every verb is free to play with, and the shipyard's Try lives |
| 5 | [CX-176](design/program/codex/CX-176-cargo-has-mass.md) | B/F | # CX-176: Cargo has mass. What you carry hangs off your hull, slows your turns, and makes you the wrecking ball |
| 5 | [CX-179](design/program/codex/CX-179-the-rock-jam.md) | D/B | # CX-179: The rock jam. The owner's favourite image, ploughing a rock field into the enemy, arrives in Adventure's second hour, not its fortieth |
| 5 | [CX-180](design/program/codex/CX-180-pit-nights-from-adventure.md) | C/F | # CX-180: Pit nights from Adventure. Entering Kiln's Pit from the Reach: what you bring, what you win, what carries back |
| 6 | [CX-062](design/program/codex/CX-062-the-war-front.md) | G | # CX-062: The war is a front line on the map that moves because of what players do |
| 6 | [CX-075](design/program/codex/CX-075-the-signature-minute.md) | L | # CX-075: The signature minute. One minute of play that is only possible in SpaceFace, captured and shareable |
| 6 | [CX-079](design/program/codex/CX-079-clips-and-photo-mode.md) | L/I | # CX-079: Clips and a photo mode. The moments players want to share, captured without a hitch |
| 6 | [CX-100](design/program/codex/CX-100-the-stage-one-acceptance.md) | M (the capstone) | # CX-100: Stage one's acceptance. "No lapse in quality that anyone would notice", checked all at once |
| 6 | [CX-102](design/program/codex/CX-102-store-ready-desktop-build.md) | M | # CX-102: A store-ready desktop build. Packaged, signed-ready, controller-native, with nothing a store would reject |
| 6 | [CX-161](design/program/codex/CX-161-space-weather.md) | E | # CX-161: Space weather. Four roaming physical events that reroute your day, announced, calm until you fly into them |
| 6 | [CX-163](design/program/codex/CX-163-pit-champions-loose-in-the-reach.md) | C/E | # CX-163: Pit champions loose in the Reach. The bosses you met in Swarm escape into Adventure as bounties (a seam between the doors) |
| 6 | [CX-164](design/program/codex/CX-164-home-the-hangar-and-the-trophy-wall.md) | F/E | # CX-164: Home. Your first yard grows a hangar where your hulls wait and a trophy wall that remembers every fight |
| 6 | [CX-167](design/program/codex/CX-167-the-ghost-hears-them.md) | B/D | # CX-167: The Ghost hears them. Running cold near enemies picks up their comms, which reveal ambushes, convoys and stashes |
| 6 | [CX-170](design/program/codex/CX-170-after-thirty-the-endless-ledger.md) | C | # CX-170: After thirty, the Endless Ledger. A post-game Pit where twists stack and the house keeps raising the stakes |
| 6 | [CX-174](design/program/codex/CX-174-the-pit-keeps-time.md) | C/K | # CX-174: The Pit keeps time. Wave releases, gate lights and Kiln's lines land on the music's bar, so a round feels conducted |
| 7 | [CX-076](design/program/codex/CX-076-the-weight-expansion.md) | N | # CX-076: THE WEIGHT. The expansion bible's heaviest ideas, after stage one's gate |
| 7 | [CX-077](design/program/codex/CX-077-alien-ecology.md) | O | # CX-077: The alien ecology. Living things in the deep that obey the same physics and change how you fight |

## How to take a chunk

A **chunk** is a player-visible area of work big enough that one strong agent invents the mechanism
and lands it in slices. Take one chunk; do not spread ten ways. Within a chunk:

1. **Look before planning.** Read the live owners the chunk names and the ordinary route a stranger
   hits. If the outcome is already true on the default route, strike the row instead of rebuilding it.
2. **Invent the mechanism.** The chunk names the feeling and the outcome, not the implementation. A
   better foundation than the paragraph is the point.
3. **Land slices the player can feel.** One slice = one commit the player can perceive on the
   ordinary route. The chunk stays open until the feeling is ordinary.
4. **Write the follow-up chores.** When a chunk lands, spend the last fifteen minutes writing the
   small, exact follow-ups it opened — plants, one-line fixes, wording sweeps, wiring checks — into
   [`INFERENCE_IDEAS.md`](design/program/INFERENCE_IDEAS.md) (append under a `## SEED <CHUNK-ID>`
   heading) or [`INFERENCE_PLANTS.md`](design/program/INFERENCE_PLANTS.md) *Suggestions*. A chore
   line names the player-visible change, the exact paths, the done check, and what not to invent.
   Small agents then carry the idea further than one sitting could.
5. **Check what the change actually checks.** Numbers or it did not happen: a fixed seed, a before
   and after, the player units the row names. Anything visible is judged by opening the frame and
   looking at it. `npm run check:sim` replays a golden — re-record it in the same change only if the
   change was meant to alter simulation behaviour; otherwise a moved hash is a bug.
6. **Report in player words:** what a player now gets, what you checked and what it showed, what is
   still wrong or unverified.

**The craft floors** (from the rulings and the old board's hard-won list):

- One game path. No second physics, cargo, heat, AI or mission system. Browser and Electron are
  shells of the same game.
- Never answer feel with content; never fix speed by making the game dumber, uglier or emptier (R14).
  Never clamp given momentum, never give an NPC a gyro, never scale hit points.
- Starter tools stay on; no overheat lock, no ammo starvation, no tool that quits after a second.
- Failure mutates the situation instead of reloading it. No mission-fail flags where a world
  consequence was named.
- Feel guts (the ship ignores you, the camera loses the fight) go through
  [`design/program/FUN_CONVERGENCE_LOOP.md`](design/program/FUN_CONVERGENCE_LOOP.md), never through
  scenery.
- Sim code never imports Three.js or touches the DOM; deterministic code uses `state.rng` and
  `state.simTime`; one owner per piece of state (root `AGENTS.md`).
- Shared checkout: check `git status` for other agents' live, exact paths and work beside foreign
  hunks; commit only your own files by exact path. Never a tree-wide reset/restore/clean/stash.

**Refusals that apply to every chunk** (details: §Refusals at the bottom): no empire-management
screen, no dialogue-RPG conversion, no second renderer, no starter-tool limits, no loot-rarity
grind loop (rarity as flavour is fine), no content volume to fix a feel problem, no fact without a
simulation reader the player can fly into.

---

## 2026-11-29 — plan of record for performance, stability and finishing

- **Performance and stability first:** [design/overhaul/23_BACKEND_PROGRAM.md](design/overhaul/23_BACKEND_PROGRAM.md) (ranked rows R1–R21,
  rules, guards), with [21](design/overhaul/21_ONE_OWNER_PLAN.md) (owners, measured split, the owner's symptom table) and
  [22](design/overhaul/22_UNIFIED_SYSTEMS.md) (contracts and the ten unified systems). It supersedes Chunk A's method; Chunk A's goal stands.
- **Then finishing:** [design/overhaul/24_FINISH_PROGRAM.md](design/overhaul/24_FINISH_PROGRAM.md):
  - F0 loose ends: reviews of unreviewed landings, an honest green test suite, unintegrated asset packs, duplicate-system sweep, doc hygiene.
  - F1 quality runs: stranger first hour, screen and popup photo sweep, owner-complaint harnesses, tuning audit, later levels, input reach, audio, a long-session soak.
  - F2 improvements with obvious upside:
    - fast restart; loading ≤ 10 s with a live warm view
    - find yourself in 0.5 s; every hit reads in one frame
    - pause/focus safety; never lose progress
    - teach by play; readable rewards
    - composed difficulty with real bosses at 5 and 10
    - respectful settings
    - the unnamed adrenaline slowdown once budgets allow
    - an owner performance overlay
  - F3 content completion. Look-and-feel polish waits for the render world (R17).

# The open chunks

Order matters where it is stated. The current stage is
[`design/overhaul/17_AGENTIC_CAMPAIGN.md`](design/overhaul/17_AGENTIC_CAMPAIGN.md): stage one is
*crafting the game* (chunks A–I); the expansion chunks (L–O) are planned for stage two, after the
core game is confidently built. Performance (chunk A) is excluded from that ordering only because
the frame is the medium everything else plays in.

## Reserved: the wish (one agent, one brief)

[`design/program/WISH-THE-REPLAY.md`](design/program/WISH-THE-REPLAY.md): **the game can show itself.** One
recorder and one playback stage, drawn in the real room's own picture. A death replays behind `Run over`; a win
shows the best moment; the title can play real Foundry fights, the player's own among them (built switched off:
the owner decides whether the title's still gives way). Written 2026-12-02 for a single powerful agent that the
owner dispatches. **Not started. Codex does not build it.** It owns the replay files (`src/sim/killcamTape.js`,
`src/render/killcamStage.js`, `src/render/titleAttractStage.js`, `src/render/uiStage.js`) and step 3 of CX-131.
CX-079, CX-105 and the picture on CX-025's card wait for its recorder.

## Chunk A — The engine holds 60 and nothing pops  *(perf owner's territory)*

The playable-flight spec, current priorities and acceptance live in
[`design/overhaul/10_ENGINE.md`](design/overhaul/10_ENGINE.md); the measurement record in
[`design/overhaul/14_PERF_PLAN.md`](design/overhaul/14_PERF_PLAN.md) and
[`14_PERF_HANDOFF.md`](design/overhaul/14_PERF_HANDOFF.md); the asset-residency architecture in
[`design/overhaul/18_ZERO_POPIN_ASSET_RESIDENCY_PLAN.md`](design/overhaul/18_ZERO_POPIN_ASSET_RESIDENCY_PLAN.md)
(cook off-flight, closed-cast sector banks, canonical shader warmup — implemented 2026-11-26, with
its offline package promotion staged).

Use the [performance execution guide](design/overhaul/19_PERFORMANCE_EXECUTION_GUIDE.md) to choose
and measure changes across the simulation, rendering, assets, UI, startup, and platform paths.

**The chunk:** the frame never lies. Locked 30 minimum in representative fights, 60 as the target,
no frame over 100 ms, no multi-second loading wall, world speed 0.97+ (ticks completed against ticks the
clock asked for, after designed slow motion such as the heavy-fight pace), sim step under 8 ms at the
95th percentile. Fix causes with architecture (data layout, batching, time-slicing, streaming,
prediction), never by thinning the game. One engineer at a time owns a measurement; two builders
may run beside it on disjoint files.

**Chores this chunk spawns:** wording around load stages, stale-gate repairs, budget refreshes —
write them into `INFERENCE_IDEAS.md`; never re-tune a governor to fake smoothness.

## Chunk B — The fight reads and the room is a weapon

**The player gets:** fights that are composed episodes (R19) where mass is the main weapon, every
attack is readable before it lands, hits land on bodies rather than on the screen, and the fight
still holds the frame budget.

Open work, in rough order:

1. **Heat you can read** (was W2-1, 2026-11-23 run) — **LANDED** `142eb8ff4c`: one 0.6 threshold in
   `src/ui/weaponHeat.js` read by `hudAdapter.js`, and `flightCluster.js`'s per-gun strip names the gun
   that is hot or locked; `_lockUntil` is the one clock, and `crucibleCombatReadout.js` records the
   ship-wide vent as retired. One leftover: `src/audio/audioSystem.js:1646` still reads
   `player.data.weaponVentUntil`, a clock only `emergentPrimitives`/`swarmDrops` now stamp. The
   original brief read: one threshold (0.6) everywhere, amber band, per-gun lock with countdown, the
   alert names the gun.
2. **Guns that do what their card says** (W2-2): Bank Stream's "Banks off stone" has no bounce
   (`src/data/weapons.js:131`); railgun pierce decision; `weaponShopFigures` has no caller — put the
   five figures on Swarm draft cards and Adventure outfitting; give the strictly-beaten pairs a
   paid-for strength; the bench still hard-codes the old 1.74 s vent.
3. **A dying ship tells you** (W2-3) — **LANDED** `5ed25532ac`: wounded hulls run `plumeStutter` and
   `lampFlicker` continuously below 50 % hull via `src/render/ships/shipDamage.js` (`isAnimatedDamageState`
   keeps the clock-driven presentation ticking), `packCallUntil` and the target-card condition lines are
   read in `src/ui/targetCondition.js`, the "HEAVY PLATE — SWITCH GUN OR THROW" line is live in the same
   reader, and the Run Over screen has named the killer since `988c5290f7` "Killed by". Not done from
   the brief: lasting scars that persist on an enemy across hits, and hit streaks scaled explicitly by
   screen distance (the pierce streak exists, sized in world units with a pixel minimum). The original
   brief read: wire the built-but-unused `plumeStutter`/`lampFlicker`; lasting scars on enemies; hit
   streaks sized by screen distance; cheap first-hit path; one target-card line for "this gun will not
   get through that armour"; name the killer on the death screen.
4. **Enemies that tell you what they are doing** (W2-4) — **LANDED** `5ed25532ac` and `95b8c96ed6`
   (the cast card is built from `encounter:castAnnounced` in `src/ui/survivalHud.js` and mounted by
   `src/core/registry.js`; the world mark for `pack_call` is the signal flare in
   `src/systems/survivalWave.js`; wounded fallback is `WOUNDED_FALLBACK_HULL_FRAC` in
   `src/ai/pack/packBrain.js`; the two decided jobs are live as `mothlight: deny` and
   `brood_tendril: seize` in `src/data/enemyJobs.js`). The original brief read: the cast card on the
   default worker route; a world mark for `pack_call`; wounded-breakoff on the pack brain; the two
   decided-but-unbuilt enemy jobs (Mothlight *Deny*, brood tendril *Seize*).
5. **Adventure enemies have senses** (W2-5, R15) — **LANDED** `494e4ec338` and `dcf748b4ce`
   (`src/ai/adventureSenses.js` perception radius, alert state, earshot, leash, fed through
   `src/ai/engagementAuthority.js`). The original brief read: perception radius, alert state, allies
   within earshot, leash home. Adventure only; Swarm keeps whole-arena awareness.
6. **The rock is the gun, continued** — the §33 swarm core remainders: impacts as the main kill
   (rows 482, 486–488), the Katamari in-run line rating (483), the flail (484), arenas that scale
   (485), Line heads worth chasing (489). Waves built to be smashed before they are counted.
7. **Fight craft** (§33 rows 490–492, 494–496): silhouettes instead of red rings, intent cycles
   (approach → telegraph → committed attack → exposed recovery), the Line visible at chase distance
   (cable surface and release arc already exist), glass in three tiers, rocks as the hero art.
8. **Adventure gets the same fight more often** (row 497): encounter cooldowns and director quiet
   phases retuned so the player chooses the first fight on a new game and meets another without
   long empty stretches between them.
9. **The superpower remainders** — §23.1 CV-AMMO (lights are ammunition, heavies are terrain),
   CV-THROW's learnability slice, §31 AL-FIGHT-1 crossfire (temperament-gated), AL-FIGHT-2 rare
   authored body-throwers (Mirrorjaw Foreman and Forge Regent only), AL-FIGHT-3 verbs feed verbs.
10. **The rope fights back** second slices — §30.1: RW-01 winch-braced recoil and RW-04 slag quench
    landed first slices; RW-02 pursuers landed; take the remaining depth (arc-wire tuning, quench
    dressing) only with the thermal/attachment owners free.
11. **The combat-convergence package** ([`design/combat-convergence/`](design/combat-convergence/README.md),
    owner-requested planning 2026-10-25, unbuilt) — five ready designs that answer R17's "I can't
    tell what the powers do" at the systemic level and R15's competence law:
    - **Arsenal and input census** (`01`): every power/weapon/verb traced defined → obtainable →
      equipped → reachable by device → witnessed working → accepted; seams `arsenalIdentity.js`,
      `powerRail.js`, `powerVerbs.js`, `input.js`, `gamepad.js`.
    - **Stealth as three honest scalars** (`04`): physical signature, observer awareness, legal
      wanted heat split across `cloak.js`, `PerceptionMemory`, `engagementAuthority.js`,
      `systems/heat.js`; stealth becomes preparing unfair openings and stealing from stronger ships.
    - **Linked shield pylons** (`06`): two deployed endpoints raise a relation-selective wall —
      player/allies cross and fire through; hostiles and shots blocked both ways.
    - **Contact readability** (`02`): decompose the one red outline into class/faction/lifecycle/
      awareness/intent/selection; wreck, disabled and cloaked read differently from alive-hostile.
    - **Concussion and destruction** (`08`): concussed survivors lose control keeping inertia;
      dying ships smoke, fail, veer; `deathSlide.js` stays render-only.
    - Plus `03`'s capture-first flight-AI diagnosis (log perception age, doctrine, maneuver goal,
      rejection reasons before touching coefficients — serves R19 directly).

**Seams:** `src/systems/weapons.js`, `src/data/weapons.js`, `src/render/feel.js`,
`src/render/shakeAdmission.js`, `src/render/vfx/*`, `src/ai/*`, `src/systems/heat.js` (sole heat
writer), `src/systems/tetherGameplay.js`, `src/combat/attachments.js`, `src/core/constraints/masslineController.js`.

**The tuning ledger** (distilled from the old `docs/TUNING_JOBS.md`; house rules: fixed-seed
printed numbers before/after, never captures; tuning only, no content; never drag, never clamp
given momentum; rows 1–2 velocity-vectoring assist and cruise chip-denial already landed):

| # | Job | The spot → the tune | Bar |
|---|---|---|---|
| T3 | Combat juice involvement gate + duty budget | `src/render/feel.js` — hitstop/FOV fire for ANY combatant anywhere, no rate limit; require player involvement or ≤~300 WU, per-second juice budget | Furball probe: juice duty drops; player-own-fight juice unchanged |
| T4 | Slow-time duty cap + input-sampling floor | `flybyFocus.js` (75 % duty, no refusal), `simulationRunner.js` (~2.9× input-sampling stretch at 0.35×); global slow-time duty cap ~40 %/min + refusal option. **Owner feel call on the cap number** | Duty ledger before/after; inputToPhoton at 1× vs 0.35× |
| T5 | AI doctrine target stickiness + signal bands | `combatDoctrine.js`, `aiPorts.js`, `squad.js` — same 0.55 enter/exit resets attack states, 6 WU slack aborts tows, no incumbent margin; add enter/exit bands + short dwell | Dueling-duel probe: doctrine/target/tow churn ~0/min; telegraph-cancels → 0 |
| T6 | Dock/gate prompt hysteresis — **LANDED** `93ebfbcef1` (`src/core/dockRange.js` 1.15× exit bands, wired into `src/core/physics.js`) | `src/core/physics.js` — single thresholds strobe prompts; 1.15× exit bands + stickier identity | Approach probe: prompt toggles during one docking → 0 |
| T7 | Camera speed-opening recalibration | `src/render/camera.js` speed zoom ceiling is 1.55×; B3 wants ≥1.5× depth at 2× cruise, ≥2.5× at 3×; open the curve, monotonic, reduced-motion-aware | `feel.screen_crossing` depth numbers; hull ≥4 % frame width |
| T8 | Hitstun curve unification (B11) | `src/combat/impulseKernel.js` — one T(ΔV/cruise, mass fraction) for guns/throws/flings/collisions; diminishing returns on re-trigger; NPC thruster recovery 1.5–3 s | `feel.hitstun_curve`: same-fraction hits yield same T; retrigger bounded |
| T9 | Shove displacement + Crucible kit balance (B5) — **the displacement clause is verified**: `test/feel-shove-bars.test.mjs` passes all four on the real path (B4 magnitude and B5 "2 s after a shove-weapon hit a light hostile is ≥1 screen depth off its line and has not fired") | The 2 s displacement clause and kit-balance clause remain; displace ≥1 screen depth in 2 s without firing | B5 scenario numbers at the shipping camera |
| T10 | Trauma/shake per-second budget | `camera.js` additive trauma clamps at 1.0; sustained fire reads as continuous max rattle; per-second budget with decay priority | Furball probe: time-above-0.8-trauma bounded; single-hit peaks kept |
| T11 | Progression receipts — **LANDED** `93ebfbcef1` (`src/ui/progressionReceipts.js`, bound from `src/ui/hud.js`) | `ladderShared.js`, `ships.js`, `floatingText.js` — rank-up, module install, faction-tier crossings are silent; listeners-only toast/chime, importance-gated | Each crossing produces ≥1 receipt |
| T12 | FloatingText pool under load — **LANDED** `93ebfbcef1` (`selectFloatingTextSlot` in `src/ui/floatingText.js`) | `src/ui/floatingText.js` — 56-node pool stolen mid-read in furballs; cull offscreen before steal, aggregate per target | Player-relevant numbers' visible lifetime ≥ read time |
| T13 | Impact audio weight + massline snap (B9) | Collision audio is one clamped sample; pitch/weight by exchanged momentum; massline release snap | ≥1 octave and ≥12 dB spread scout-kiss vs freighter-broadside; snap visible in waveform probe |
| T14 | World-reaction timing polish (B10) | PQ-138 listeners exist; tune reaction clocks to bar (10 s wreck choice, 30 s cargo attraction, 3 s civilian avoidance) | `world.reaction_trio` scenario numbers |
| T15 | Input edge-verb buffering — **LANDED** `93ebfbcef1` (`src/systems/inputEdgeBuffer.js`, consumed from `src/systems/input.js`) | `src/systems/input.js` — verb presses landing on a tick where a screen just opened are dropped; ~150 ms edge buffer across modal transitions | Press-during-open lost-input count → 0; no double-fires |

**Chore spawns:** per-gun heat wording, tell-chip coverage sweeps, silhouette stills to judge, a
"death screen names the killer" wording pass, pack-brain fixture additions.

## Chunk C — Swarm: the run loop at craft

**The player gets:** the addictive slam-bang — one press to round 1, rounds built from composed
waves, one Scrap economy earned on the floor, a Bench every tenth round, a lit arena with a floor
in round 1 on every route, and bosses with tricks.

Open work:

1. **A run with something worth buying** (W4-1): floor shops exist only in the Foundry — bring the
   other arenas up; the purse/shelf balance so a ten-round run faces ≥3 real choices and reaches
   ~level 14 by round 10; delete the dead `RUN_XP_SOURCES` table; verify whether a boss pays its
   100 XP and pay it.
2. **The Foundry floor is there in round 1, every route** (W1-1): the deck builds only when
   `swarm:arenaEntered` reaches the renderer with the Foundry id (`src/render/renderer.js`,
   emit at `src/systems/world.js`); instrument the path, fix the missing route, verify one-press,
   Customize, Again-after-death and resumed runs.
3. **The Foundry looks lit** (W1-2, after W1-1): shadows on at every tier paid for by architecture;
   explosion sized to its cause; rocks in stone/iron/ice/crystal; hulls told apart at fight distance;
   the player's ship found in under a second.
4. **Into a fight in ten seconds** (W1-4): split door→flight by boot-timeline owner; derive once,
   key by content hash, persist (14_PERF_PLAN campaign B).
5. **The other eight arenas get sets and shops** (doc 12 "Not yet started", retired CLEANUP-1 I1) — **LANDED**
   `80d0e292b1` (`src/render/arenaSets/arenaStageSet.js` builds a lit deck for all eight non-Foundry
   arenas: Ceres Belt, Tethys Hub, Lagrange Crucible, Cinder Sluice, Cryo Drift, Storm Lattice,
   Asteroid Mill, The Hive) and `d07c7150b2` (`SWARM_FLOOR_PLANS` in `src/data/swarmFloor.js` carries a
   floor spend for all nine arenas). The original brief read: `src/render/arenaSets/` holds only the
   Foundry; give each arena its lit set (OVH-03 pattern) and its floor spend, inside the frame budget.
6. **Rounds 11–30 composed** (retired doc 15 queue; now [plan 25](design/overhaul/25_FIRST_HOUR_PLAN.md)): compose from the old cast rows, retire the kinds
   ruled out of the Swarm core, make rounds 10 and 25 real bosses (today: five ordinary elites with
   a missile-only trick, plus escorts).
7. **The journey phase C** (row 270 / SWARM-08): the win continues past 30 with late bosses, broods
   and strains; records keep wins, best time, deepest round. Phases D–F (pilot roster, online
   boards) keep the owner's order.
8. **PRI-11b–f** (#942 remainder): each Brood family met alone; what the Maw leaves behind; Fortify
   you can read; beams stop at cover with named recoveries and Cryo weather; verify the rest.
9. **#990 The Pack round questions** — landed for rounds 2–10; verify the opener line and the
   `inbound:` Armory forecast on the ordinary route.
10. **The Swarm meta-game** ([`design/swarm/SWARM_ARCADE.md`](design/swarm/SWARM_ARCADE.md), owner
    direction 2026-10-02, unbuilt): the persistent Bounty banked per run (death keeps 50 %, boss
    cash-out 100 %), the Hangar replacing the settings-form door (Workshop upgrade tracks with
    5–10 ranks, owned hulls, 2–4 perk slots, a collection page), the Swarm-only juice layer
    (named chain tiers, cause-tagged kill popups, multi-kill announcer, boss intro cards, adaptive
    music), a curated fixed-seed ladder of Zones with stars/checkpoints/Threat cards/elite affixes,
    and the Adventure crossover ledger. **Scope note:** R3 retires the between-round armory — the
    in-run shop is the Bench every tenth round plus floor purchases; the Hangar/Workshop outside
    the run is where its progression lives. Done-when: a run is additive and the door says "your
    best" instead of asking for configuration.
11. **Swarm content bank** ([`design/swarm/SWARM_EXPANSION.md`](design/swarm/SWARM_EXPANSION.md)):
    the Brood tier, two new enemy families, handcrafted multi-phase bosses, biomes, the route-map
    run shape, round objectives beyond "kill everything", weapon evolutions, mystery box and perk
    stations, easter-egg bosses, the arena editor from share codes. **Capped by R19**: scale is a
    wave of dozens in composed groups, measured against the frame budget — not hundreds; fodder
    crowds stay legal as one ingredient. Filter for the bank: every addition gives more things to
    throw, more things to throw into, or more reasons to.

**Seams:** `src/data/swarmMode.js`, `swarmStakes.js`, `survivalDraft.js`, `swarmCourse.js`,
`src/systems/survival*.js`, `src/systems/swarmFloor.js`, `src/render/arenaSets/`,
`src/ui/screens/crucible*.js`.

**Chore spawns:** named-round twist lines, arena-floor label copy, drop-table sanity lines,
between-round crowd lines, one glass fix per arena bench shot.

## Chunk D — Adventure's first hour

**The player gets:** the taught route works every time — fly to the berth, dock, land in the
station, take the obvious first job, undock — and the opening teaches by doing.

Open work:

1. **The dock** (W1-3): three captures running pass dock, station and undock; the objective card,
   minimap and approach log agree to the last digit; the berth autopilot closes (it currently
   approaches and never arrives; look at `nav.autoTravel`, `routeFollower`, `src/ui/berthOffer.js`,
   dock readiness in `src/systems/world.js`).
2. **The first job and the retired currency** (W5-1) — **LANDED** `dcf748b4ce` and `2c2c85491b`
   (the first mission's reward no longer carries `rp` in `src/data/missionsData.js`; the first-dock
   handoff's Jobs step is in `src/ui/station/stationDepartureModel.js`; the scan payout is capped at
   60 XP a sector in `src/world/adventureXp.js`). The original brief read: the arrival page marks the
   Jobs door as the obvious next action on the first dock; the first mission stops paying research
   points; decide what the old radial research tree becomes now that the Pilot Tree exists; retune the
   scan payout so one scan pays at most what one small job pays (W4-5).
3. **The five expeditions, spread and signposted** (W5-2) — **LANDED** `cf2275e72e` and
   `2c2c85491b` (`src/data/expeditionSignposts.js` signposts the five across Vesta Forge, Io Reach,
   Ceres Belt and Pallas Drift instead of all competing for one slot in Vesta, with a bar rumor and a
   chart line each, read by the bar and `src/ui/galaxyMap.js`). The original brief read: TOWJAW,
   BLACKBOX RUNS, GLASSWAKE, SWITCHBACK, Kinetic Catalysts currently compete for one ambient slot in
   `sector_vesta_forge`; one per sector on the flown route, each advertised by a bar line, board entry
   or chart marker the pilot hears as soon as they arrive.
4. **Starter-region remainders** (§29 SR rows): SR-01's earn→buy→fit leg and SR-02's first-dock
   yield-to-plan were the open legs; check them against the current build before re-deriving —
   another session worked this ground on 11-21/22. SR-05's returnable aftermath and SR-07's
   interruption boundaries are the standing bars.
5. **The station as a hangar** (OVH-13, `08_INTERFACE.md` §7): the docked frame shows your fitted
   ship as its hero; four places + Undock; three Chart tabs in plain words. MAPS-1/MAPS-2
   (minimap as hero instrument, big-chart survey) continue per [plan 25](design/overhaul/25_FIRST_HOUR_PLAN.md) (doc 12 retired, CLEANUP-1 I1).
6. **Boot to title** (OVH-18, `08_INTERFACE.md` §2): first frame bright and specific; ≤10 s to the
   title; the loading movie plays only from memory (R25, pinned by `test/boot-media-playback.test.mjs`).

**Seams:** `src/systems/onboarding.js`, `missions.js`, `src/ui/station/`, `src/ui/berthOffer.js`,
`src/systems/world.js` (dock readiness), `src/ui/bootEntry.js`.

**Chore spawns:** first-hour wording sweeps, tutorial-card one-line fixes, dock-prompt label fixes,
"no dead button" sweeps of station tabs.

## Chunk E — The world is a place that remembers

**The player gets:** a calm harbour opening (R16), sectors with identity, and consequences that
stay where you can fly back to them.

Open work:

1. **A calm harbour opening; no silent respawn** (WORLD-1, R16): one owner decides who is in a
   sector from a cast sheet with roles and doors; the opening is a working harbour seen at a
   distance; killed ships stay dead until a replacement arrives through a gate; worked rocks look
   worked and recover over hours; a belt never falls under ~40 % stock; rocks the player built in
   never change.
2. **Sector identity** (PLACES-1 follow-on, row 464): every sector gets a physical law a stranger
   can name on arrival without being told; skies per region (17 of 25 sectors still share four
   family skies; Ashfall wears the Veil's); `src/data/sectorVisualProfiles.js` and the frontier
   regions.
3. **Endings rewrite the map** (AL-WORLD-1): each ending sets three flyable facts (traffic presence,
   law or price change, who stands where) that survive reload.
4. **The front line you can see** (AL-WORLD-2): a territory flip produces, within one sector visit,
   a changed picket, a wreck field from the fight that caused it, and a changed customs verdict.
5. **Civilians with names** (AL-WORLD-3): rescuing, robbing or killing a hauler captain writes a
   persistent record; a rescued captain returns as a standing-order client; robbed captains change
   routes; roster bounded at 24 remembered captains.
6. **Second slices of the world answers** (§30): AIR-01's black-box replay landed; the remaining
   second slices are BORE rows' tuning, VIG-02's bleed readability, CRT-01 staging depth, FLT-02
   brace morale reads. §30.7's taste order holds: RW-01/RW-04 cheapest, CRT-03/AIR-01 cheapest
   persistence rows.
7. **The living-world pack** (§35 THE OPEN REACH): eight district designs over existing sector IDs,
   24 routine specs, model commissions, campaign/ending treatment — `node scripts/living-world.mjs
   --task=LW-01` prints the first neighborhood commission. Begin with Lantern Ward and the four art
   families; the story amendment (§35) permits lasting rescue/repair aftermath.
8. **The pulse** (§31.6, rows 432–443): radio about this galaxy, screens that talk back, every ship
   is somebody, mail, stations breathe, codex pages, the busy horizon (zero collision), the world
   keeps time, your hull wears your history, ≥30 roaming moving stories. Each row makes its stream
   a lasting factory and leaves FILL lines in `INFERENCE_IDEAS.md` § PULSE. The clean-flight-plane
   guard (row 443) measures unwanted bumps before and after every pulse row.
9. **The thin sectors** (row 540, stage two): Hyperion, Rhea, Nereid, Kepler, Orcus, Phoebe, Triton,
   Eunomia, Sedna, Eris, Nyx, Proteus each get their throwable, hazard, resident, wonder and set
   piece on the default route.
10. **Signature landmarks** ([`design/depth-program/BUILD_PLAN.md`](design/depth-program/BUILD_PLAN.md)
    §3-C, fully specified with tri budgets, materials and mechanics): the Wreck Cathedral fly-through,
    the Resonance Obelisk, the Candle Fleet memorial, the Vault Maw, the Iron Maw toll lane, the
    Lung-of-Charon hab-city, the Flight Deck market, the Shard Sphere, the Funnel smuggler throat,
    the Ringworld Arc, the Metronome timing skill, the Five Capitals, the Quiescence, the
    Tide-Locked Watcher. One bespoke hero landmark per signature zone (P1 pipeline contract; mind
    the "broken GLB silently falls back to procedural" trap and its check).
11. **Unique-loot wrecks and planet states** (BUILD_PLAN §3-D/§3-E): 12 unique-loot wrecks (the
    Freelancer loop finished), 8 planet states with a verdict, plus the three world instruments —
    **The Band** (diegetic radio), **The Ship's Ledger** (the game writes your story back),
    **The Living Hull** (your ship is your record; scars/deeds already exist in `livingHull.js`).
12. **New mission shapes** (BUILD_PLAN P4): boarding, blockade run, station defense, investigation,
    escort-with-twist — each new shape becomes a class the mission engine fills forever.

**Seams:** `src/systems/world.js`, `traffic.js`, `sectorSim.js`, `npcJobsRuntime.js`,
`stationContacts.js`, `aftermathWrecks.js`, `src/data/sectorVisualProfiles.js`,
`src/data/frontierRegions/`, `src/data/flavor/*`, `bandRadio.js`.

**Chore spawns:** PULSE fill lines (radio segments, ad-board notices, graffiti, wreck rumors,
mail), sector-law copy lines, postcard-pass misses per sector.

## Chunk F — Economy and progression that add up

**The player gets:** prices that match what an hour of work earns, trading as its own readable
game (R20/R21), and one Pilot Tree whose work branches matter as much as its gun branches.

Open work:

1. **Money that adds up** (W4-4): no income-per-hour number exists on the current build. Run
   `src/balance/courierPublicRoute.js`, `hunterPublicRoute.js`, `prospectorPublicRoute.js` for one
   simulated hour at each ladder phase, write the table into `06_PROGRESSION_AND_ECONOMY.md` §5,
   and set hull and gear prices against it.
2. **Trading as its own game** (W4-3): the price model landed (closed form, six regimes, nine event
   types, ≤15 % player impact); show it — point the map's Trade lens at the landed model, show each
   good's regime and direction to everyone, make the news tape about actionable routes, teach the
   game in three sentences on the market screen.
3. **The Pilot Tree's work branches** (W4-2) — **LANDED** `cf2275e72e` and `86e63654c8`: the Trading,
   Prospecting and Building branches each now carry eight nodes (three rung-1, two rung-2, two rung-3
   and a capstone) in `src/data/pilotTree.js`, their effects live in `src/data/pilotWork.js`, and both
   readers wired to dead nodes are gone (no `Second Line` or `Deep Cast` reader remains in
   `src/systems/tetherGameplay.js` or `src/systems/powerVerbs.js`). The design of ten per branch is
   still two short. The original brief read: Trading/Mining/Building have 3 nodes each against a
   design of ten; two readers still wired to dead nodes — delete them.
4. **The economy bench and re-pricing** (OVH-17): every activity at a stage pays within a third of
   every other; the purchase table holds; the player sees six ledgers; research points and the
   second Ledger go.
5. **Cargo is a bag you can see** (R22, CARGO-BUILD): the hold as a grid of stacking slots, drag out
   to jettison as a real crate, reachable by controller and touch, migration for older saves.
6. **Markets you can play** (row 480, stage two): convoy shares, forward slips, the dump chute,
   spoilage, a visible labor stoppage — each pays only on a real simulation fact.

**Seams:** `src/economy/marketModel.js`, `src/systems/economy.js`, `src/data/economyDerived.js`,
`src/data/pilotTree.js`, `src/ui/market/`, `src/ui/cargoBag.js`, `src/systems/cargo.js`.

**Chore spawns:** price-chart wording, market empty-state copy, "name the mover" lines per
commodity family, ledger label sweeps.

## Chunk G — The long game: hours 10–25

**The player gets:** reasons to keep playing after the first evening — commitments, revisits,
and a reckoning built from the run.

Open work (§31 THE LONG GAME):

1. **Seen at minute one, moved at hour fifteen** (AL-LONG-1): ≥8 one-offs set `revisitNeed`; ≥3 of
   them open in hours 10–25, including the Great Tanker as a capital-tow target.
2. **The reckoning is built from your run** (AL-LONG-2): four saves differing in one earlier fact
   produce four different B7 climax boards.
3. **Hulls you commit to** (AL-LONG-3): two irreversible refits per hull (director's call 1), the
   verb ladder extended past hour 10, resale names the hull's deeds, a scarred history-gated module.
4. **One works** (AL-LONG-4): one recipe per product, industry unified before anything new, the
   outpost refinery retired with a save migration.
5. **Write the drone** (AL-LONG-5, after 4): ≥3 composed non-template loops, bad steps refused with
   a reason, identical replay after reload.
6. **The Ledger** (row 444, stage two): the case board of physical evidence; linking a valid chain
   unlocks an accusation.
7. **The Long Berth, crew, Manifest, Colossi, weather, wonders, logbook, inspector's shift, the
   cabinet** (rows 445–453): the §32.4 stage-two pieces — each is its own chunk-sized slice, and
   each is stage-two work, sized to be taken on its own terms.

**Seams:** `src/data/worldOneOffs.js`, `scanReveal.js`, `shipCapabilities.js`,
`src/story/campaign47a/embodiedMissions.js`, `story/endings/lifeLedger.js`, `src/data/ships.js`,
`systems/ships.js`, `src/data/automation.js`, `claims.js`, `src/data/sites.js`, `alphabet.js`.

**Chore spawns:** LOG feed copy lines (row 502), codex entries per commodity/hull/faction, mail
trigger lines, logbook register copy.

## Chunk H — Look and light

**The player gets:** industrial machinery pushed to arcade energy, lit like a real place — every
glow has a source and lands, surfaces sit under every fight, effects are force + light + matter
(`07_LOOK_AND_LIGHT.md`).

Open work:

1. **The light recipe** (OVH-10): fitted sun shadow, light that lands from every hot source, media
   only in matter, skies per region, surfaces under every fight; ≤4 ms total look cost at preset low.
2. **The five powers rebuilt as force + light + matter** (OVH-05): a stranger names each power from
   a muted 5 s clip; effects-off paths identical; the plough captures ≥20 of 40 rocks, holds them
   through a 90° turn, launches ≥15 three screens.
3. **Hit feel on the body** (OVH-06 remainder): damage states, breakable hulls, the 3D tumble; a
   round-10 recording moves the camera only on player hits and hero beats.
4. **Rocks are the hero art** (row 495): the most detailed bodies on screen, no faceted grey
   placeholders, one frame never mixes four styles.
5. **CV-PAINT remainders**: NPC plumes, the mining beam, wreck fallbacks, common rocks, several
   hulls still read as a different product; one art direction joins them (illustrated direction
   assumed; §31.5's owner question stands).
6. **Look:** per-sector grade rows (LOOK-02) ride the LOOK-04 grade already landed.

**Seams:** `src/render/nocturne/`, `src/render/bloom.js`, `src/data/lookMoods.js`,
`src/render/forceLanguage/`, `src/render/vfx/`, `src/data/sectorVisualProfiles.js`.

**Chore spawns:** effect A/B stills to judge, material-family roughness moves (TOOL-05/06 pattern),
sky-profile gaps per sector.

## Chunk I — Interface, words, and the one voice

**The player gets:** every screen readable and truthful at 1280×720 and on a phone; the game has
one voice; nothing a player can reach is a stub.

Open work:

1. **Plain words with a check that fails the build** (W1-5, R18) — **PARTLY LANDED** `ce391a0f7a`:
   `scripts/check-plain-words.mjs` exists, is wired as `npm run check:plain-words`, reads 18,404
   player-facing strings and passes clean today; the banned codenames it hunts are listed in its own
   header. Two legs of the brief are still open: the script is not a member of the `check` chain that
   `check:ci` expands (it runs only when called by name), and the tenfold distance mismatch is still
   unfixed. The original brief read: write the check over the catalogue and captured DOM text, clear
   the remaining banned words ("Crucible", "Repulsor", "Mass Seed", "STALE", "Bay screen", "Station
   wire", "Universe seed", "unbound"), wire it into `check:all`, then fix the units (the tenfold
   distance mismatch).
2. **Heat, gun cards, and instruments agree** (chunk B items 1–2 own the wiring; this chunk owns
   the words).
3. **No screen admits it is unfinished** (row 479): bench-shot sweep of mission log, market, bar,
   industry, game over, chart-local — no fallback text, clipping or placeholder lines.
4. **A HUD a stranger can read** (row 429): no internal id reaches the screen; no overlapping
   elements on flight, target or shipworks; one news line during the tutorial.
5. **Glass that breathes** (row 474): danger-quiet instruments, glass presets, tether load and
   strain on the hull ring.
6. **Accessibility parity** (INFERENCE_LANES §14.3): one coherent repair per unit — a strobing
   vignette, an uncaptioned danger cue, a color-only signal — following the house pattern: stretch,
   never silence.
7. **The stage-one interface lanes** (MAPS, SCREENS, HUD-2, COPY-SWEEP-2; doc 12 retired, CLEANUP-1 I1) keep
   their boards; this chunk is the umbrella.

**Seams:** `src/ui/**` (ORRERY-consistent edits; shoot the real screen with
`node scripts/ui-bench.mjs --shot=<id>`, open the PNG, `--walk` every control changed —
[`docs/UI_VISUAL_ITERATION.md`](docs/UI_VISUAL_ITERATION.md)), `scripts/lib/report/plainWords.mjs`.

**Chore spawns:** banned-word sweeps per surface family, plural/zero-delta fixes, prompt-label
truth checks, phone-layout fixes the bench flags.

## Chunk J — Story, cast, and campaign

**The player gets:** the story staged in front of the ship (doc 16), a cast met in flight, and the
ending that follows from what you did.

Open work:

1. **Books play** (§34.7 rows 533–536, stage two order): B0–B2 mission lists wired on the default
   route; Books 3–4 with VARIANCE ADJUSTMENT and the three doors; Books 5–7 with the Iron Maw
   dismantled; the Five Doors each with one playable act.
2. **The cast gets hands** (row 542): each canon character's physical hook wired (Kessler's scale,
   Slate's fourth spike, Rook's tow-to-booth bounties…).
3. **The hull ghost** (row 424): Maera Vols speaks ≥8 lines tied to real events over the first
   30-minute route.
4. **Faces on the radio** (row 425): portraits on station comms; the flight-HUD portrait ban stays
   until the owner rules.
5. **Coldburn Rey, a rival with a face** (row 426): bids on your contracts, remembers outcomes.
6. **Faction arcs** (row 538, stage two): three missions per faction, each ending in its signature
   toy.
7. **The one-offs find a home** (row 505, stage two): every authored one-off mapped to a sector,
   a Book window and a chart entry; the census test fails on any one-off with no sector.
8. **Interludes and canon adoption** (row 537, stage two): fold every PROPOSED CANON item from
   `design/expansion/` into `docs/worldbuilding/` or reject it in one sentence.

**Seams:** `src/systems/story.js`, `src/story/campaign47a/`, `src/data/missionsData.js`,
`src/data/barks.js`, `src/data/stationContacts.js`, `docs/worldbuilding/`.

**Chore spawns:** bark lines per faction/situation, contact-counter wiring checks, epilogue
wording, PROPOSED-CANON adoption passes.

## Chunk K — Sound, last (R8)

**The player gets:** thirty hero sounds, one voice per gun family, a score, every sound with a
visual twin — the game reads completely muted and still gets an A-list ear.

Open work: OVH-19 (`09_SOUND.md`): encode the 134 MB bake to ≤20 MB; thirty hero sounds; the
 assault/hitch-lane `check:audio-budget` contract; captions in the inventory (AL-SHOW-4);
twenty-five sector beds composed from their identities (AL-EAR-2); stunt chains sing in key
(AL-EAR-1). Never displaces picture or feel work.

**Chore spawns:** per-verb cue tables, caption sweeps, bed-identity listening notes.

## Chunk L — The signature minute (§22 Wave F, unbuilt)

Seventeen specified toys that make the game's verbs easier to aim or give them another body —
each with a fixture, a refusal list and a file list in the archived wording. The strongest five,
restorable verbatim from git history (`build_map.md` §22.8, pre-consolidation):

| ID | The toy | The one-line done-when |
|---|---|---|
| F1 | The release ghost — the path a released body will take | fixture: first ghost segment matches post-release velocity; releasing clears it |
| F2 | The rope sings — load-following tone | pitch strictly increasing across three loads; silence within a tick of release |
| F4 | The pod is the color of what is inside it | spilled pods match the commodity color table, stable per pod |
| F6 | Credit chips can be thrown | latch, swing, release changes chip speed; payout unchanged until collection |
| F7 | A hot arrival spills the bay | dock above the threshold spills 1–2 pods; below it, none |
| F8 | The search is a volume | the wanted search radius drawn as patrol lights; escaping it drops the tier |
| F9 | A chain holds a beat | one extra-strength impact punch (a brighter flash and a deeper thud, never a freeze) for a third body hit within the window, once per chain |
| F10 | The three starters are jobs | three starter cards name their verb in words that match derived stats |
| F11 | The winner flies off with the pod | an ignored raid's pod rides a real flee route; catching spills it |
| F12 | The mining beam opens a pod | beam on a pod splits it into its commodity; beam on a rock still mines |
| F15 | A few wrecks are still there tomorrow | two kills, save, load: both wrecks persist under a fixed cap |
| F17 | Repair is staying attached | hull ticks up only while the latch holds; break stops progress |

(F1/F2/F7/F8 land as designed; F3/F5/F6/F9–F14/F16 remain as written in git history. Take any of
them whose files are free; several are also strong INFERENCE-chore material once a parent lands.)

## Chunk M — The machinery

Agent-facing, player-invisible, but load-bearing for every other chunk:

1. **Harvest the red tests** (W3): `design/overhaul/15_RED_TESTS.txt` names the red files and their
   causes. Rewrite tests that pin rules a ruling withdrew (with the new rule in the message), fix
   harness crashes, fix real bugs the tests catch, split too-slow tests. Never loosen an assertion
   to pass.
2. **Split the monoliths** (AL-MACH-1/2): `src/render/renderer.js`, `src/systems/missions.js`,
   `src/systems/traffic.js` — behaviour-preserving extraction, one file at a time, only while no
   other lane holds the file; simulation digests byte-identical.
3. **Newest versions** (AL-MACH-3): three, Electron, Rapier, electron-builder on releases ≥7 days
   old; simulation digests identical.
4. **A toolchain a newcomer can read** (AL-MACH-4): inventory the npm scripts into public / check /
   probe / retired tiers; remove retired aliases with zero references.
5. **Doc truth** (this consolidation's standing rule): when a document disagrees with the build,
   fix the document in the same pass as the code; never add a second queue, board or ledger.
6. **The optic-asteroid follow-ons** (§24): more stamps by recipe (not coordinates), seeded scatter
   after measuring the 42-body Ceres cost, beams and missiles joining the three responses, spent
   crystals recharging on sim time, enemies treating the lattice as terrain, the five arena stamps,
   friendly-fire rule for splinters, focus-and-shelter recipes.
7. **The travel wedge** (from `design/graphics-sprints/MODERN_PARITY_LOOP.md`): a hard-edged dark
   wedge occludes stars at cruise-boost ~2.4k WU — the L0–L2 deep-field composite quad's edge stops
   covering the view at travel speed. Pre-existing, reproducible
   (`node scripts/capture-gameplay.mjs 8123 --scenario cruise-boost`), player-visible. Also open
   from the same file: the black-floor toe decision (an owner call — it would reverse the
   documented "true black stays black" rule in `bloom.js`), the missing deep-flight scenario in
   `gfx-parity-loop.mjs`, and the camera-distance/celestial-scale composition gap.
8. **The vm-drop inbox is retired** (2026-11-27): the remote-VM perf fleet is not running; the
   repo's own audits recorded the patch stack as imported (`build_map_done.md` era) and the later
   quiet-latch wave landed as PERF-01…09. Only two categories were left pending, both tied to the remote machine that no longer runs:
   the nine `*-chase` per-hull chase-pass REVISEs (fresh remote candidates, judged against the live
   chase camera) and the digest entries marked do-not-take. If remote VM work resumes, revive the
   inbox from git history rather than the working tree.

---

# Program banks and ticket ledgers (open work with a home)

These are live, source-grounded work banks that outlived their old boards. Each is a standing
assignment surface — take items from them like reservoir items, but leave the ledger rows in place
and update them where they live.

| Bank | Where | What is open |
|---|---|---|
| **special-500** | [`design/program/special-500/`](design/program/special-500/) | 501 ratified "special things" with a live runtime spine (`src/data/special500/`, `special500Director.js`). Ledger: 175 approved / 284 pending / 42 assigned; **335 entries carry `followup` legs naming a bespoke mechanic** (a numbered encounter file, a mail row, or a codex page). Done-when per entry: its bespoke leg reachable on the ordinary route, catalog test + player-truth gate green. |
| **Strategic Chaos** | [`design/program/strategic-chaos/PROGRAM.md`](design/program/strategic-chaos/PROGRAM.md) | Thirteen owner-requested commissions (SC-01…SC-13): causal playground, battlefield intelligence, tactical command, adversarial tactics, signal warfare, physical infrastructure, combinatorial combat, pursuit and escape, supply-line warfare, personal consequences, and more. `node scripts/strategic-chaos.mjs brief SC-01` prints a complete assignment. First milestone per commission: "one reliably interesting encounter". |
| **CHAOS** | [`design/program/finish/chaos/`](design/program/finish/chaos/README.md) | The GTA-physics reaction program (~45 units in `IDEAS.md` + three lanes in `LANES.md`): reinforced-prow Juggernaut handling, traffic personalities and panic, law escalation as a fight, wrecks and volatile chains, the chaos director and notoriety. Units carry no status markers — verify each against HEAD before building; none is named in the chunks above. |
| **Living Warfare** | [`design/program/lw/LEDGER.md`](design/program/lw/LEDGER.md) | LW-02 Cargo Weir Ambush · LW-03 committed fire for two doctrine roles · LW-04 the `breaker_yard` Swarm act (waves 32–34) · LW-05 Iron Kraken maturity · LW-06 role-distinct silhouettes · LW-07 evidence + performance. All `designed`, none built; red teams pending slice completion. |
| **Velocity** | [`design/program/velocity/TICKETS.md`](design/program/velocity/TICKETS.md) | VX-01 stern view forward sight at speed · VX-03 Blackout Courier pursuit stage 2 (spec drafted in-ledger) · VX-04 rival legibility · VX-05 speed/course/turn cues · VX-06 QA/perf harness. |
| **Dominion** | [`design/program/dominion/TICKETS.md`](design/program/dominion/TICKETS.md) | DM-01/DM-02 site UX + forensic repair (the read-model extraction they need is the first slice of either) · DM-B seeded two-layout A/B fixture. |
| **Dust (tone + sky)** | [`design/program/dust/README.md`](design/program/dust/README.md) | P1–P7 done; **P3 "broody frame" punch list is six items open**: star-floor banded coverage, the Ceres
nebula-to-void seam, the planet terminator's second paint path, the hero rig absent in some
sectors, idle-thruster glow verification, and the real-frame re-capture. `TONE_BIBLE.md` is the binding dark-comedy register. |
| **Experience commissions** | [`design/program/experience-commissions/commissions/`](design/program/experience-commissions/commissions/) | 52 briefs landed 2026-11-14; **no code yet for S01, S03, S05–S12, S16–S25, G02–G04, G06–G11, G16–G21, A01–A05, A07, Z02–Z04** — each brief is the plan; the order is [`design/game/10_THE_GAME.md`](design/game/10_THE_GAME.md) §6. Includes EC-G14 (race from the Tethys bypass, practice at the Dione range), EC-C01 (the last five minutes), EC-G12 (your wreck stays where you died, a rival already heading there). |
| **Fleet quality routes** | [`design/program/fleet/QUALITY.md`](design/program/fleet/QUALITY.md) + [`FINISH-LINE.md`](design/program/fleet/FINISH-LINE.md) | QUAL-01…09 acceptance ends (packaged updater, active-step/save stalls, sustained-cadence freezes, physical-device touch) and the first-hour bar (boot→title ≤10 s, PLAY→first hostile ≤5 s warm, Adventure→flying ≤10–15 s, zero clipped strings, one clear what-next on every frame). |
| **Graphics asset review** | [`design/program/fleet/graphics-asset-review/`](design/program/fleet/graphics-asset-review/) *(the asset agent's live workspace — coordinate, do not reorganize)* | 123 models diagnosed `needs follow-up` (precise defects named); ~1,784 identity groups still ambiguous; ordinary-play verification over the ~485 passed models; motion-state captures. Authority: `node scripts/fleet/asset-review.mjs summary`. |
| **Retained future backlog + admitted packets** | [`design/program/06_RETAINED_FUTURE_BACKLOG.md`](design/program/06_RETAINED_FUTURE_BACKLOG.md) + [`design/program/roadmap/active/`](design/program/roadmap/active/) | The retention index with stable IDs (PERF-SYSTEM-ORDER-CONSTRAINTS declarative boot-time order table; the retained unwired render modules as an idea quarry; the S2/S3/RV/WI/WB family rows). The admitted packets beside it: **PQ-050 fleet remaster — all 22 one-ship units implemented; what remains is acceptance flips (PQ-050.01–.22), GFX-1 Forge trade hub, and merge-red adjudication**; **PQ-049 express liner** (5 leaves, ready/unproven); **PHYSICS_AS_SPECTACLE_PROGRAM** (claimed; the R5 Ceres five-minute gate is open — the same gate KNOWN-REDS lists red); **ASTEROID_INDUSTRY_EXPANSION** (stages 1–2 next, 3–7 open). Admit items onto this map before building. |
| **Engine campaign tails** | [`design/program/finish/campaigns/*/STATUS.md`](design/program/finish/campaigns/) | X1 is the owner's art-approval checkpoint on the X2 asset mass-production set (Swarm silhouettes, boss chunks, arena kits, planets, prop replacements); per the 2026-11-27 standing ruling, agents settle style calls by judgment at the A-list bar and the owner's feedback overrules after the fact, so nothing waits on that approval; E4 SoA/data-oriented sim core diagnosed (2.05 ms/tick @211 bodies, first migration target); E7 frame-solid V8 profile (no code yet); E9 load-in-seconds (31.6 MB eager closure, road = mode-scoped module graphs); P2 preview clips + duplicate merging for the top ~20 parts. |
| **SFQ-M mission residuals** | [`design/program/admit-sfq-m/DISPOSITIONS.md`](design/program/admit-sfq-m/DISPOSITIONS.md) | 9 of 36 mission briefs resolved to residuals and 5 parked (the table in the file is the truth), each with named owners: a wreck that is a ship the player actually lost (needs persistent per-hull history from worldRecords/save); a restitution offer from `custodyConsequences.js`; a shortage→delivery+repair offer via economyContracts; a room with a different law (Crucible ruleset variation); move-the-nursery ecology state; a fossil/evidence site-runtime ops; persistent machine protocol state; plus two parked with reasons (M18/M23). |
| **Asset-experience player moments** | [`design/program/asset-experience/EXPERIENCE_OPPORTUNITIES.md`](design/program/asset-experience/EXPERIENCE_OPPORTUNITIES.md) | Seven legibility-wiring jobs using existing stock only — e.g. the distress capsule through the Wasp screen (route B2 `elroy`, a real tethered capsule body, no survivorPod rig misuse) — each naming exact owners (`embodiedMissions.js`, `set-piece-authored.js`, `visualOverrides.js`, `partsLibrary.js`). |
| **Universe Atlas & Physical Travel** | [`design/program/atlas/`](design/program/atlas/00_COMMON_CONTEXT.md) | A live open program the map had not surfaced: Phase 1 is the only gate met; the Atlas, Continuous Map, Route Execution, Travel Burn and Physical Lanes gates are unmet (three never exercised against a live route); ledger rulings R-1/R-2/R-3/R-4/R-6/R-7 still required. Checks live: `check:atlas`, `check:journey:textile`. Nearest neighbours: chunk D's berth autopilot and MAPS-1/2 — reconcile before building here. |
| **Review WIP patch packets** | [`review/`](review/README.md) | Six unlanded patch sets preserved for handoff: `brood-feature-wip` (19 ordered patches; promotion gated on the owner's Brood-art redesign), `brood-resident-handoff-wip`, `brood-splitter-followon`, `ceres-disturbance-wip`, `latch-nine-wip` (`LATCH_NINE_RELEASE_PROMOTED` false), `native-save-ghost-compat-v1`. Each is decision-gated: the decision is a director call recorded in its own README, not a wait on another agent. |
| **Asset-bank open goals** | [`design/asset-bank/OPEN_GOALS.md`](design/asset-bank/OPEN_GOALS.md) | **SF-ORCHARD** — reconcile the preserved unlanded Orchard work (`src/core/anvilOrchardNative.js` exists) with current upstream and complete ordinary-route/render acceptance; **SF-ASSETBANK** — 156 models / 12 recipes with consumer acceptance open; **SF-ASSET-QUALITY** — weak-silhouette repairs. Plus `BP-08` §P6: five engines and six weapons are authored but unregistered in `parts_manifest.json`. |
| **Assets open work** (2026-11-27 assets sweep) | the files named | Per-asset whole-asset G1/G2/G4 debts belong to the graphics-asset-review campaign. **New, unrepresented:** unbuilt packs — `assets/incubator/wreck_aftermath_pack` (2 hulls, LODs, 1,891 unmerged primitives, zero textures), `assets/ships/foundry/spacepunk_markings_v1` (decal atlas authoring-source only; the integration packet is entirely unbuilt), `assets/ships/breakaway_v1` (production surfacing owed on SP-07 spindle + capture fork); **unwired 47-A candidates** — four authored GLBs in `assets/ships/scenario_47a/evidence/graphics_3d/unit3/` (evidence spindle, civilian pod, Kessler beacon, Bourse wreck) while the live encounter renders code-built primitives; **rejected at gate, re-author owed** — `assets/ships/m5_claim_outposts` PQ-019 receiver facilities (`livePromotionAuthorized: false`); **blocked on composition/perf gates** — `assets/ships/parts/places/REMASTER_HANDOFF_dock_hulk_debris.md` (G5/G6/G7; the `_military`/`_grit` dock variants wait on the same gate); **hero places, informative** — 8 candidates in `assets/ships/parts/places/HERO_PLACES.md`; **publishing block** — `assets/models/asset-bank/large/evidence/RECONCILIATION.md` holds until all 12 large models publish; **UI kit** — 2 arena tile masters never produced (`assets/ui/kit/prompts-p16.md`: asteroid-mill, the-hive); **process debts for code owners** (`assets/ships/m5_navigation_infrastructure/reports/material_truth_v2/VISUAL_REVIEW.md`) — render-package freshness flow-wide, and the POI dressing lifecycle hole (a stale sector bag suppresses re-materialization). |
| **Mobile flight deck continuation** | [`design/mobile/AGENT_TASKS.md`](design/mobile/AGENT_TASKS.md) | The release-gate continuation plan for the mobile flight deck on `feature/mobile-flight-deck-20261004`; `src/systems/touch.js` exists but `src/mobile/*` never landed on this checkout. Chunk I owns the ground; reconcile before resuming. |

Also still owed from the fleet queue (plans without another home): **FUNGUS-01 progressive
infestation** (owner 2026-11-15: a story-led spread from clean areas to increasingly infested
structures — reconcile with the alien-ecology contamination gradient before building); **OPENING-2
the Skim as a scene** and **OPENING-3 Kessler's face** (portrait comms card for the B0 line);
**A01-06 Foundry doors + traps, the five other Forged forms, and the Volatile Wake + Second Reel
drops**; **WRITE G21 the Chart** (full-screen live map, layers, timetable); **TITLE-01 the two-door
title** (ADVENTURE and SWARM side by side, one-press defaults); **G20 the Rig** (one loadout screen
for both doors, EC-G20); **BOT-03** the Swarm play-through bot's target discipline; and a
re-verification of **LOOK-STANDIN-01** (nearby ships stuck on admission stand-ins — STREAM-BUILD-1
landed; confirm on HEAD before closing).

---

# Stage-two chunks (after the stage-one gate)

These are stage-two chunks: planned for the point where
[`17_AGENTIC_CAMPAIGN.md`](design/overhaul/17_AGENTIC_CAMPAIGN.md)'s stage-one bar holds — a new
player can play a substantial session of the core game without noticing it is unfinished — and
planned in enough detail to start the day stage two opens.

## Chunk N — THE WEIGHT (the expansion bible, §34)

The taste lives in [`design/expansion/`](design/expansion/00_README.md) (nine files: tone, factions,
Bloom ladder, sectors, asset roster, campaign script, encounters, systems, polish checklist). The
work rows (498–550) are the complex tasks; the small exact tasks are the **EXP** section of
[`INFERENCE_IDEAS.md`](design/program/INFERENCE_IDEAS.md). Order: behind chunk B's §33 core.

- **The Line and progression** (498–502): tonnage logged and Line Class I–VIII; the honest strain;
  provenance rarity (five tiers, behaviour not stats); all 14 Line heads implemented; LOG the
  physics narrator.
- **The Bloom** (503–504, 507–508): coupling filaments and cascades; the T0–T6 brood ladder with
  telegraphs, counters and silhouettes.
- **Cast and machine-people** (505–506): one-offs mapped to sectors; the twelve Orphaned Shift
  machine-people, one per sitting.
- **Matter** (509–513): ten substances; everything breaks down a tier; the Katamari ladder placed
  per sector; fourteen faction station kits; mass-signature stealth.
- **Factions** (514–519, 524–532): kits first, then one faction per sitting with its signature
  encounter, toy and conduct entry (Concord, Meridian, Understory, Fulfillment, Pitborn, Vael,
  Quiet, Helix, Archive, Choir, Verge-Layers, Drift, Reach).
- **The world moves** (520–523): the Bloom tide; Gate Audits (closure never makes a sector
  unreachable); the Slow Gray clock; the chart keeps the receipt.
- **Campaign plays** (532–539): Books 0–7, the Five Doors, interludes, fourteen faction arcs, the
  Cull ladder.
- **Places** (540–543): the thin sectors, the arena ladder, the canon cast's hands, faces.
- **Systems and polish** (544–550): economy re-pace, the camera follows the weight, teach by
  situation, the Colossus roster, the fifty-point audit, receipts within a budget, the arsenal one
  job each.

## Chunk O — The alien ecology and depth programs

Two retained design sources that stage-two builds draw from when their time comes. Read them as
design, not as queues:

- [`design/alien-ecology-program/`](design/alien-ecology-program/README.md) — Vethari-adjacent
  ecology, contamination gradient, alien fauna, Understory reconciliation, precursor machines.
  Implementation enters through bounded slices and must preserve current Vethari off-frame canon
  unless the owner revises it.
- [`design/depth-program/`](design/depth-program/README.md) — the 31-chunk depth scope with worked
  actualization pipelines.

Both fold into chunks B–G as their slices are shaped; neither opens a parallel board.

---

# The chores factory — how chunks feed the INFERENCE board

The owner runs small agents at the INFERENCE board; the board's jobs are small enough that a small
model cannot screw them up, and they make the chunks' ideas robust by polishing and extending them.

**The kinds** (`INFERENCE_LANES.md` §0.0): `class` (fix one player-visible defect everywhere through
a shared helper, plus the check that fails when it returns), `finish` (make a half-working thing
work completely on the ordinary route), `remove` (delete noise, duplicates, unreachable content),
`plant` (build one OPEN row of [`INFERENCE_PLANTS.md`](design/program/INFERENCE_PLANTS.md) exactly
as written — agents build plants, they do not invent them).

**Where chores live:**

- [`design/program/INFERENCE_PLANTS.md`](design/program/INFERENCE_PLANTS.md) — **373 plants shipped,
  0 open** (the ledger was fully cleared 2026-11-27). New plants enter through the Suggestions list
  at the bottom, written by the lead designer or a chunk owner; agents build plants, they do not
  invent them. Radio lines (section E) are the easy ones: at most one per two physical plants.
- [`design/program/INFERENCE_IDEAS.md`](design/program/INFERENCE_IDEAS.md) — the directed catalog.
  Earlier sections are drained (mark lines SHIPPED "already true" rather than rebuilding); new
  chores append under a dated `## SEED <source>` heading.
- [`design/program/INFERENCE_CLASSES.md`](design/program/INFERENCE_CLASSES.md) — the class-defect
  register; a `class` unit adds its shared-helper check there.

**How a powerful agent writes a chore** (from a chunk slice it just landed):

```text
| <ID> | <one-sentence player-visible change> | <exact paths> | <done check, observable> |
| Do not: <the thin version to refuse> | OPEN |
```

Rules: bounded to one sitting; paths disjoint from any live claim; no new system, bark list, audio
recipe or content file without a parent ruling; at most one new test file; a vague line is
rejected. Group chores by cause and owner family so small agents batch them with shared checks.

**Open chores right now** (2026-11-27): the class/finish/remove sweep targets in
[`INFERENCE_LANES.md`](design/program/INFERENCE_LANES.md) §14 (parked defects, the words the player
reads, accessibility parity, composition, reach); every `SEED` section appended by chunk landings;
and the follow-up chores listed inside each chunk above. The plants backlog is cleared — write new
ones when a chunk opens a small, physical moment.

---

# Plans waiting for a plan (the reservoir)

Small ideas and follow-ons that are not yet chunks or chores. A powerful agent promotes one into a
chunk row (or a set of chores) before building it. Sources in parentheses.

**The mission library** ([`design/missions/`](design/missions/), rescued from the September
finish-expansion pack): **M01–M36 are fully-authored ordinary-world mission designs** — physical
layout, ≥2 approaches, failure/aftermath, reward logic, model/VFX/audio dependency links, and
acceptance tests. Dispositions per [`design/program/admit-sfq-m/DISPOSITIONS.md`](design/program/admit-sfq-m/DISPOSITIONS.md)
(verified against `src/data/encounters/1100–1106`, `src/features/*` and named tests, 2026-11-27):
**22 built or already true** — M02 breakaway freight, M03, M04 counterweight shift, M05, M06 the
moving manifest, M07 cargo in the wake, M08 the impounded machine, M09 the salvage dispute, M10
false bloom, M12 quiet passage, M14 a rival remembers, M16 build your own escape, M17 the working
battlefield, M19 arena of useful wrecks, M21 Cinder Nursery, M22 the sample that must arrive
alive, M26 the station that kept breathing, M27 dead-letter delivery, M28 a place for the missing
piece, M31 the Mason moves the cover, M33 at the edge of order, M34 the harvest somebody else owns.
**5 parked with reasons** — M18 the honest shortcut, M23 glue meet mass, M32 two ships one
mistake, M35 the route that closes ahead, M36 the universe keeps working. **9 residuals with
named owners** (the never-built ones) — M01, M11, M13, M15, M20, M24, M25, M29, M30; their
one-line asks live in the admit-sfq-m ledger (e.g. a wreck that is a ship the player actually
lost; a restitution offer; shortage→delivery; a room with a different law). The staged math every brief cites is
[`design/missions/PLAYSPACE_AND_BALANCE.md`](design/missions/PLAYSPACE_AND_BALANCE.md)
(time-to-contact, turning/catch space, release runway, the three-mass-scale reference scene).
[`design/missions/SEED_QUARRY.md`](design/missions/SEED_QUARRY.md) holds 18 authored optional
seeds (tow-train rescue, cargo umbrella, counterweight ferry, billiards demolition under a
no-explosives contract, a specialist worth capturing, the expensive miss, cleaner rendezvous,
cargo-nesting scavenger, molt-as-shelter, heat-source migration — creative candidates, not chores
yet). [`design/research/SPACEFACE_GOLDEN_STANDARD.md`](design/research/SPACEFACE_GOLDEN_STANDARD.md)
is the evidence-linked evaluation rubric ("expressive physical mastery with consequential build
choices"). [`design/program/living-world/DISTRICT_EXAMPLES.md`](design/program/living-world/DISTRICT_EXAMPLES.md)
holds five authored district episodes that complement the eight flagship ones (the Ceres survey
that changes the working face; Kess's late bag and the impound pen; Tann works the winnow; the
salvage crew with a working reef edge; Razor-Ring first).

- **Optic-asteroid arena stamps** (§24): Helios rear-lane fuse, Lagrange twin mirrors, Cinder stone
  pocket with a door, Cryo east fuse, Storm closed 2×2 prism box.
- **§30 second slices**: RW-03 arc-wire depth; BORE-01/02/03 tuning passes; VIG-01/03 follow-ups;
  CRT-01 staged-frame depth; AIR-02 numbers stations beyond the first; FLT-01 reaction-slot breadth.
- **§22 Wave F remainders** (F3, F5, F6, F9, F13, F14, F16): the opening trio in one well, the
  near-miss bark, throwable chips, the chain beat, one machine in the first field, one catchable
  hauler, the route ribbon.
- **§31 cheapest high-value first slices** (31.4): AL-HF-08 the obstruction provider; AL-LG-06–09
  endings become places; AL-PR-07/12/14 accessibility and language fixes; AL-LG-13 one alloy
  recipe; AL-SHOW-1 the rope on tape; AL-SHOW-3 the front door shows the verb.
- **§31.6 pulse starters**: the insolvent-convoy pattern (one story across hail/band/trade/news)
  multiplied to the first five roaming stories; the wanted poster that shows your hull; the first
  five codex commodity pages.
- **§32.4 stage-two pieces** behind their gate: the Ledger (444), the Long Berth (445), crew (446),
  Manifest (447), Colossi (448), weather as physics (449), one wonder per sector (450), logbook
  (451), inspector's shift (452), the cabinet (453).
- **Combat Lab side rooms polish** (§37.3): Ceres Belt and Tethys Exchange are on the door; a
  real-GPU look pass is still owed; the EC-G14 intent (race starts from the Tethys bypass, practice
  at the Dione range — in towns, not on a menu) stays the larger plan.
- **From the PR intake** (§37): PRI-08b the Ninth Mouth and PRI-08c Kroll and the yard-slip; the
  #939 campaign layer packets PRI-10b…o (yard winch + Jorah, Rook's ring brake, Book 4 law desk,
  Rook/Rookside/Nest, The Weighing, Registry/Slate/Maw, Foreman's plates, patrol paperwork, Book 6
  charter, Ash Cache, Shepherd's message, Helios first iron, Tethys release + deck, desk/hail
  windows); the Bell Load job and The Door heist; the Quarry Bell shift event; the bar-reply
  typewriter decision.
- **From the FIX-05 session** (§38): the PLAYTHROUGH-REPLAY acceptance pass; two later-beat HUD
  overlaps; the quarantine-gantry visual (`place_maintenance_gantry` resolves to no mesh).
- **From the plans index** (`.devshots/director/fable/plans/INDEX.md`, machine-local, 2026-11-20):
  PLANS-0's ranked plans. Its two headline items already landed (the five Pro encounters are wired
  through `src/features/*`; one-press Swarm start is consumed by `src/ui/crucibleLaunch.js`), so
  re-verify anything you take from it against HEAD before building. Still live from it: the Foundry
  set defects, the `energised` stamp at every impulse source, the built-no-consumer list above, and
  its §2 unbuilt highlights (many of which are the §33/§34 rows already listed in this map).
- **Morrow expansion briefs** (MORROW-01…03 in `design/characters/MORROW.md`): retained optional
  briefs, not claims of implementation.
- **Alien-ecology actualization tracks** ([`design/alien-ecology-program/15_ACTUALIZATION_TRACKS.md`](design/alien-ecology-program/15_ACTUALIZATION_TRACKS.md)
  and `13_EXTENSION_ROADMAP.md`): contamination as a chart layer, growth aboard (biofilm creep,
  quarantine hold, airlock purge), the uncanny market (spore futures, confiscation auctions,
  specimen transport with custody), ecology as ordnance; plus the Bolus sector's LATER items
  (`16_THE_BOLUS.md`/`17_BOLUS_CUT.md`). Re-read reward verbs against R1 when activated.
- **Planbank starters worth recovering** (the 300-packet bank's texts live in git history; the
  family was drained and its index removed — recover a packet by commit): stable intent across
  camera change, acquisition confidence in crowds, a cutter committing to geometry, the opening
  wave as a physical promise, the real Ceres miner-to-hauler cycle, hauling viable through real
  terms, a real yard crusher, the force-surface shader repair, a trade confirmation that cannot
  lie, the map distinguishing rumor from route, render twins + stale publication,
  save-continuity guards, and the integration slices SF-286–300.
- **Economy surfacing retained from the revamp** (`design/revamp/BP-04_ECONOMY_VISIBLE.md` +
  `BP-12_CAUSAL_ECONOMY.md`, the portions compatible with R20): the "why prices changed" cause
  ledger, missions born from economy state (surplus → delivery; convoy loss → salvage POI), the
  customs/contraband ladder (submit/bribe/spoof/run/dump), contracts with clauses and physical
  twists. R20's regimes and events are the newer law; these are the surfacing layer on top.
- **Pirate ecology retained** (`design/revamp/BP-13_PIRATE_ECOLOGY.md`, portions compatible with
  R16/R19): the scan → toll → violence ladder, pirate doctrines, named crews and aces that flee
  and remember, rumor heat feeding `sectorSim`.
- **Story wire retained** (`design/revamp/BP-05_STORY_WIRE.md`): the Wren artifact thread (a
  Vethari hull fragment as carried cargo), the manifest phases 2–3 ("STABLE LOAD" self-corrects;
  "CONTRACT 47-A STATUS PENDING" cannot close).
- **Station power-rail hook** ([`design/spec3/SPEC3-F5a-active-power-routing.md`](design/spec3/SPEC3-F5a-active-power-routing.md)):
  station-only pips trading sustained vs burst identity; beam color and plume read the priority.
  Design hook + partial UI.
- **VFX fill-out** ([`design/vfx/VFX_ANIMATION_FILL_OUT_PROMPT.md`](design/vfx/VFX_ANIMATION_FILL_OUT_PROMPT.md)):
  owner-rejected thin-filament VFX replaced by authored ship animation/fracture assets — inspect
  the live effect, author the missing asset, wire it into default gameplay.
- **Microevent wiring** ([`design/incubator/microevent_library/`](design/incubator/microevent_library/)):
  33 of 58 authored ambient events are unwired; most want one modest addition each (a TRAFFIC_ROLE,
  a parented-drift carry, a manifest-transfer helper, a spawn-on-impact prop, a donor-hull
  promotion). More a deletion-or-wiring job than a build job — judge each against live code.
- **Town jobs and heists not yet in code** ([`design/game/13_JOBS_AND_HEISTS.md`](design/game/13_JOBS_AND_HEISTS.md),
  `14_OUTPOSTS_AND_WAYSTATIONS.md`): the written beats for the five towns, six outposts and
  fourteen waystations — including Ceres' Bell Load job and The Door heist, confirmed still
  unplanned. The brief is the plan.
- **The spec3 open-design block** (verified against HEAD 2026-11-27; the largest un-extracted
  open set): **F1-12 econ warfare** — supply strike / market flood / toll war verbs through the
  existing `injectEvent`, blockade-runner contracts, the Charon `bounty_board` archetype,
  wreck-towing contracts paid by mass × distance. **F2 mining mastery** — asteroid behaviour
  signatures, on-seam tracking bonus, volatile pockets, purity tiers with an `industry_supply`
  mission type, vein events that boom a market. **F4-19/20/22** — velocity-lead NPC aim
  (deliberately dodgeable), projectile momentum inheritance, missile LOS/fuel/flare rules, turret
  policies, the verb-ammo family (cruise disruptor, snare mine, breacher torpedo), 12 named
  hunters with grudge escalation. **F5-23/24/25** — physics-enforced outfitting: nested capacity
  budgets, live cargo mass in derived stats, mount gating, ghost-preview fit UX; **needs an owner
  call** — its crafting/rarity edges brush the refusals. **F6-26/27/28** — 12–16 claimable bodies
  (`src/data/claimableBodies.js` still has ~2), outposts→claims unification with a save
  migration, the flown tower-defense siege (the concrete design behind R4's raid law), war-map
  overlay and strike chains. **F7-29/31** — trader itineraries, patrol beats, anomaly
  triangulation sites, the rumor economy, one cross-sector Vael mystery. **F8/F9** — the
  cueRouter/vfxCues one-seam juice architecture, Blender exporter gate, gltf-transform
  compression. F3-18's trauma model must pass through `shakeAdmission` (R10). Read each at
  [`design/spec3/`](design/spec3/).
- **Alien-ecology Phase 14 setpieces AE-140–149** ([`design/alien-ecology-program/10_EXECUTION_ROADMAP.md`](design/alien-ecology-program/10_EXECUTION_ROADMAP.md)):
  first precursor intervention, giant migration, failed quarantine gate, machine route revocation,
  integrated wreck cathedral, field silence/grief-static, the Vethari vessel-scale shadow,
  return-leg evidence, creator-machine unresolved signal, postgame deep route. Named in no other
  AE doc; plus AE-157's audio mix and the live-specimen market premium. Cycles 1–3 and the Bolus
  are already built (`alienEcology.js`, `theBolus.js`, `foldAberrant.js`).
- **Combat-convergence acceptance suite CEC-A…F** ([`design/combat-convergence/10_REFERENCE_ENCOUNTERS_AND_ACCEPTANCE.md`](design/combat-convergence/10_REFERENCE_ENCOUNTERS_AND_ACCEPTANCE.md)):
  reproducible player routes that serve chunk B's done-when directly; plus packet 07's three
  authored compositions (the debris forge, the broken gate, the silent vault no-kill theft) and
  packet 05's gather-and-launch attractor + material-combination table.
- **depth-program §3-B/F/G/H** ([`design/depth-program/BUILD_PLAN.md`](design/depth-program/BUILD_PLAN.md)):
  the 20-ship roster (Vael bio line, Fulfillment GEO line, Reach sub-culture line, Authority
  line), 15 props (Dish Relay, Claim Stele, Memorial Buoy, Dead-Drop Buoy, The Index…), the §3-G
  cast beyond rows 424/426 (Clerk Yune, Dr. Suhl, Warrant Orrin, Boss Vane, Dustwife Senna,
  Latch-Child, The Question…), and 8 chance encounters (Distress From Inside, Wreck That Knows
  You, Corridor Massacre, Echo of the Player, Spared Return…). Stage-two content behind chunk N.
- **revamp detail remainders** ([`design/revamp/detail/`](design/revamp/detail/)): Route-Risk
  Preview, Known-vs-Live Prices, Map-Confidence-not-fog, Evidence-Cargo-Item,
  Evidence-Scan-Draws-Heat, Smuggler-Compartment Conceal, Ledger-Corruption Readout,
  Sensor-Contradiction Beat, gate traffic-control, hazard language/counterplay,
  consequence-when-attacked, rescue-craft-on-cue; plus BP-04's Silt/air atmospheric-economy
  surfacing and NPC trade loop phase 2, and BP-05's Callum-at-Meridian, Elroy kill-feed civilian
  flicker, VALE HOLDINGS registry sightings, and Helix paper-faction threads.
- **Worldbuilding extractions** (from the 162-file canon sweep): **SIDE-STORIES' 13-mission slate**
  (GHOST TAIL, PALIMPSEST, HUMANITARIAN, ELROY EXTRACT…) has no runtime route — chunk J owns it or
  it is marked not-planned; the **HUD 3-phase complicity arc** (HUD-META-ARC + COMMS-MICRO-POPUPS:
  the Phase-2 flag and the permanent `CONTRACT 47-A: PENDING` entry at B6) targets `missions.js`/
  `hud.js`; **STORY-PIPELINE's 12-item open wire debt** is the most concrete player-facing-canon
  backlog in the folder (B0 dock destination, Kessler wall text, Choice C loop text, Vale line on
  drive charge, KURTZ→ASHFALL WITNESS labels, Free Frontier sheet expansion, six new character
  sheets) — re-home it unfenced; the **endgame gate numbers** (100 k credits vs net-worth, rep ≥50)
  need one owner ruling.
- **One unlanded session plan** (`.zcode/plans/plan-sess_d80df08d`): a **kill feed +
  damage-direction indicator** — the design is complete, nothing exists in `src/ui/`. (The second
  plan, the mission-cargo sell guard, has since LANDED: `isUnsellableCargo()` in
  `src/systems/cargoReservations.js` guards the market/tradeLogic sell paths.)
- **Causal-foundry lab patch** ([`tools/causal-foundry/ADAPTER.md`](tools/causal-foundry/ADAPTER.md)):
  a small ready patch (name `collisionConsequences` in `src/testing/lab/systemBundles.js`) sat
  behind "open PR #264" — **PR #264 is merged** and the patch is confirmed absent. Land the line
  or drop it; the stale gate must not hold.
- **Lab known-gaps G7/G8** ([`src/testing/lab/KNOWN_GAPS.md`](src/testing/lab/KNOWN_GAPS.md)):
  G7 — refactor the ~11.5k-line `scripts/lib/pq017WorldSitePublicRoute.mjs` into
  `scripts/lib/routeDriver/` with a diagnostic collector (it is fail-fast and hides later defects);
  G8 — build a certifying `sf lab soak` seed/fuzz executor. Neither has a build-map row until now.
- **Pro-experience acceptance debts** (the three `src/features/*/handoff/READY.md` files):
  cold browser-worker Continue unverified for breakwaterSpur, cinderglassJob and
  counterweightCircuit; counterweightCircuit additionally names integrated 3D authored admission,
  ordinary completion of all seven player events, actual-camera fairness/medal pacing, and
  mobile play.
- **Encounter library** ([`design/expansion/07_MISSIONS_AND_ENCOUNTERS.md`](design/expansion/07_MISSIONS_AND_ENCOUNTERS.md)):
  the E-01–E-48 encounter bank, the Colossi roster, and the world events (Rock Rain, Derailment
  cascade) — stage-two content behind chunk N's gate.
- **Sector identity sheets** ([`design/reference-sector/SECTOR_IDENTITY_SHEETS.md`](design/reference-sector/SECTOR_IDENTITY_SHEETS.md)):
  design-only, gated; richer than the live `world-identity/sector` sheets for some sectors —
  harvest into `design/world-identity/` rather than reviving the gate.
- **Two canon decisions waiting for the owner or a director call**: (1) a genuinely hospitable
  Vael destination (the binding crosswalk in
  [`design/program/living-world/CHARACTER_BINDING_CROSSWALK.md`](design/program/living-world/CHARACTER_BINDING_CROSSWALK.md)
  records the canonical cast/place bindings — Rook=Cinder bounty broker, Voss=Hollow, Mira=Bourse,
  Drift=Meridian, Quinn=Outpost 9 — with the Vael-hospitality destination still open; verify the
  bindings against `src/ui/station/barContacts.js` before touching anything). (2) the worldbuilding
  gaps: `com_*` → `cmdty_*` commodity mapping. Free Frontier's canon decision was made
  (CANON-LEDGER 2026-10-26; live `faction_free`); what remains is sheet reconciliation and its
  narrative treatment, not a canon decision.
- **Mid-game starvation re-measure** (`docs/program-compass/2026-09-ACTUAL-GAME.md`, measured
  2026-09-21 on two seeds): hours 3–10 were empty — the encounter director stopped offering fights
  after hour 2, all income sat in hours 0–3, and full VISION chains completed zero times. Re-run
  the same harness on HEAD before treating it as current, but it names chunk F/G's open problem.
- **Hull-burst physics overhaul remainders** ([`docs/plans/2026-09-29-hull-burst-physics-overhaul-design.md`](docs/plans/2026-09-29-hull-burst-physics-overhaul-design.md)
  §10–§11, owner-validated design; slices A/C and the Fire Lance/Grip Bumper landed): slices F/G
  ("every object is a primitive", sleeping rocks within the physics body budget) and H (enemies,
  pay and consequences); plus the §11 open questions (burst-key audit against both binding tables,
  5× salvage-bay floor for small hulls, player stun shape/length placeholders, untuned numbers).
- **BLACK FLAG unfinished edges** ([`docs/BLACK_FLAG.md`](docs/BLACK_FLAG.md)): broader
  stunt/device acceptance beyond the boarding rendezvous; a living-pilot NPC tow into the final
  docking cradle "has not passed physical validation".
- **The oldest open code notes** (`review/README.md`, 2026-08): the tractor `magnetRange` defect
  is **verified fixed** (`src/systems/mining.js` reads `derived.magnetRange`); the orphan-`.test.mjs`
  audit remains unrun.
- **PR-intake live bugs** (`build_map_done.md` era, re-verified against HEAD before fixing):
  `swarmSupply.js` spend-before-accept exploit; `lawForSite` no callers; Asteroid Mill and Hive
  missing from `lawArenaDressing` `LAW_ARENA_IDS`; `yune.trust` miskeyed.
- **Built-no-consumer sweep** (PLANS-0 §1.5, re-check each against HEAD): running-light flicker;
  the enemy "Mind" (flank/bait/punish/panic) computed but never shown; `sandbox.js` production
  guard; soft-retargeting; `cloak.js` shows "unbound" in the Swarm bar; the microevent library
  (58 authored microevents, mostly unwired — more a deletion job than a wiring job); alive-world
  Tier 1 dials (`sectors.js` `enemyDensity: 0`).

---

# Refusals

**One naming note before the list:** there are two "R" ruling families in this repo's history. The
binding ones are [`design/overhaul/00_RULINGS.md`](design/overhaul/00_RULINGS.md) (R1–R25, the
owner's 2026-11-18/20/21 words). Older documents (worldbuilding canon, spec3, depth-program) cite
their own R1–R15 from `docs/worldbuilding/CREATIVE-DIRECTION.md` — those are a different, older
list. When a document says "ruling R10", check which family it means before obeying it.

**Taste and canon conflicts — the owner's standing ruling (2026-11-27):** the owner does not
arbitrate style guides, style-history questions, or canon variants. Agents settle them by
judgment — the more literary/interesting/fitting option, at the A-list bar — and keep playing;
the owner's feedback, when it comes, overrules after the fact and re-trains the default. Nothing
holds waiting for an owner pick. The build is still truth wherever it exists. Settled under this
rule (2026-11-27; all are overridable by owner feedback):

1. **Station shape:** [`design/overhaul/08_INTERFACE.md`](design/overhaul/08_INTERFACE.md) §7 is
   the law (docking sweeps the camera into a lit bay; your fitted ship is the hero; four places
   along the bay + Undock; one Service strip). The SCREENS-1 lane (doc 12 retired, CLEANUP-1 I1) builds to that spec.
   [`design/revamp/STATION_MINIGAME_MORPHOLOGY.md`](design/revamp/STATION_MINIGAME_MORPHOLOGY.md)
   is a quarry for object-first interaction ideas *inside* that shape, not a competing layout.
2. **B0's shape:** the committed chapter-00/01-CANONICAL pair wins (pre-loaded 12.4 t crate, Pit
   arrival, payment withheld). The spine overlay's "dock Helios" framing is amended in place.
3. **Vale's first sighting:** B0's contract authorization line ("APPROVED: VALE, D.") — the
   ANTAGONIST sheet now says B0, with B1 as the echo.
4. **Gate 3's sector:** Tethys Junction — the build decides (`src/data/gateThree.js`
   `sectorId: 'sector_tethys_junction'`); the three worldbuilding files that placed it elsewhere
   are corrected.
5. **Endgame gate:** net worth ≥100 k (holdings, hull, gear, yard — not raw cash) and rep ≥50.
   The gate reads the run's whole history, which is the "reckoning built from your run" theme.
6. **`world_ember` → `world_s67-cinder`** (Outpost 9 is canon-placed in the outer band per
   `worlds/s67-cinder.md`); **`world_meridian` → `world_s23-meridian`**. Verge prose id vs live
   `faction_verge_layers`: same faction, noted in CANON-LEDGER.
7. **SPEC3-F5's crafting/rarity edges:** the no-crafting-treadmill / no-rarity-grind refusals
   stand (they are owner-ruled, not style calls). F5 designs may keep flavour rarity and
   build-identity choices, but no grind loop, no rarity-as-stat-count, no dismantle-for-blueprint
   treadmill.

Everything below was ruled out by the owner or by a director call the owner has not overturned.
A chunk that violates one has failed:

- A normal space shooter with a grappling hook; an HP-bar dogfight; an X4-style empire manager; a
  crafting treadmill; a loot-rarity ARPG; procedural places that play the same; a dialogue RPG; an
  orbital simulator; disconnected minigames; a particle showcase over a boring event.
- Camera trauma from room events; screen-filling shake; hitstop as a resource; chain reactions the
  player did not start.
- Instanced hulls for hundreds of ships (R19 dropped it) — draw each ship at the detail its screen
  size needs instead.
- Content volume, camera shake or particles closing a feel unit; a second cargo/heat/AI/mission
  system; a second queue, board, defect ledger or plan bank; a meter that runs out where a physical
  verb was named; a mission that says "hold E near the thing"; decoration with collision; anything
  solid in the player's path that is not gameplay.
- Enemy physics weapons on common enemies (rare, authored specialists only — today the Mirrorjaw
  Foreman and Forge Regent through their concussion mounts).
- Loot rarity as a stat grind (flavour rarity is allowed); a dialogue campaign replacing the
  physical one; a starter-tool limit; a second renderer; a Rust port or WebGPU swap as a
  "performance fix".
- Any fact that lands without a simulation reader the player can fly into; any stand-in counted as
  done; a screen whose main content is income per minute; TOO HEAVY, or any rope refusal (R12).

---

# Where the retired machinery went

The numbered board (§1C), the seam table, the §M admission rows, the planbank, the landed-row
ledgers, the ORRERY/Field-Hardware frontend claims and the §32 plan-engine cycles are retired:
their rows either landed (see `build_map_done.md` and git history) or were superseded by the
2026-11 rulings and the chunks above. The old §22–§36 sections' detailed wording survives in git
history — retrieve a row's full "What/Why/Done-when/Mistakes/Files" wording by commit, never by
re-deriving it. The frontend authority is [`design/frontend/STATION_STANDARD.md`](design/frontend/STATION_STANDARD.md)
(current visual guidance, owner 2026-10-30) with [`design/frontend/ORRERY.md`](design/frontend/ORRERY.md)
(amended) as the retained visual language; everything older — INSTRUMENT_GRAMMAR, the Field
Hardware program, `frontend/direction/approved/` — is history and carries no authority.
