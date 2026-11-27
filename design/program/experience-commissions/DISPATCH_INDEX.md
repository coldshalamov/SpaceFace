# SpaceFace — commission brief library

> **Status corrected 2026-11-27.** The 52 commission PRs were all merged as briefs on master
> 2026-11-14 (`build_map_done.md`, §37); nothing here is an open draft PR. The briefs are the
> **plans** for the content they describe — those without code yet are open work; take them through
> [`build_map.md`](../../build_map.md) (chunk/reservoir) and the INFERENCE board, not through new
> PR branches. Repository authority: root `AGENTS.md`; design:
> [`design/overhaul/`](../../overhaul/README.md); content law: [`design/game/README.md`](../../game/README.md)
> (this folder's doc copies 10–19 are the pre-landing snapshots — `design/game/` is the live one).
> Old PR-dispatch wording below is history.

## Enhanced agent workflow (2026-11-08)

Every one of the 52 draft PR briefs now includes explicit **branch ownership, native-path coordination, measured quality/performance evidence, complete player-route proof, independent review and honest partial-work status**. The existing draft PR is the agent's implementation destination; do not open another planning PR.

- [06 — PR execution and acceptance protocol](06_AGENT_PR_EXECUTION_PROTOCOL.md): diagnose first, compare alternatives, build causally complete gameplay, preserve image quality while measuring performance, and never treat a test or asset as full completion.
- [07 — Parallel deployment and source collision map](07_PARALLEL_AGENT_DEPLOYMENT.md): 19 briefs cite `worldRecords.js`, 12 cite NPC jobs, and 12 cite the Swarm ladder. References are NOT write claims; one native writer per shared file.
- [08 — Open owner style decisions](08_OWNER_DESIGN_FORKS.md): ship-scale versus on-foot presence, materially lived-in environments versus a graphic arcade look, and authored modular transformations versus freeform construction. Defaults let agents proceed until clarified.

**This branch and those documents are specification/dispatch infrastructure—not gameplay acceptance.** Existing master plan, native source owners, `NOW.md` and X1 art approval remain authoritative.


**Status:** 52 open **DRAFT, specification-only** PRs, each containing its complete standalone implementation brief. No gameplay implementation or live playtesting is claimed by these documents. The owner may assign one agent to each PR branch. Keep drafts open until code/assets, ordinary-route acceptance, and independent review justify marking ready.

**Repository authority:** `AGENTS.md`; `design/VISION.md`; current `design/program/finish/MASTER_PLAN.md`, `MASTER_LANES.md`, `EXECUTION_STATUS_2026-11-06.md`; `design/program/NOW.md`; `design/program/INFERENCE_LANES.md` §0.2. The historical `build_map.md` remains a specification/reference, *not an alternate dispatch queue*. This commission collection does not change native status, claim shared paths, or duplicate existing systems. Agents must reconcile any active PR and owner before modifying source.

**Start:** read this branch's `00_START_HERE.md`, `01_EXPERIENCE_STANDARD.md`, `02_NATIVE_CROSSWALK.md` and the assigned PR's complete brief. Respect the current gameplay code over earlier dated assumptions. The public game/player route and controls are the acceptance surface.

**Suggested opening wave:** EC-S01 Helios, EC-A01 Ricochet Foundry, EC-Z01 The Pack, with EC-G02 camera and EC-G11 performance owned by their *existing* lanes, not by multiple unsynchronized agents. Other sectors can proceed on non-overlapping authored paths; canonical shared systems require one writer and explicit interfaces.

## Adventure — 25 inhabited sectors

| Commission / PR | Parent authorities | Coordination |
|---|---|---|
| [**EC-S01** — Helios Prime — A harbor worth coming home to](https://github.com/coldshalamov/SpaceFace/pull/944) | W2, W3, W4, W5, LW-01, LW-02 | EC-G01, EC-G02, EC-G03, EC-G04, EC-G09 |
| [**EC-S02** — Ceres Belt — The mountain has mouths, and people work inside them](https://github.com/coldshalamov/SpaceFace/pull/945) | W2, W3, W4, LW-07, LW-A3 | EC-G01, EC-G02, EC-G03, EC-G04, EC-G09 |
| [**EC-S03** — Tethys Junction — A town built in the wrong siding](https://github.com/coldshalamov/SpaceFace/pull/946) | W2, W3, W4, LW-03, LW-11 | EC-G01, EC-G02, EC-G03, EC-G04, EC-G09 |
| [**EC-S04** — Dione Lane — The standing army has a morning routine](https://github.com/coldshalamov/SpaceFace/pull/947) | W2, W3, W4, LW-04, LW-05, LW-11 | EC-G01, EC-G02, EC-G03, EC-G04, EC-G09 |
| [**EC-S05** — Vesta Forge — Ore becomes something you can bolt to your ship](https://github.com/coldshalamov/SpaceFace/pull/948) | W2, W3, P2, P4, LW-13, X1, X2 | EC-G01, EC-G02, EC-G03, EC-G04, EC-G09 |
| [**EC-S06** — Pallas Drift — A street through the ribs of dead ships](https://github.com/coldshalamov/SpaceFace/pull/949) | W2, W3, W4, LW-06, LW-A2 | EC-G01, EC-G02, EC-G03, EC-G04, EC-G09 |
| [**EC-S07** — Sker Haven — Hospitality has a price, and a workshop](https://github.com/coldshalamov/SpaceFace/pull/950) | W2, W3, W4, LW-13, P2, P4 | EC-G01, EC-G02, EC-G03, EC-G04, EC-G09 |
| [**EC-S08** — Io Reach — The flag changes; the mail still comes](https://github.com/coldshalamov/SpaceFace/pull/951) | W2, W3, W4, LW-13, W1 | EC-G01, EC-G02, EC-G03, EC-G04, EC-G09 |
| [**EC-S09** — Charon Expanse — A garden can become a siege without changing its address](https://github.com/coldshalamov/SpaceFace/pull/952) | W2, W3, W4, LW-09, LW-A4 | EC-G01, EC-G02, EC-G03, EC-G04, EC-G09 |
| [**EC-S10** — Veil Nebula — The instrument is useful before the mystery is explained](https://github.com/coldshalamov/SpaceFace/pull/953) | W2, W3, W4, LW-13 | EC-G01, EC-G02, EC-G03, EC-G04, EC-G09 |
| [**EC-S11** — Ashfall Reach — The sky is a hull, and people live in its scars](https://github.com/coldshalamov/SpaceFace/pull/954) | W2, W3, W4, W1, LW-08, LW-A3 | EC-G01, EC-G02, EC-G03, EC-G04, EC-G09 |
| [**EC-S12** — Nyx March — The freight without papers still belongs to somebody](https://github.com/coldshalamov/SpaceFace/pull/955) | W2, W3, W4, LW-13 | EC-G01, EC-G02, EC-G03, EC-G04, EC-G09 |
| [**EC-S13** — Hyperion Cut — A heavy load teaches the shape of the yard](https://github.com/coldshalamov/SpaceFace/pull/956) | W2, W3, LW-13 | EC-G01, EC-G02, EC-G03, EC-G04, EC-G09 |
| [**EC-S14** — Kepler Scar — A market beneath a capsized hull](https://github.com/coldshalamov/SpaceFace/pull/957) | W2, W3, W4, LW-13 | EC-G01, EC-G02, EC-G03, EC-G04, EC-G09 |
| [**EC-S15** — Orcus Shadow — One courier is enough to make silence inhabited](https://github.com/coldshalamov/SpaceFace/pull/958) | W2, W3, W4, LW-13 | EC-G01, EC-G02, EC-G03, EC-G04, EC-G09 |
| [**EC-S16** — Rhea Cinder — The cargo is hot before anyone steals it](https://github.com/coldshalamov/SpaceFace/pull/959) | W2, W3, LW-13 | EC-G01, EC-G02, EC-G03, EC-G04, EC-G09 |
| [**EC-S17** — Haumea Rift — The ice answers when you ask it properly](https://github.com/coldshalamov/SpaceFace/pull/960) | W2, W3, LW-13 | EC-G01, EC-G02, EC-G03, EC-G04, EC-G09 |
| [**EC-S18** — Eris Margin — The gap in the sweep is a road](https://github.com/coldshalamov/SpaceFace/pull/961) | W2, W3, LW-13 | EC-G01, EC-G02, EC-G03, EC-G04, EC-G09 |
| [**EC-S19** — Phoebe Echo — A refuge where quiet is an action](https://github.com/coldshalamov/SpaceFace/pull/962) | W2, W3, W4, LW-10, LW-A4 | EC-G01, EC-G02, EC-G03, EC-G04, EC-G09 |
| [**EC-S20** — Nereid Shoal — A shift measured in ice and a fair scale](https://github.com/coldshalamov/SpaceFace/pull/963) | W2, W3, LW-13 | EC-G01, EC-G02, EC-G03, EC-G04, EC-G09 |
| [**EC-S21** — Proteus Well — The sounding is not the sale](https://github.com/coldshalamov/SpaceFace/pull/964) | W2, W3, W4, LW-13 | EC-G01, EC-G02, EC-G03, EC-G04, EC-G09 |
| [**EC-S22** — Triton Wake — The only witness is moving](https://github.com/coldshalamov/SpaceFace/pull/965) | W2, W3, LW-13 | EC-G01, EC-G02, EC-G03, EC-G04, EC-G09 |
| [**EC-S23** — Eunomia Gulf — Salvage with witnesses](https://github.com/coldshalamov/SpaceFace/pull/966) | W2, W3, W4, LW-13 | EC-G01, EC-G02, EC-G03, EC-G04, EC-G09 |
| [**EC-S24** — Sedna Dark — A lit window at the edge is not a fuel pump](https://github.com/coldshalamov/SpaceFace/pull/967) | W2, W3, W4, LW-13 | EC-G01, EC-G02, EC-G03, EC-G04, EC-G09 |
| [**EC-S25** — The Bolus — Inside a machine that has become something else](https://github.com/coldshalamov/SpaceFace/pull/968) | W2, W3, W4, LW-13 | EC-G01, EC-G02, EC-G03, EC-G04, EC-G09 |

## Shared systems — 15 existing architecture owners

| Commission / PR | Parent authorities | Coordination |
|---|---|---|
| [**EC-G01** — People with addresses — residents, conversations and mission signals](https://github.com/coldshalamov/SpaceFace/pull/969) | W4, W5, X3, X5, LW-02 | EC-S01, EC-S03, EC-S12, EC-S24 |
| [**EC-G02** — The camera is a trustworthy instrument — scale, enclosure and navigation](https://github.com/coldshalamov/SpaceFace/pull/970) | X5, W3, E1, LW-07, LW-08 | EC-S01, EC-S02, EC-S11, EC-S25, EC-A01 |
| [**EC-G03** — A lit, materially coherent universe — environments, scale and asset integration](https://github.com/coldshalamov/SpaceFace/pull/971) | X1, X2, E6, E7, W3, P4 | EC-S01, EC-S02, EC-S05, EC-S09, EC-S11 |
| [**EC-G04** — The universe answers — audio, music and physical feedback](https://github.com/coldshalamov/SpaceFace/pull/972) | X4, X3, W3, SWARM | EC-S01, EC-S05, EC-S19, EC-A01, EC-G08 |
| [**EC-G05** — Own places, operate routes, change the balance of the galaxy](https://github.com/coldshalamov/SpaceFace/pull/973) | W1, P3, W3, PQ-177, PQ-155, LW-11, LW-12 | EC-S02, EC-S03, EC-S04, EC-S05, EC-S08 |
| [**EC-G06** — The world bears the result — visible consequences, infestation and recovery](https://github.com/coldshalamov/SpaceFace/pull/974) | W3, W4, LW-09, LW-11, PQ-151 | EC-S09, EC-S05, EC-S03, EC-G03, EC-G05 |
| [**EC-G07** — A ship you build and keep — meaningful fittings and physical identity](https://github.com/coldshalamov/SpaceFace/pull/975) | P1, P2, P3, P4 | EC-S01, EC-S02, EC-S05, EC-S07, EC-G05 |
| [**EC-G08** — Combat worth mastering — shared verbs and enemy character](https://github.com/coldshalamov/SpaceFace/pull/976) | SWARM, PQ-137, PQ-139, PQ-140, PQ-174, PQ-175, PQ-176 | EC-A01, EC-A02, EC-A03, EC-A04, EC-A05 |
| [**EC-G09** — One continuing Adventure — campaign, contacts and long-term progression](https://github.com/coldshalamov/SpaceFace/pull/977) | W1, W4, P3, LW-11, LW-12 | EC-S01, EC-S03, EC-S04, EC-S08, EC-S09 |
| [**EC-G10** — The first hour is already the game](https://github.com/coldshalamov/SpaceFace/pull/978) | W5, W1, X3, X5 | EC-S01, EC-S02, EC-S03, EC-G01, EC-G07 |
| [**EC-G11** — A machine that keeps its promises — smoothness, residency and load](https://github.com/coldshalamov/SpaceFace/pull/979) | E1, E2, E3, E4, E5, E6, E7, E8, E9, E10 | EC-G02, EC-G03, EC-G08, EC-A01, EC-A07 |
| [**EC-G12** — Persistence and recovery — the same universe after Continue](https://github.com/coldshalamov/SpaceFace/pull/980) | Q2, Q5, W1, P3, LW-02 | EC-S01, EC-S04, EC-S09, EC-S25, EC-G05 |
| [**EC-G13** — Integration director — complete coverage without a new bureaucracy](https://github.com/coldshalamov/SpaceFace/pull/943) | Q1, Q2, Q3, Q4, Q5, W2, W3 | EC-G01, EC-G02, EC-G03, EC-G04, EC-G05 |
| [**EC-G14** — Finish the other doors — racing, practice and public mode continuity](https://github.com/coldshalamov/SpaceFace/pull/981) | X5, Q2, Q5, RF-01, RF-02, RF-03, RF-08 | EC-S01, EC-S03, EC-S10, EC-G02, EC-G07 |
| [**EC-G15** — Work that is enjoyable — mining, trade, salvage and rescue loops](https://github.com/coldshalamov/SpaceFace/pull/982) | W2, W5, PQ-177, PQ-155, PQ-151, PQ-148 | EC-S01, EC-S02, EC-S03, EC-S06, EC-S09 |

## Swarm — 7 physical arenas

| Commission / PR | Parent authorities | Coordination |
|---|---|---|
| [**EC-A01** — Ricochet Foundry](https://github.com/coldshalamov/SpaceFace/pull/983) | SWARM, W3, X2, PQ-174 | EC-G02, EC-G03, EC-G04, EC-G07, EC-G08 |
| [**EC-A02** — Lagrange Crucible](https://github.com/coldshalamov/SpaceFace/pull/984) | SWARM, X2, PQ-174 | EC-G02, EC-G03, EC-G04, EC-G07, EC-G08 |
| [**EC-A03** — Cinder Sluice](https://github.com/coldshalamov/SpaceFace/pull/985) | SWARM, X2, PQ-174 | EC-G02, EC-G03, EC-G04, EC-G07, EC-G08 |
| [**EC-A04** — Cryo Drift](https://github.com/coldshalamov/SpaceFace/pull/986) | SWARM, X2, PQ-174 | EC-G02, EC-G03, EC-G04, EC-G07, EC-G08 |
| [**EC-A05** — Storm Lattice](https://github.com/coldshalamov/SpaceFace/pull/987) | SWARM, X2, PQ-174 | EC-G02, EC-G03, EC-G04, EC-G07, EC-G08 |
| [**EC-A06** — Asteroid Mill](https://github.com/coldshalamov/SpaceFace/pull/988) | SWARM, X2, PQ-174 | EC-G02, EC-G03, EC-G04, EC-G07, EC-G08 |
| [**EC-A07** — The Hive](https://github.com/coldshalamov/SpaceFace/pull/989) | SWARM, X2, PQ-174 | EC-G02, EC-G03, EC-G04, EC-G07, EC-G08 |

## Swarm — 4 ten-wave progression blocks

| Commission / PR | Parent authorities | Coordination |
|---|---|---|
| [**EC-Z01** — The Pack — rounds 1–10](https://github.com/coldshalamov/SpaceFace/pull/990) | SWARM, W5, PQ-174 | EC-G07, EC-G08, EC-G11, EC-G12, EC-G13 |
| [**EC-Z02** — The Wing — rounds 11–20](https://github.com/coldshalamov/SpaceFace/pull/991) | SWARM, PQ-174, PQ-140 | EC-G07, EC-G08, EC-G11, EC-G12, EC-G13 |
| [**EC-Z03** — The Anvil — rounds 21–30](https://github.com/coldshalamov/SpaceFace/pull/992) | SWARM, PQ-174, PQ-175 | EC-G07, EC-G08, EC-G11, EC-G12, EC-G13 |
| [**EC-Z04** — The Choir — rounds 31–40 and continued mastery](https://github.com/coldshalamov/SpaceFace/pull/993) | SWARM, PQ-174, Q2 | EC-G07, EC-G08, EC-G11, EC-G12, EC-G13 |

## Crucible — distinct authored thirty-wave arc

| Commission / PR | Parent authorities | Coordination |
|---|---|---|
| [**EC-C01** — The thirty-wave Crucible — a course with an ending](https://github.com/coldshalamov/SpaceFace/pull/994) | PQ-133, SWARM, Q2 | EC-A01, EC-G07, EC-G08, EC-G11, EC-G12 |

## Completion and publication truth

- The initial docs-only commits make these assignments **available**, not implemented. Each assigned agent should work through the named branch and contribute runtime source, assets and verification there.
- Reuse all matching native implementations, enforce single writers, handle exact-path collisions, and preserve current saves, controls, visual quality and performance.
- A focused unit test or a nice screenshot cannot substitute for a complete player-visible route, repeated ordinary interactions, meaningful physical consequences, and persistent return behavior.
- A section's accepted scope is finite; do not widen the branch into unrelated work. Unfinished scope remains visibly unfinished, even when a useful partial PR is ready for review.
- Draft PRs should only become ready for review after the **named player experience** is in code and independently exercised. No speculative merges or branch deletion.

**Published:** 2026-11-08. Commission authorship baseline: `f95de0eb1ba7560839209936afba48c7b96fe41a`. All actual gameplay completion status is intentionally unknown until agents test it.

## Added 2026-11-09 — the director's layer

- **Start here now:** [09 — Creative direction, build order and how to check your own work](09_CREATIVE_DIRECTION.md). Every commission brief opens with a *Director's card* that says what to build first.
- **Two new commissions, both Wave 0:** EC-G16 — One glass (the interface system), [#1024](https://github.com/coldshalamov/SpaceFace/pull/1024); EC-G17 — The workbench (see your own work in under a minute), [#1025](https://github.com/coldshalamov/SpaceFace/pull/1025).
- **Order:** Wave 0 is EC-G11, EC-G16, EC-G17. Wave 1 is Helios (EC-S01 with EC-G01 and EC-G06), the Foundry (EC-A01 with EC-Z01), EC-G08 and EC-G10. No more than six in flight. The full table is in 09 §7.

## Added 2026-11-10 — the verdict

- **Read this before 09:** [10 — The game: the verdict, the decisions, and what changes in the plans](10_THE_GAME.md). Its order of work replaces 09 §7.
- **Two more commissions:** EC-G18 — One feel, one set of keys, [#1028](https://github.com/coldshalamov/SpaceFace/pull/1028) (Wave 0); EC-G19 — One ladder, [#1029](https://github.com/coldshalamov/SpaceFace/pull/1029) (Wave 1).
- **Sector tiers:** five towns to a finished standard first (Helios, Tethys, Ceres, Vesta, Sker); six outposts; the rest are waystations. Each sector card states its tier.

## Added 2026-11-10 — the written content

Written by the lead designer so that nobody has to invent it:

- [11 — The Armory](11_THE_ARMORY.md) — ships as ways to move, gun families and Kick, power bends, Line heads, mods, ten builds.
- [12 — Swarm: the Pit](12_SWARM_THE_PIT.md) — the loop, the floor, drops, freight lanes, fifteen enemies and their answers, thirty named rounds, the bosses.
- [13 — Jobs and heists](13_JOBS_AND_HEISTS.md) — the five towns: every job, heist and street moment, beat by beat; and the long game.
- `design/program/INFERENCE_PLANTS.md` on master — sixty chance events, secrets and radio lines for INFERENCE agents to build as written.
- **Two more commissions:** EC-G20 — The Rig, one loadout screen for both doors, [#1032](https://github.com/coldshalamov/SpaceFace/pull/1032); EC-G21 — The Chart, the map as a navigation instrument, [#1033](https://github.com/coldshalamov/SpaceFace/pull/1033).

## Added 2026-11-10 — the rest of the written content

- [14 — Outposts and waystations](14_OUTPOSTS_AND_WAYSTATIONS.md) — jobs for the six outposts and all fourteen frontier stops.
- [15 — The seven arena floors](15_ARENA_FLOORS.md) — where the guns hang, where the freight runs, doors, traps, the loop, the secret and the round-thirty boss for every arena.
- [16 — The story, shown](16_THE_STORY_SHOWN.md) — the eight books staged as things that happen in front of the ship; the cast with faces; the five endings.
- [17 — The ladder, the prices and the long game](17_THE_LADDER_AND_THE_LONG_GAME.md) — the eight rope classes, money, Swarm prices, the hours, Kiln's Dares, the yard.
- [18 — Sound, look, and how we know it is finished](18_SOUND_LOOK_AND_DONE.md) — and the owner's ten-minute card.

- [19 — What players expect](19_WHAT_PLAYERS_EXPECT.md) — the first-evening basics, each with the plan that owns it.

Every sector, arena and shared-system card now points at the document that writes out its content.
