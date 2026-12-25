# Retired documents

The table lists 137 documents retired on 2026-12-17. To recover one, substitute its path in this command.

    git show ba9e64503c25588933712ae459d6d1b5af352cf5:<path>

Of the 229 documents reviewed, 86 were current. Six more remain in the tree because
[the Special 500 tally](../design/program/special-500/tools/tally.mjs) reads all three proposals
in round 1 and all three verdicts in round 2.

The 135 HARVEST rows have entries in [Ideas kept](IDEAS-KEPT.md). The two EMPTY rows were generated
from the [microevent catalog](../design/incubator/microevent_library/catalog/). Both can be rebuilt
with [the catalog generator](../design/incubator/microevent_library/build-microevent-bible.mjs).

The plan catalog (`plans/first-hour/catalog/plan-catalog.json`, the 2026-12-08 plan census as data)
was retired on 2026-12-25 and is not in the table. It comes back with a different commit.

    git show 032abcc1130d01fb9f9217c4ebc737ec4b2ca168:plans/first-hour/catalog/plan-catalog.json

| Document | What it was | Verdict |
|---|---|---|
| design/A_LIST_ROADMAP.md | A-list strategy research: phases, demo plan, not-do list | HARVEST |
| design/alien-ecology-program/10_EXECUTION_ROADMAP.md | AE-000..159 packet roadmap, mostly executed | HARVEST |
| design/alien-ecology-program/13_EXTENSION_ROADMAP.md | Follow-on packet roadmap AE-160..269, mostly landed | HARVEST |
| design/alien-ecology-program/15_ACTUALIZATION_TRACKS.md | Ten unbuilt post-program brainstorm tracks, AE-300..349 | HARVEST |
| design/alien-ecology-program/16_THE_BOLUS.md | Bolus interior-sector build contract, shipped | HARVEST |
| design/alien-ecology-program/16_THE_UNCLOSED.md | Unclosed fold-aberrant encounter design note, shipped | HARVEST |
| design/asset-bank/OPEN_GOALS.md | Owner goals register: bank publication checkpoint, Orchard acceptance, recovery rules | HARVEST |
| design/combat-convergence/03_FLIGHT_AI_AND_SWARM_CHOREOGRAPHY.md | Flight AI and swarm method: control layers, formations, role grammar | HARVEST |
| design/combat-convergence/04_STEALTH_ATTENTION_AND_RAIDING.md | Stealth design: awareness states, positional openers, guardian vault routes | HARVEST |
| design/combat-convergence/05_TELEKINESIS_AND_COMPOSITION.md | Telekinesis design: aggregate physics, collector knot, material rules | HARVEST |
| design/combat-convergence/06_LINKED_SHIELD_PYLONS.md | Shield-pylon pair spec: relation-selective panel, permission matrix, lifecycle | HARVEST |
| design/combat-convergence/07_RESPONSIVE_BATTLEFIELDS.md | Environment design: affordance taxonomy, destruction grammar, three compositions | HARVEST |
| design/combat-convergence/08_DAMAGE_DESTRUCTION_AND_LOOK.md | Damage/destruction design; lifecycle half landed, lighting half open | HARVEST |
| design/combat-convergence/10_REFERENCE_ENCOUNTERS_AND_ACCEPTANCE.md | Acceptance suite spec: CEC-A..F routes, evidence ladder, metrics | HARVEST |
| design/combat-convergence/11_AGENT_ORCHESTRATION.md | History-marked lead/worker orchestration plan: briefs, evidence ladder, review checklist | HARVEST |
| design/combat-convergence/12_RESEARCH_TASKS_AND_SOURCES.md | Planning-only research briefs R01-R06: method contract, traps, sources | HARVEST |
| design/combat-convergence/README.md | Convergence package umbrella: ten-second story, owner-requirement table, principles | HARVEST |
| design/CONTENT_BIBLE.md | Data-balance bible: 11 dataset files plus progression curve | HARVEST |
| design/depth-program/00_DEPTH_PROGRAM.md | Older four-pipeline actualization plan: latent-content diagnosis, worked examples since landed | HARVEST |
| design/depth-program/P1-sector-landmarks.md | Landmark pipeline: registry seams, silent-fallback trap, 10-item hero-landmark backlog | HARVEST |
| design/depth-program/P2-story-beat-embodiment.md | Story-beat embodiment pipeline: architecture contracts, 8-beat depth backlog, endings ceiling | HARVEST |
| design/depth-program/P3-faction-visual-identity.md | Faction livery pipeline: 8-faction identity table, resolver design, unbuilt | HARVEST |
| design/depth-program/P4-set-piece-mission-types.md | Set-piece mission-type pipeline: 5 new shapes, engine seams, 2 landed since | HARVEST |
| design/expansion/08_SYSTEMS_AND_POLISH.md | Systems bible: Line Class, stealth, AI cycles, 50-point checklist | HARVEST |
| design/foundry/FLEET_BREADTH_INTEGRATION_REVIEW.md | Foundry acceptance ruling, promotion order, game-camera review notes | HARVEST |
| design/game/09_CREATIVE_DIRECTION.md | Director's standard: Town Recipe, Road Cast, Stranger Test, threads | HARVEST |
| design/game/10_THE_GAME.md | Verdict page: ten-second test, decisions D1-D10, finished bar | HARVEST |
| design/incubator/microevent_library/DEPENDENCY_MAP.md | Generated microevent dependency map; regenerable from catalog JSON | EMPTY |
| design/incubator/microevent_library/EVENT_BIBLE.md | Generated catalogue of 58 ambient microevent designs; choreography never built, 25 ids wired | HARVEST |
| design/incubator/microevent_library/TIERS.md | Generated wiring-order tier lists for 58 events; regenerable from catalog | EMPTY |
| design/MAP_DATA_HANDOFF.md | Grunt-work handoff for map content tasks, mostly landed | HARVEST |
| design/MAP_OVERHAUL_BRIEF.md | Map refactor dossier: fascia adoption, data inventory, parity gaps | HARVEST |
| design/missions/M01.md | Opening hauler raid brief: phases, two approaches, aftermath rules | HARVEST |
| design/missions/M02.md | Breakaway freight tow brief: capture, tow or throw | HARVEST |
| design/missions/M03.md | Volatile cargo delivery brief: heat, handling, jettison | HARVEST |
| design/missions/M04.md | Third Shift counterweight capture-window brief | HARVEST |
| design/missions/M05.md | Pod rescue under fire: corridors, custody, recognition | HARVEST |
| design/missions/M06.md | Heist intercept of flagged lot from escorted hauler | HARVEST |
| design/missions/M07.md | Covert mid-traffic handoff: match, transfer, evade | HARVEST |
| design/missions/M08.md | Impound yard: legal release vs theft fork | HARVEST |
| design/missions/M09.md | Contested wreck: claim law, survivor, two claimants | HARVEST |
| design/missions/M10.md | Spoofed-contamination investigation: compare, move, report | HARVEST |
| design/missions/M11.md | Fauna route across three landmarks reveals a recorder | HARVEST |
| design/missions/M12.md | Quiet passage past heat-sensitive ecology | HARVEST |
| design/missions/M13.md | Restitution-as-work: recover your own collateral damage | HARVEST |
| design/missions/M14.md | Nemesis rival returns countering a witnessed tactic | HARVEST |
| design/missions/M15.md | Parts-shortage gate: deliver part, restore lane service | HARVEST |
| design/missions/M16.md | Pre-place a massline anchor, then run the escape | HARVEST |
| design/missions/M17.md | Working facility duel: machinery as force source | HARVEST |
| design/missions/M18.md | Honest shortcut brief: anchor sling route, punctuality bonus, braking zone | HARVEST |
| design/missions/M19.md | Crucible arena brief: wreck reuse, counter-tether specialist, seeded waves | HARVEST |
| design/missions/M20.md | Crucible variation brief: one authored law per proven arena | HARVEST |
| design/missions/M21.md | Cinder Nursery enrichment brief: sever choice, bloom consequences | HARVEST |
| design/missions/M22.md | Live-specimen capture-delivery brief: stress, custody, containment | HARVEST |
| design/missions/M23.md | Adhesive-sprayer trial brief: bridge, coat, shove masses | HARVEST |
| design/missions/M24.md | Living-lane shepherd brief: lure migration, both sides win | HARVEST |
| design/missions/M25.md | Archived-signal ethology brief: strains, stimulus, evidence | HARVEST |
| design/missions/M26.md | Breathing Dock enrichment brief: valve cycle, biology dependence | HARVEST |
| design/missions/M27.md | Dead-letter courier brief: jam cycle, token custody, remint | HARVEST |
| design/missions/M28.md | Custodian repair brief: missing insert, alignment field, witness | HARVEST |
| design/missions/M29.md | Jurisdiction dispute brief: two directives, one workpiece | HARVEST |
| design/missions/M30.md | Suppression-pocket escort brief: moving safe route, retreat | HARVEST |
| design/missions/M31.md | Mason set piece brief: scheduled cover mass under human fight | HARVEST |
| design/missions/M32.md | Adhesive-bridge brief: two ships stuck, one settlement | HARVEST |
| design/missions/M33.md | Containment-plane set piece: material selectivity, finite edges | HARVEST |
| design/missions/M34.md | Sorter claim brief: salvage vs ancient preservation law | HARVEST |
| design/missions/M35.md | Late-campaign closure brief: route closes, refuge stays | HARVEST |
| design/missions/M36.md | Composite finish-route acceptance: fresh save reaches frontier | HARVEST |
| design/missions/README.md | Index of 36 mission briefs with dispositions and verbs | HARVEST |
| design/missions/SEED_QUARRY.md | Quarry of 48 unbuilt seed scenes, eight themes | HARVEST |
| design/mobile/AGENT_TASKS.md | Mobile deck release gates MOBILE-01..06 with touch invariants | HARVEST |
| design/program/asset-experience-program/ASSET_EXPERIENCE_PROGRAM.md | Agentic asset pipeline: stock, queues, chunks, Luna moments | HARVEST |
| design/program/asset-experience/ASSET_STOCKTAKE.md | Dated asset census snapshot with reuse interpretation guidance | HARVEST |
| design/program/asset-experience/EXPERIENCE_OPPORTUNITIES.md | Seven existing-stock player moments with named owner files | HARVEST |
| design/program/dominion/TICKETS.md | Dominion work ledger: fortify reflector done, gaps recorded | HARVEST |
| design/program/DYNAMIC_GRAPHICS_INVESTIGATION.md | Dynamic-graphics pipeline study: admission, LOD, shave law | HARVEST |
| design/program/finish/bible/ENGINE.md | destination engine architecture; dead MASTER_PLAN ref; unbuilt ideas | HARVEST |
| design/program/finish/bible/README.md | bible index; five of thirteen links deleted; ten commandments | HARVEST |
| design/program/finish/campaigns/E1/DIAGNOSIS.md | November playout proposal and worker timing measurements | HARVEST |
| design/program/finish/campaigns/E2/DIAGNOSIS.md | sim hot-path diagnosis memo; dated 11-06 baseline numbers | HARVEST |
| design/program/finish/campaigns/E3/STATUS.md | dated 11-06 mode-scoped-sim completion receipt with three lessons | HARVEST |
| design/program/finish/campaigns/E4/DIAGNOSIS.md | data-oriented EntityStore plan; never built as described | HARVEST |
| design/program/finish/campaigns/E4/STATUS.md | dated not-started note; first-slice spec; duplicates DIAGNOSIS | HARVEST |
| design/program/finish/campaigns/E6/DIAGNOSIS.md | pop-in/blink diagnosis; residency-manager road; landed | HARVEST |
| design/program/finish/campaigns/E9/DIAGNOSIS.md | boot-load diagnosis; mode-scoped graphs; measured bundle numbers | HARVEST |
| design/program/finish/campaigns/P1/STATUS.md | ship-sheet status; frozen stat anchors; roster snapshot | HARVEST |
| design/program/finish/campaigns/P4/DIAGNOSIS.md | fitting visibility before the part table reached rendering | HARVEST |
| design/program/finish/campaigns/P4/STATUS.md | part-visual table landed then deleted; handoffs unclaimed | HARVEST |
| design/program/finish/campaigns/Q3/RUBRIC.md | taste-gate rubric: five axes, never list, reviewer rules | HARVEST |
| design/program/finish/campaigns/Q5/DIAGNOSIS.md | test-suite diagnosis; tier manifest superseded; lessons | HARVEST |
| design/program/finish/campaigns/W1/DIAGNOSIS.md | journey diagnosis: content is a pile, not acts | HARVEST |
| design/program/finish/campaigns/W1/inventory/CONTACTS_SYSTEMS.md | contacts/voice/heist census with writer paths | HARVEST |
| design/program/finish/campaigns/W1/inventory/ENCOUNTERS.md | 367-file encounter census; family map; full table | HARVEST |
| design/program/finish/campaigns/W1/JOURNEY.md | four-act journey draft; canon arrangement; unbuilt pacing director | HARVEST |
| design/program/finish/campaigns/X1/DIAGNOSIS.md | art-direction diagnosis; three-media cause chain; road landed | HARVEST |
| design/program/finish/campaigns/X1/STATUS.md | landed-campaign status log; review fixes; capture receipts | HARVEST |
| design/program/finish/campaigns/X2/STATUS.md | asset-production queue snapshot; batch list; census pointer | HARVEST |
| design/program/finish/campaigns/X3/STATUS.md | Adventure glass status; landed policy; copy rules; receipts | HARVEST |
| design/program/finish/chaos/README.md | GTA-in-space chaos program: vision, reaction matrix, ladder | HARVEST |
| design/program/finish/README.md | Finish program: diagnosis, owner rulings, performance bars, razor | HARVEST |
| design/program/finish/TOOLS.md | historical CLI delegation examples; machine traps; twice superseded | HARVEST |
| design/program/FLEET_VISUAL_INTEGRITY.md | Fleet visual integrity packet: census, atomic publication, continuity | HARVEST |
| design/program/fleet/graphics-asset-review/ceres-wreck-notes.md | dated 2026-11-16 isolated review of five Ceres wreck models | HARVEST |
| design/program/fleet/graphics-asset-review/COVERAGE_GOAL.md | proposed charter: individual visual pass for every model | HARVEST |
| design/program/fleet/graphics-asset-review/GOAL_GRAPHICS_READY.md | 35-rule graphics acceptance checklist; stale 422 scoreboard campaign | HARVEST |
| design/program/fleet/graphics-asset-review/material-pass/DECEMBER_02_REVIEW.md | dated December 2 material-pass review: measurements, dispositions, open items | HARVEST |
| design/program/fleet/graphics-asset-review/PRACTICAL_HANDOFF.md | superseded 2026-11-16 asset campaign handoff: lessons, defects, numbers | HARVEST |
| design/program/fleet/graphics-asset-review/shared-systems-review.md | dated 2026-11-16 shared lighting and materials review | HARVEST |
| design/program/fleet/QUALITY.md | November whole-game stability and performance checkpoint receipts | HARVEST |
| design/program/INFERENCE_INTENTIONAL_FUN.md | Intentional Fun OS: twelve tiles, moment doctrine, unbuilt | HARVEST |
| design/program/lw/LEDGER.md | volatile Living Warfare ticket ledger; most tickets landed | HARVEST |
| design/program/roadmap/active/ASTEROID_INDUSTRY_EXPANSION.md | owner-directed asteroid industry expansion; slice one landed, stages 2-7 unbuilt | HARVEST |
| design/program/roadmap/active/EXPANSION_MASTER_BLUEPRINT.md | four-pillar design synthesis; PQ owner links now dead | HARVEST |
| design/program/roadmap/active/PQ-050.md | Forge fleet-remaster packet; hulls landed, acceptances and backlog open | HARVEST |
| design/program/roadmap/README.md | old roadmap queue control README; machinery mostly gone | HARVEST |
| design/program/special-500/AUTHORING_BRIEF.md | authoring brief for special500 catalog entry batches | HARVEST |
| design/program/special-500/BUILD_LOG.md | campaign build log: landed batches, gates, remaining legs | HARVEST |
| design/program/special-500/CONSENSUS_500.md | ratified 500-entry consensus catalog, bench list, merge chains | HARVEST |
| design/program/strategic-chaos/AGENT_WORKFLOW.md | Strategic-chaos director/implementer/reviewer process rules | HARVEST |
| design/program/strategic-chaos/OPERATIONS.md | Three multi-party operation briefs for SC-11 | HARVEST |
| design/program/VM_LANES.md | VM measurement lanes: commissions, scoreboard, retired outbox | HARVEST |
| design/research/SPACEFACE_GOLDEN_STANDARD.md | Research-informed design standard; orphaned after companions retired | HARVEST |
| design/revamp/DETAIL_PACKETS.md | Ranked index of 91 revamp detail packets, waves, cut list | HARVEST |
| design/revamp/detail/B_traffic_pirates.md | Lane B gold packets: traffic voices, pirate ecology, hunters | HARVEST |
| design/revamp/detail/C_combat_encounters.md | Lane C gold packets: combat readability, encounter aftermath | HARVEST |
| design/revamp/detail/D_flight_ships_mining.md | Lane D gold packets: mass-feel, builds, mining spatial play | HARVEST |
| design/revamp/detail/F_comms_audio_onboarding.md | Comms/audio/onboarding packet list; substrate shipped, deltas named | HARVEST |
| design/revamp/detail/G_story_evidence_map.md | Story/evidence/map revamp packets; none of them built | HARVEST |
| design/revamp/STATION_MINIGAME_MORPHOLOGY.md | Station UI exploration: 72 representations, service crown | HARVEST |
| design/TACTICAL_MAP_SECOND_GENERATION.md | Radar/chart grammar review: symbols, pause ownership, backlog | HARVEST |
| design/vision/README.md | Vision-pack routing index; over half its targets deleted | HARVEST |
| design/world-identity/WORLD_PLACEMENT_AUDIT.md | 2026-10-11 audit of world placement with expansion plans | HARVEST |
| plans/first-hour/catalog/README.md | Plan census 2026-12-08: 905 items, 15 unified systems, gaps | HARVEST |
| plans/first-hour/catalog/regressions.md | Removed-ideas ledger: shas, owner rulings, restore costs | HARVEST |
| plans/first-hour/design/decision-memo.md | 2026-12-06 director memo deciding 41 global invariant calls | HARVEST |
| plans/first-hour/design/neon-adv-sim.md | Adventure sim-step perf profile 12-06 plus budget plan | HARVEST |
| plans/first-hour/design/neon-save-physics.md | Body-record physics save design; landed; rationale worth keeping | HARVEST |
