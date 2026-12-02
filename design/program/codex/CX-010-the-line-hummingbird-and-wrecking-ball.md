# CX-010: The Line. A light ship is a hummingbird, a heavy ship is a wrecking ball, and the player feels which one they are

Chunk: B · Wave 3 · Conflicts: CX-047 (hulls) on mass tables, so run CX-047 after this. Owner: the tether systems
(`src/systems/tetherGameplay.js`, and grep `tether`, `line`, `latch`, `reel` in `src/systems` and `src/core`).

## The owner's words (01 §9)
"when you're small the tether makes you swing around THEM like a little misquito or hummingbird they can't hit, while
maybe later you decide to play a huge ship that's way heavier, now the tether plays differently, now when you tether
something and pull, YOU PULL THEM, now they're out of control swinging behind you and you're towing them dashing them on
the rocks around you dragging them."

Law 1: mass decides who moves. The rope never refuses (R12).

## Creative call (made)
- **Contextualize:** physically the Line already conserves momentum. What is missing is the player *feeling* the mass
  ratio before and during the swing.
- **Approaches considered:**
  - (A) numbers on the HUD;
  - (B) the rope's look (thickness, sag, tension glow) encodes the ratio;
  - (C) sound: creak pitch;
  - (D) the camera leans toward the heavier body;
  - (E) the reticle shows the swing arc you are about to get.
- **Chosen:** B+C+E. The Line's tension is visible and audible, and before you latch the cursor previews who will
  orbit whom.
- **Amplified:** at a 4:1 mass ratio or beyond, the lighter body leaves a **speed ribbon** along its orbit. The
  hummingbird literally draws circles of light around the heavy, and the wrecking-ball tow throws sparks where the
  towed body scrapes rock.
- **Anchor:** Just Cause 3/4's grapple tether. The player reads at a glance whether they will be pulled or will pull,
  and that is why reeling feels good.

## Build
1. **A mass-ratio preview.** While aiming the Line (RMB/F held or hovering), the target shows a short arc glyph:
   - "you orbit it" (an arc around the target) when the target is at least 1.5× your mass;
   - "it swings behind you" (an arc behind your ship) when the target is at most 0.67×;
   - "tug-of-war" (a straight double chevron) between those.

   The glyph is drawn on the ground/deck plane, thin, with no ring (an arc of ≤ 120°, never a closed circle).
2. **Visible tension:**
   - the Line's core brightness and width scale with tension (0 → slack sag, max → taut, bright);
   - at 90% of its break or limit tension it vibrates (a 2-3 px lateral wobble at 30 Hz, presentation only).
3. **Audible tension:** a rope creak whose pitch rises with tension. A distinct **twang** on release, louder the faster
   the release.
4. **Release timing:** releasing at the tangent of the swing flings the lighter body along the tangent with its full
   velocity. Show a 150 ms tangent streak on release. The bot metric "throws that hit something within 2 s" must
   rise.
5. **The orbit ribbon** (amplified): a ribbon on the lighter body when the mass ratio is ≥ 4 and its angular velocity
   is ≥ 2 rad/s, fading over 0.6 s. One draw per ribbon, pooled.

## Targets
| Target | Measure |
|---|---|
| The CX-007 Rigger on a light hull (Hitch) latched to a ≥ 4× body reaches ≥ 2.5 rad/s orbital speed within 1.5 s | `metrics.json` hummingbird |
| A Rigger on a heavy hull (Atlas) towing ≥ 3 lighter bodies: ≥ 1 room kill per minute by dashing them into rock | the bot |
| The ten-second test is ≥ 85% for the Rigger in rounds 1-5 (up from the baseline you record) | the bot |
| Frames: a 12-frame filmstrip of a hummingbird orbit and of a wrecking tow. Each reads at a glance who is heavier. | the frames |

## Don'ts
- No rings (the preview arc is open). Never refuse a latch (R12). Never clamp the given momentum.
- Effects off must leave the bodies moving exactly the same (effects are presentation).

## Grounding (DeepSeek, 2026-12-01 night)

**Owners, exact**
- The Line's sim owner is `src/systems/tetherGameplay.js` (4,897 lines): latch/throw arbitration at :562-760, helper wiring :738-760; the physical solver and its visual tension read are `src/core/constraints/masslineController.js` (`tensionRatio` :110, slip/overload :149-156, `tensionFraction` and cable visual :241-276). Throw release, tangent and its receipt live in `src/systems/masslineThrow.js` (latch/:SNAP dials :24-50, tangent release :833). Control law/cadence: `src/systems/masslineControlLaw.js` (`tetherPairKinematics` :47-60, orbit intent :70-104, release classification :139-143).
- HUD preview/words: `src/ui/masslineHud.js` (`MASS_ANCHOR_RATIO = 3` :586, `resolveMassInterpretation` :587, `latchCouplingRead` :612, F4 bridle read :667-680) and `src/ui/lineRelation.js` (`LINE_RELATION_ANCHOR_RATIO = 3` :14, `lineRelationWord` :52-60, `lineHandlingAdvice` :41-49). The mass-share band thresholds and the latch's heft read are `src/render/vfx/latchHeftRead.js` (`LATCH_HEFT_BANDS` :31-35, `latchHeftShare` :80, `latchHeftPlan` :106-137).
- The ribbon already exists: `src/render/masslineSwingTrace.js` (`MASSLINE_SWING_TRACE_CAPACITY = 96`, `..._LIFE_S = 1.35`, `..._MIN_TANGENTIAL = 12`, :13-17; `paintSwingTraceRelease` :45+). Release ring/shape: `src/render/masslineReleaseArc.js`; cable surface: `src/render/masslineCableSurface.js`; latch rim: `src/render/masslineLatchRim.js`.
- Audio already has the creak and twang: recipes `sfx_tether_strain_creak` (`src/data/audioRecipes.js:1995`) and `sfx_tether_twang` (:2012), wired through `src/audio/masslineInstrument.js:26` (`strain`), `src/audio/combatVerbCues.js:58` (`throwRelease`) and `src/audio/audioSystem.js:464` (0.65 s cooldown, priority 0.88).
- The Rigger persona is real: `src/testing/bots/personas.js:37-48` (`ropeUse: 0.95`), resolved through `src/testing/bots/runner.js`; the bot reads live tether/throw state at `src/testing/bots/pilotBot.js:185-193, 503-570`.

**What already exists**
- Physics mass law is already correct (R12): `src/systems/lineProgression.js:184-196` says over-class strain/snap is deleted; `masslineController` couples reduced mass and lets the lighter body move.
- The player already gets the mass ratio in words: TOW/TUG/ANCHOR on the HUD (`lineRelation.js`) and MASS n · HEAVY HAUL / the F4 bridle fraction (`masslineHud.js`), plus a mass-share latch read with four bands and a sized ring (`latchHeftRead.js`).
- Cable width/brightness already scale with tension (`masslineController.js:273-276`), and the swing ribbon already traces the lighter body's arc (`masslineSwingTrace.js`), including a release-grade colour.
- Tangent release already exists and is graded (`masslineThrow.js` + `masslineReleaseArc.js`); there is no free release energy (`SLING_RELEASE_SPEED_FRACTION = 0`, :48).
- Audio twin exists for both creak and twang; the creak's pitch is not proven to be tension-driven (the recipe is a fixed strain cue).

**Current numbers**
- Hull masses (`src/data/ships.js`): Hitch 18 (:49), Atlas 200 (:275). Hitch:Atlas = 11.1:1, already past the plan's 4:1 "amplified" bar. Enemy masses (`src/data/enemies.js`): Wasp 16 (:34), Lancer 24 (:55), Dart 20 (:81), Bruiser 70 (:108), Raider 32 (:185), Jackal 58 (:282). Hitch:Bruiser = 3.9:1; Hitch:Raider = 1.8:1.
- Live relation thresholds are 3.0x, not the plan's 1.5x / 0.67x: `lineRelation.js:14` and `masslineHud.js:586` both use 3. The live words are TOW (target ≤ self), TUG (<3x), ANCHOR (≥3x).
- Ribbon life is 1.35 s and it starts below 12 WU/s tangential; the plan asks 0.6 s fading at ≥2 rad/s and a ≥4:1 gate. The ribbon is not mass-gated today.
- Bot metrics that exist: `tenSecondTestPercent` and `roomKillShare` (`scripts/converge/metrics.mjs:10-27`). There is no `hummingbird` metric id; `metrics.mjs` has no orbital-speed or throw-hit field.
- Audio cooldown for the strain creak is 0.65 s (`audioSystem.js:464`), so a pitch-per-tension creak cannot retrigger faster than that without a new continuous voice.

**Contradictions**
- LEAD-QUESTION: the plan's preview thresholds (1.5x / 0.67x) contradict the shipped 3.0x relation used by both HUD files and by `latchHeftRead`'s bands. Which wins? If 1.5x wins, TOW/TUG/ANCHOR copy and the bridle fraction change meaning for every existing player.
- LEAD-QUESTION: the plan calls the ribbon "the orbit ribbon" and asks for one draw per ribbon, pooled, at ≥4:1. The live `masslineSwingTrace` is a general swing trail with a 96-point ring, 1.35 s life, and a release-grade paint. Is this the same ribbon extended, or a second ribbon? AGENTS.md says prefer one system; a second ribbon would duplicate draws and life-cycle.
- The plan says "no rings" but the shipped latch read deliberately draws a ring sized by mass share (`latchHeftRead.js:126-135`). The plan's ban is aimed at the preview; the latch ring is a different moment. State which is meant.
- CX-047 also edits hull mass tables (`src/data/ships.js`); this plan's target numbers depend on those masses. Running CX-047 after, as the plan says, will move this plan's ratios.
- The plan's "throws that hit something within 2 s" metric does not exist in the bot/metrics code; only `roomKillShare` approximates it.

**Risks and order**
- `src/systems/tetherGameplay.js` is a 4,897-line shared owner and the highest collision risk (CX-016, CX-046, CX-103 all touch Line behaviour). Land presentation-only work (HUD glyph, ribbon gate, audio) before sim changes; they cannot move bodies.
- The preview glyph belongs with the existing HUD/bracket code, not a new render layer. Reuse `masslineHud`'s bracket placement (`placeBracketWords` :296) and `subjectHullScreenRect` :455 rather than adding a second screen-space system.
- The ≥2.5 rad/s target needs a measurement first: add the hummingbird field to `scripts/converge/metrics.mjs` and the bot log before tuning. Without it the target cannot be scored.
- Order: (1) decide 1.5x vs 3.0x; (2) extend `masslineSwingTrace` with the mass gate and colour; (3) tension-driven creak voice; (4) preview arc; (5) metric and bot tuning.
