# AST-R6-wave2-check · READ-ONLY adversarial check of the director's wave-2 plan

Read-only. Change no tracked file. Write your verdicts to RECEIPT.md.
Budget: 60 minutes
Changes: none (read-only review)
Number: none

## Who is asking

The Claude director, after reading your R1-R5 receipts and 18 Claude reviewers (.devshots/review-1213/digest.md — read its
SUMMARY/MISSED lines for LEAN, PERF and LANDED). Wave 1 is building now (fh2-jobs.json assignments player-build, free-run (your
AST-X1), load (your AST-X2), fair-start, foundry-works, read-the-enemy, title-and-run-over, front-door, replay-floors). Below is
wave 2. **Attack it.** For each job: is the design call technically right for this codebase at HEAD? Is a prerequisite missing?
Do two jobs write the same file (list collisions)? Is the order wrong? Is anything here a GPT-ism (a proxy, a second system, a
switch, a measurement job dressed as construction)? What would you cut? Be concrete: file:line. Then give the corrected order as
a list of parallel lanes (max 6 writers at once on this laptop; replay-moving jobs land one at a time).

## Wave 2 (proposed)

- **W2-system-table [astra]** src/sim/schedule.js becomes the only place a system is declared (module, phase, worker-safe flag);
  nodeSystemFactoryTable.js becomes a loop over it; delete dead src/core/registry.js (zero code importers at HEAD) after moving the
  ~20 check scripts that load it (check-massline2, check-sg06-live-registry, ...) onto the worker composition.
- **W2-one-brain [astra]** ai/core is the only brain: pack pilot moves into ai/core, counterplay becomes doctrine rows, fold the five
  perception and five steering paths, move combatDoctrine's 27 importers, delete stack.js/combatDoctrine.js/maneuver.js/enemyMind/
  counterplay. Target tacticalAI 2.6 -> 1.2 ms/tick in the Adventure bench. Replaces open traffic-brain (28/28b) — your R1 said
  28/28b are backwards; say what order is right.
- **W2-rest-law [astra]** Bodies settle and sleep (today they never settle); one rest rule in the physics owner; sleeping bodies
  cost nothing until touched; physics 2.6 -> 1.6 ms. Prerequisite for destruction.
- **W2-destruction [astra builds sim, opus builds look]** Your R1 §3: hullFracture.js sole allocator of 32 consequential pieces,
  reserved at encounter admission, all-or-primary admission, pay on the impact tick, honest momentum, socket transfer of the rope,
  cosmetics instanced with no sim cost. First content: Wasp/Lancer hulls break along authored seams into 2 ropeable pieces (the
  thing that tried to kill you becomes ammunition), Foundry slabs/columns crack then break, volatile tanks chain (the Domino perk).
  Tell before the break: bend, seam glow, groan. Question: can the seams come from the parts library (ships are assembled from
  parts in src/render/partsLibrary.js) instead of new pre-cut GLBs for the first content?
- **W2-hud-chart [opus]** Register src/ui/chart/chartScreen.js (zero importers today), mount chartMinimap in hud.js, then delete
  radar.js, galaxyMap.js and the orrery chart chrome (open chart-unify parts); rebuild the flight HUD in Field Hardware: no m/s
  dial, no three percentage bars, ratchet progress, no navy ring.
- **W2-crowd-draw [astra]** One renderer path from the render table into InstanceLayer for ships, pickups and wrecks; Adventure
  draw 17.4 -> 8 ms. The lean path was deliberately deleted on 12-11 (f502c11cc98 "Keep one reliable body render"): read why; the
  plan deletes bodyArchetypes.js (0 refs) rather than reviving it. Replaces crowd-draw + retire-draw parts.
- **W2-imagery [opus]** Your R5 ranks 1-11 into the game (foundry deck tile, Helios dock trim, title door views, enemy silhouettes
  in partsLibrary, rescue rock face, press slats, starter hull trim, run-over lift, legendary perk icons, Helios sky accent, 47-A
  release panel on the embark docket), masters committed once, runtime formats per your table.
- **W2-god-deck [opus]** Swarm: the wave-0 "Ship equipment" shop (crucibleDraft.js:1880-1901) becomes the deal (3 cards: +1 Shot /
  Long Reel / a Mind card); capstones and duo cards where rope x telekinesis x ram combine (survivors-style evolutions); replay-moving.
- **W2-boss-director [opus]** restore encounter phases and Iron Maw reinforcements lost in e1d5427edb8, held by replay floors.
- **W2-lean-deletes [codex terra / ember]** flag layer (32 all-true flags, 146 reads) deleted; test labs and balance simulators out of
  src; frame loop keeps only frameTruth of six recorders; modelTruthCensus.json (2.9 MB, parsed on both threads) out of src;
  plants must declare `sectors:` (306 of 338 run everywhere at 6 Hz); four law-only rooms and the Gauntlet ruleset leave Swarm
  (room-authority parts) with a save migration.
- **W2-rope [opus]** the rope fails one way (tension snap); delete heat/energy/integrity meters. Fire totem -> induction crucible
  (no flames: ruling 00_RULINGS.md:475).
- **W2-docs [ember]** ~2,500 history docs deleted by folder in exact-path commits, keeping what scripts read; one performance page;
  rulings one ledger with owner quotes first.
- **W2-route-tests** last: one headless test walks each door's first hour; asserts no suspicion packet in the first minute.
