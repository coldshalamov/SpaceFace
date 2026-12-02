# CX-016: Towable hazards. Latch an Arc Coil, a gravity totem or a brazier and drag it into the fight

**Director's note · 2026-12-02:** the `LEAD-QUESTION`s in this plan are settled in `LEAD-ANSWERS.md`. Where an answer changes a target or a table here, the answer wins.

Chunk: B · Wave 4 · Owners: HAZARD-TOW-1's work (read `.devshots/director/marathon/HAZARD-TOW-1*.md`, and
`git log --grep HAZARD-TOW`), the fire brazier flag from PR #1136, and the Line systems

## The owner's idea (memory `owner-towable-hazards-totems`, 2026-11-30)
Electric, gravity, fire and shield objects you latch and tow, turning the Line into a way to carry a weapon. The Arc
Coil in the Foundry came first. It was **switched OFF for the 2026-12-01 show**, because its proof was unfinished and
nothing janky goes on stage.

## Creative call (made)
- **Contextualize:** a towable hazard is a heavy object with an aura of effect. It must be readable (what it does),
  physical (mass matters on the Line), and calm until touched (R11).
- **The four totems:**
  - **Arc Coil:** chains lightning between itself and up to 3 enemies within 160 WU every 0.8 s while moving at
    ≥ 80 WU/s. Moving it is the trigger.
  - **Gravity totem:** a small well (CX-014 kernel) within 140 WU, which drags enemies into a clump behind you as you
    tow it.
  - **Brazier:** sets fire (#1136 statuses) to whatever it touches, and leaves a burning wake on the deck.
  - **Shield pylon:** a directional shield sheet facing away from your ship along the Line, which blocks shots from
    behind the tow.
- **Amplified:** totems combine. Tow a coil through a brazier's wake and the lightning ignites the burning targets
  (fire plus shock = a "short" explosion, using #1136's status combinations).
- **Anchor:** Bulletstorm's leash pulling explosive barrels, and Half-Life 2's gravity gun carrying a saw blade. The
  hazard is the ammunition.

## Build
1. **Finish the Arc Coil** to the bar HAZARD-TOW-1 set:
   - frames that show the chain arcs landing on hulls with light;
   - the coil readable as "electric" at rest (exposed coils, a blue work-light).
   Then switch it on in the Foundry. Add the gravity totem, the brazier (behind its existing flag) and the shield
   pylon, one commit each.
2. **Physics:** every totem has real mass, from 3 to 8 tonnes, so the Line's mass law applies (CX-010). A Hitch orbits
   a coil, and an Atlas drags it.
3. **Calm:** an untouched totem is inert. Effects trigger only from motion or a player latch.
4. **Placement:** 1-2 totems per Swarm arena from round 4 on (CX-020's twists), and at least 1 in an Adventure combat
   site.

## Targets
| Target | Measure |
|---|---|
| A towed coil at ≥ 80 WU/s chains to 3 Wasps in range, and each takes damage within 0.8 s | a sim test |
| An untowed coil never damages anything in 10 min of bot play | the bot |
| Combination: shock on a burning target triggers the "short" with ≥ 1 extra kill in a scripted test | a sim test |
| A 12-frame filmstrip per totem in use, where the effect lands on hulls | the frames |

## Don'ts
- No rings. Lightning and arcs are force made visible (light on surfaces), not sprites.
- Do not switch a totem on in a default arena until its filmstrip has been reviewed (its receipt must show it).

## Grounding (DeepSeek, 2026-12-01 night)

**Owners, exact**
- Data rows: `src/data/hazardTotems.js` — the switch `HAZARD_TOTEMS_DEFAULT_ON = false` :21, `hazardTotemsEnabled` :24-33, tag :35, `ARC_COIL` :58-137, `FIRE_BRAZIER` :140-168, `HAZARD_TOTEM_KINDS` :170, `FOUNDRY_HAZARD_SPOTS` :180-188 (three arc spots + one fire spot).
- The generic owner: `src/systems/hazardTotems.js` (659 lines) — `createHazardTotemDirector`, target filter `hazardTargetCandidates` :173, arc mode/hum :313-427, fire wake/targeting :427-500, tick :612. Hosted by `src/systems/survivalArena.js` on its installed hook (receipt lists the three hunks).
- Render: `src/render/vfx/hazardArcVfx.js` (744 lines; `buildArcCoilVisual` :93, `buildHazardTotemVisual` :351-377, `updateFireBrazierVisuals` :697, diagnostics :737), `src/render/vfx/hazardFireVfx.js` (169 lines; `buildFireBrazierVisual` :58, wake subscription :105, `updateFireBrazierVisuals` :137). Effects lab supports both (`src/render/statusLab.js:34-35,232-238`).
- The two existing status visuals: `src/render/vfx/statusMatterVfx.js` (`StatusMatterVfx`, `writeIonizedArcPoints`) and `src/render/statusAttachedVfx.js` (`collectStatusAttachedVictims`, `matterKindForStatusId`).
- FIRE's status route: `src/data/combatDefs.js:257` (`status_burning`, 120 ticks) and `src/combat/statuses.js` (burning propagation :49-60, :84-153; sustained burn :214-244).
- The existing "shield pylon" is a different system: `src/systems/shieldPylons.js` (686 lines) deploys a two-endpoint panel pair with one energy pool (`src/data/shieldPylons.js`, `src/combat/pylonShieldQuery.js`); it is not a towable totem.
- The receipt is `.devshots/director/marathon/HAZARD-TOW-1.RECEIPT.md` (291 lines; the open items are listed at the end).

**What already exists**
- The Arc Coil is finished and committed behind the flag (`a31dd2babc` sim/data, `e0ee779799` render, plus the "continue #2" commits `a0e703eda3` … `09323f358a`). It is real mass on the Line, latches, tows, chains, has a hum (`sfx_hazard_coil_hum`), a teaching card, and a 14/14 test set (`test/hazard-tow-1.test.mjs`, `test/hazard-totem-hum.test.mjs`).
- The Fire Brazier is also built, not merely flagged: data row, sim wake sampling/ignition, render module, Foundry placement, status-lab entry and `test/pro-status-d7.test.mjs` / `test/pro-status-d8.test.mjs`.
- The renderer/status chain needed for "shock on burning" exists (`status_ionized`, `status_burning`, shared `PROC_COSTS` lineage budget), but no fire+shock interaction is authored: every status row in `src/data/combatDefs.js` has `interactions: []`.
- The shield-pylon visual/audio vocabulary exists in a different system, and `src/audio/combatVerbCues.js:139-152` already names its beats.

**Current numbers**
- Arc Coil: mass 62 t, radius 24, indestructible hull 100,000, dormant reach 120 WU / 1.2 s / 1 target, charged reach 280 WU / 0.5 s / up to 6 in-ring strikes + 2 paid hops (receipt "Continue #2"), damage 30 dormant / 110 charged, shove 26/46 WU/s, boss share 35%.
- Fire Brazier: mass = Hitch mass x 1.5 = **27 t** (`hazardTotems.js:147`), dormant reach 90 WU / 120 ticks, charged wake 40 WU / 6-tick samples / 15 points / 90-tick life / 30-tick per-target cooldown.
- Foundry placement is four bodies from round 1 (three arc, one fire), not "1-2 per arena from round 4". No other arena has a hazard spot.
- The player's Swarm starter is a Hornet at 36 t; Hitch is 18 t; Atlas 200 t. So the coil is 1.7x the Swarm starter and 3.4x the Hitch.

**Contradictions**
- LEAD-QUESTION: the plan says "calm until touched (R11)", "an untouched totem is inert", and its target is "an untowed coil never damages anything in 10 min of bot play". The shipped Arc Coil deliberately zaps one hostile within 120 WU every 1.2 s while dormant (a trap and a landmark), and `HAZARD-TOW-1` treats that as the bar. These are opposite behaviours. Which is canon?
- LEAD-QUESTION: the plan's Arc Coil trigger is "moving at ≥ 80 WU/s", reach 160 WU, 0.8 s, up to 3 enemies. The shipped trigger is "latched" (plus 2 s afterglow), reach 280 WU, 0.5 s, 6 strikes + 2 hops. Speed is not read at all. The plan's target ("towed coil at ≥80 WU/s chains to 3 Wasps, each takes damage within 0.8 s") cannot be scored against the shipped cadence without deciding which trigger wins.
- LEAD-QUESTION: mass. The plan says "real mass, from 3 to 8 tonnes". The shipped coil is 62 t and the brazier 27 t, both chosen so the Line's mass law is felt against 18-36 t player hulls. 3-8 t would make every totem a light trailer and invert the "Atlas drags it / Hitch orbits it" sentence.
- The plan says "brazier (behind its existing flag)" as if unbuilt; it is built. The plan says "shield pylon" as a totem; the shipped `shieldPylons` system is a deployed two-endpoint panel the player places, with its own fitting, energy pool and denial copy — not a towable body. Building a towable shield totem would be a second shield system unless it is authored as another `HAZARD_TOTEM_KINDS` row using the same query.
- The plan's "combination: shock on burning triggers the 'short' with ≥1 extra kill" has no status-interaction machinery behind it; all status `interactions` arrays are empty. This is new combat behaviour, not a data row.
- The plan's "switch it on in the Foundry" conflicts with `HAZARD-TOW-1`'s own closing call: "close, but not flip-ready on the bar as written" (the ON playable route and the mayhem look were open). The flag is still OFF at HEAD.

**Risks and order**
- The switch is one constant but the whole feature is one flag: turning it ON changes the Foundry's round-1 entity set, rng draw and id order. `test/hazard-tow-1.test.mjs:87` and the flag-OFF identity hashes depend on it.
- `src/systems/hazardTotems.js` is the shared host for later kinds; add gravity/shield as rows + effect functions there, not as new systems (the header says this explicitly). Do not add a second `survivalArena` hook.
- Fire+shock must go through `src/combat/statuses.js` interactions and the shared lineage/proc budget, not a bespoke damage path; `test/pro-status-d5.test.mjs` already pins ionized/burning behaviour and will collide.
- `src/render/vfx/hazardArcVfx.js` already wraps the visual factory and prewarms every material behind the veil; new kinds must join that prewarm or `programsOnGlass` goes red.
- Order: (1) settle dormant-inert vs dormant-trap; (2) settle the speed trigger; (3) add the gravity/shield rows on the existing owner; (4) author fire+shock interaction in combat statuses; (5) only then flip the default, with an ON playable route and a fresh filmstrip.
