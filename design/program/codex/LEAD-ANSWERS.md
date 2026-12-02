# LEAD-ANSWERS: all 34 `LEAD-QUESTION`s in this library, in 14 plans, settled (Director, 2026-12-02)

One rule decided most of these. Nearly every question has the same shape: *the plan describes a thing one way and
the shipped code does it another way*. **Unless a plan names a real weakness in the shipped thing, the shipped
thing is canon and the plan's text is corrected to match it.** A plan written from memory does not outrank code
that was built, tested and played. (DIRECTOR-BRIEF §5c.)

Each answer is final. Where an answer changes a plan's target, change the target in the plan file in the same
commit as the work and cite this file.

## CX-002 Ten seconds to the title

| Question | Answer |
|---|---|
| Does "first control in Swarm ≤ 5 s" count from the Swarm door or from Launch? | **From the Launch press to first control: the veil is what a player waits through.** The allowance: the title and the setup screen have been up for 10 s between them (the bot waits 6 s on the title and 4 s on setup). Move work behind both screens. Also report the dash, where the bot presses at once: target ≤ 12 s. Both numbers go in the receipt |
| The plan cites LOAD-2 and LOAD-3 receipts, but LOAD-3 was never landed | Nothing is inherited. Treat LOAD-3's numbers (3.2 s, 3.4 s, 8.8 s for three cook steps) as measurements only, and start from the warm code in the tree |
| Is the shader-cache proof a second boot or a shipped precompiled cache? | **A second boot on the same profile.** Do not ship a precompiled cache: it is a second build step and it breaks across graphics drivers. Report the first boot beside it, honestly. Probes that measure a cold boot may keep the cache off; no other probe may |

## CX-004 Nothing pops or vanishes

| Question | Answer |
|---|---|
| Use the plan's test and budget names, or the living ones? | The living ones: `test/one-world-clock-check.test.mjs`, `presentedBodiesHidden`, `worldClockSpreadMaxMs`. No new source-count gate; the measured spread is the better gate |
| Which line is the gate for arrivals? | `bodiesLate`. Tighten it from 2 to **0 on the Swarm route** (the title to the end of round 5) now. Adventure keeps 2 until its arrivals are fixed, then 0. "0 late arrivals" means `bodiesLate: 0` and `texturesLate: 0` |

## CX-008 The soak

| Question | Answer |
|---|---|
| One command, but no mixed mode exists | `scripts/soak.mjs` grows `--route=mixed --minutes=N`, which calls the alternation `soak-runloop.mjs` already has. One command, one receipt |
| Three heap bars: 0.5, 3 and 1 MB a minute | **1 MB a minute** judges the 120-minute receipt. Change `soak.mjs`'s 3 to 1. Report 0.5 as the goal, not the gate |
| Do console errors fail the soak? | **Yes.** `soak.mjs` collects them as the runloop does. An allow-list file may hold at most 5 exact strings, each with a written reason; anything else fails |

## CX-014 Gravity wells

| Question | Answer |
|---|---|
| A new well entity, or extend the stage-killer table? | **Neither a fourth system.** The kernel well in `src/data/fields.js` is the well. In Swarm it is seated as an arena toy in the arena's plan, like the crusher (`src/data/foundryArenaPlan.js`), and its kills use the crusher's credit rule (`_crushBody` in `src/systems/survivalArena.js`). Note: `stageKillers` does not run in a Swarm run at all; it stays Adventure's table |
| The calm rule against a sinkhole that pulls resting bodies | **A well pulls everything, always.** Physics that ignores a resting body would feel fake, and the calm rule is about attacks, not places. Two guards: no well is seated within 400 WU of a start, and a pilot in the outer 60% of a well's radius can always leave at half throttle. The sinkhole stays as it is |

## CX-016 Towable hazards

**Read first:** the Arc Coil and the Fire Brazier are built and switched off (`HAZARD_TOTEMS_DEFAULT_ON = false` in
`src/data/hazardTotems.js`), with one spot authored at hall-local `(180, 320)`, inside the start court. This plan's
job is to earn switching them on: the first-screen test of CX-181 §1 passes with the coil in place, the convergence
bot latches it in at least one run in three, and a strip of it firing is opened and judged.

| Question | Answer |
|---|---|
| An untouched totem is inert, or the shipped coil that zaps while dormant? | **The shipped coil.** It never harms the pilot, so it does not break the calm rule; a trap that works by itself is also a landmark. Restate the target: "an untowed coil never damages the pilot in 10 minutes of bot play" |
| Trigger and reach: the plan's or the shipped? | **The shipped:** latched, plus 2 s of afterglow, reach 280 WU, every 0.5 s, 6 strikes and 2 hops. Restate the target: "a latched coil strikes at least 3 Wasps within 280 WU inside 1.5 s" |
| Mass: 3 to 8 t, or the shipped 62 t and 27 t? | **The shipped.** They were chosen so the Line's mass law is felt against an 18 to 36 t hull |

## CX-020 The thirty rounds

| Question | Answer |
|---|---|
| Must every round have a twist? | **No.** The rule is: one cast, and at most one twist. A round whose cast is the lesson has none, and `twistId: null` is correct for it. Do not add a redundant twist |
| Protect rounds 1 to 5, or give them twists? | **Protect them.** They change only when the bot and the frames show the round is better |
| What do the count bands count? | **Peak live hostiles at once**: what the player sees and the frame pays for. Rounds 1 to 10: 8 to 24. Rounds 11 to 19: 16 to 32. Rounds 20 to 29: 20 to 40. Openings stay as shipped; the reinforcement stream fills to the band. Dozens, not hundreds (R19) |

## CX-022 Builds

| Question | Answer |
|---|---|
| Build the three parts, or open their doors? | **Open the doors.** All three exist. Each of the 8 builds must be completable inside one Swarm run on a profile that owns its unlocks. The Tumbler gets a Swarm door at wave 8; the Coupler stays a meta unlock; the Mortar stays at wave 6 |
| The plan's capstones or the shipped ones? | **The shipped, all six:** Gold Thread, Newton's Cradle, Hurricane, Landslide, Phantom and the Juggernaut's. The plan's six are not new designs; replace its capstone text with the shipped ones |
| Is the drafting bot in scope? | It is a prerequisite and it lives in CX-007: a persona's pick policy is a table of tag weights. CX-022 supplies the 8 tables |

## CX-026 Arenas

| Question | Answer |
|---|---|
| Rename the shipped rooms to the plan's five, or add four? | **Neither.** The shipped arenas are the rooms, under their shipped names and ids. The plan's five names are void |
| Rotate arenas every 5 rounds? | **No.** One arena for the whole run, chosen at launch, gated by stars, as shipped. "This run is the Foundry" is the identity |

## CX-028 Enemy kinds

| Question | Answer |
|---|---|
| Replace `enemyJobs.js` with 7 kinds, or add a Tender? | **Add a Tender to the existing 8 jobs**: one row and one behaviour. Nothing is replaced |
| Merge which duplicates? | **None are deleted.** Jobs are already merged. The six `bruiser_armor` bosses are authored characters and stay; their problem is that they look alike from above, and that belongs to CX-015 (silhouette), not to a merge |

## CX-032 Mining

| Question | Answer |
|---|---|
| Which file is the plan of record for the grid and the rover? | **CX-127 and CX-128.** CX-032 keeps only what they lack. The fuel model is CX-128's |

## CX-034 Transport and raids

| Question | Answer |
|---|---|
| Physical courier drones, or the shipped shuttle? | **Upgrade the shipped shuttle in place.** No new lane entity, traffic or save shape in this plan |
| Per-trip interception, or the shipped guard check? | **The shipped:** the 180 s belt check of guard against pressure |
| May it add a playable raid at your asteroid? | **Not in this plan.** A playable raid is a new arena recipe and a new plan, and it does not start until the Swarm route is finished. The raid stays an off-screen event; give it a visible aftermath at the site when the player next arrives (scorch, the missing stock) |

## CX-040 Refining

| Question | Answer |
|---|---|
| What is "Industry 3"? | The third industry row of the shipped tree, `tech_deep_core_mining`. Adjacency follows the live rules |
| The plan's ratios or the live ones? | **The live:** 3.25× to smelt, 1.81× to alloy. Restate the plan's targets as value per hour |

## CX-046 Line classes

| Question | Answer |
|---|---|
| Which ladder? | **The code's:** 8 classes, absolute thresholds, class 2 at 2,000 t |
| Which technique table? | **The shipped names and grants.** The plan's table is void; write the real table into the receipt from the code |
| Count mass × distance, or mass once at release? | **Mass once at release.** No save changes |

## CX-052 The powers' look

| Question | Answer |
|---|---|
| Is anything left besides the V2 decision? | No. The four gaps are closed and measured. What remains is the V2 decision and one fresh acceptance pass |
| Reconcile the Pro branch's pool with master's critical tier? | **Master's critical tier is canon.** Do nothing. If the branch is ever fetched it is reviewed as a pull request like any other |
