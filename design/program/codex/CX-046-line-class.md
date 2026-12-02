# CX-046: Line Class. Tonnes moved in either door raise one shared rank that unlocks Line techniques

**Director's note · 2026-12-02:** the `LEAD-QUESTION`s in this plan are settled in `LEAD-ANSWERS.md`. Where an answer changes a target or a table here, the answer wins.

Chunk: F · Wave 4 · Owners: grep `lineClass`, `tonnesMoved`; the Line systems; and the save

## The rule (01 §5)
"Line Class is shared. Tonnes moved in either door count."

## The lead's call
- Line Class runs from 1 to 10. The tonnes moved (towed, swung or thrown, mass × distance in WU-tonnes, normalised)
  needed for each class follow a doubling curve: class 2 at about 30 min of Rigger-style play, class 10 at about 40 h.
- **Each class unlocks a technique, not a stat:**

| Class | Technique |
|---|---|
| 2 | release flick (a tangent bonus on a precise release) |
| 3 | reel-in brake |
| 4 | the Magnet head offerable (CX-029) |
| 5 | swing-boost (pump the swing with timed thrust) |
| 6 | the Coupler offerable |
| 7 | the cable whip (a slack Line snaps like a whip and damages) |
| 8 | the Chain head |
| 9 | a second Line in Adventure |
| 10 | "the hummingbird's halo", a cosmetic orbit ribbon in your colour |

## Build
1. A tonnes-moved counter in the sim (deterministic, both doors), saved.
2. The techniques, each a small, tested Line behaviour gated by class.
3. **The UI:**
   - the class and its progress show on the Line's HUD element as a thin progress line;
   - a level-up is a crossfade line, `Line Class {n}: {technique}` (CX-056 style).

## Targets
| Target | Measure |
|---|---|
| The Rigger persona reaches class 2 in 25-40 min of play | the bot |
| Each technique has a passing test, and is unreachable below its class | `node --test` |

## Don'ts
- No class that only adds stats. The rope never refuses at any class (R12).

## Grounding (DeepSeek, 2026-12-01 night)

**Owners, exact**
- Data ladder: `src/data/lineProgression.js` — `LINE_CLASSES` :5-15 (1-8), `LINE_CLASS_BUDGET_MULT` :20, `lineClassBudgetMultiplier` :22-25, `lineClassForTonnage` :203-210, `lineClassForIndex` :212, `defaultLineProgression` :240-252 (`tonnageLoggedT`, `classIndex`, `grantedClassSteps`, `trialClassSteps`), `normalizeLineProgression` :254-270. The player-facing names/holds/moves are `LINE_CLASS_NAMES` :31-41.
- Counter and level-up: `src/systems/lineProgression.js` — `_onLineEnd` :147-159 (`bag.tonnageLoggedT += this._heldMassT`), `_recomputeClass` :161-180 (emits `line:classChanged` :169), `update` :182-199. Registered in `src/runtime/authoritativeSystemManifest.js:139` and `src/runtime/nodeSystemFactoryTable.js:268,594`; saved at `src/save/saveSystem.js:1128,1361,7628`.
- The level-up moment: `src/ui/lineClassMoment.js` — `lineClassMomentLines` :16-27, `createLineClassMoment` :29-45 (discovery plate for 4 s, `sfx_achievement_fanfare`). Wired in `src/ui/uiRoot.js:181,811`.
- Budget application: `src/core/constraints/masslineController.js:293-312` `scaleMasslineDefForClass` (maxTension, maxYank, maxImpulse, reel speeds, reach), with a second private copy of the multiplier at :311. The render profile reads the class ceiling at `src/render/lineVisualProfile.js:58`.
- Techniques are Line heads, not class unlocks: `src/systems/lineHeads.js` (coupler train :56-62, barb drag :64-70, breaker split, hush, clamp, seal, sympathy), data `src/data/lineProgression.js:44-75` (`LINE_HEADS`), meta unlocks :118-126.

**What already exists**
- The tonnes moved counter is real and saved, both doors, and survives migration (`tonnageLoggedT`, schemaVersion 1).
- A class-up is already an authored event: three plate lines (class, hold, move) plus fanfare, via `lineClassMoment`. The plan's "crossfade line" is the only missing presentation.
- Class scales the rope's physical budget through `scaleMasslineDefForClass`; it is not stat-only. Class I is bit-identical to the old envelope by design.
- The rope never refuses: `src/systems/lineProgression.js:184-196` explicitly deletes over-class heat/snap; `masslineController` still has its own violent-yank break (that is R12's allowed overload, not a mass refusal).

**Current numbers**
- There are **8** classes, not 10. Unlock tonnages: 0, 2,000, 15,000, 80,000, 400,000, 1,500,000, 6,000,000, 10,000,000 t. Ratios are 7.5x, 5.3x, 5.3x, 5x, 3.75x, 4x, 1.67x — not a doubling curve.
- Full-control ceilings: 20, 100, 400, 2,000, 10,000, 40,000, 100,000, 1,000,000 t. Budget multipliers: 1, 1.35, 1.8, 2.4, 3.2, 4.3, 5.8, 8.
- Tonnage logged per release is the held body's mass once (`_onLineEnd`), not mass x distance and not normalised per WU. A 70 t Bruiser adds 70 t; the 2,000 t class II threshold is about 29 Bruiser releases (or 125 Wasp/16 t releases).
- Existing moves by class name: II Cord = throw, III Cable = whip, IV Hawser = anchor, V Chain = drag, VI Girder = tear, VII Span = orbit, VIII the Line = sling a moonlet. Two lines are not a class: `head_multi_latch` (Verge Relic, authored victory) gives `maxLines = 2` (`lineProgression.js:198`).
- The HUD has no class progress line today; only the 4 s level-up plate.

**Contradictions**
- LEAD-QUESTION: class count and ladder shape. Plan: 1-10, doubling, class 2 at ~30 min, class 10 at ~40 h. Code: 1-8, absolute thresholds 2k to 10M t, class 2 at 2,000 t. Which curve is canon? Every downstream target (the 25-40 min Rigger target) is measured against the live 2,000 t threshold, not a doubling curve.
- LEAD-QUESTION: the plan's technique table collides with the shipped class names: whip is class III in code but class 7 in the plan; throw is class II in code but "release flick" in the plan; the Magnet head is a Pitborn purchase (`head_magnet`, 58,000 cr) not a class-4 grant; Coupler is a Meridian head plus a waves-5 meta unlock, not class 6; the Chain head is a line head name (class 8 in the plan) while code's class V move is called "Drag"; the second Line is a Relic head, not class 9; the orbit ribbon is the plan's class 10 but the shipped ribbon is unconditional.
- LEAD-QUESTION: the plan says "tonnes moved (towed, swung or thrown, mass x distance in WU-tonnes, normalised)". Code counts mass once at release. Moving to mass x distance changes every existing save's progress and the class 2 timing. Does the lead want the unit changed, or the counter kept and the curve retuned?
- The plan says "each class unlocks a technique, not a stat" and "no class that only adds stats", but the shipped budget multiplier is exactly a stat (tension/reel/reach). The shipped techniques are names on the class plate, not gates. Both sides are live; state which is the target model.

**Risks and order**
- Changing `tonnageLoggedT`'s unit or threshold curve needs a save migration: `normalizeLineProgression` only clamps, it does not convert old tonnage. A unit change without a conversion silently resets or inflates every save.
- `src/core/constraints/masslineController.js` duplicates the class multiplier (:311) instead of importing `src/data/lineProgression.js`. Fix the duplication before adding class-9/10 multipliers or the two tables will disagree.
- `src/systems/lineProgression.js`, `src/systems/tetherGameplay.js`, `src/systems/lineHeads.js`, `src/data/ships.js` are shared with CX-010, CX-016, CX-047 and CX-103. Land the data/UI part first; the physics gates last.
- Order: (1) settle the ladder shape and unit; (2) add the HUD progress line using the existing `line:classChanged` flow; (3) if techniques are to be class-gated, gate the existing head behaviours rather than authoring a parallel set; (4) migrate saves; (5) bot metric for class 2 timing.
