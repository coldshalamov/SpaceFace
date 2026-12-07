# W2-ARC-LINE: the Arc Caster sold in Swarm fires lightning, and every hull can fit a Line head

Seat: Claude builder (SIM lane, the only sim writer while it runs). The design call is made below; build exactly it. Commit by exact paths when your checks pass. Do not push.

**Changes.** Two things the player can buy today do nothing. Both are fixed by wiring them into the systems that already exist.
1. **The Arc Caster** (`wpn_arc_caster`) is sold on Swarm floors from round 2 (`src/data/swarmFloor.js:158`, `:192`). Firing it plays the muzzle event and launches nothing: `launchEmergent` in `src/systems/emergentPrimitives.js` has no `'arc_caster'` case and returns `false` (`src/systems/weapons.js:1698` ignores the result). After this change it fires a bolt. A hit hurts the hull, then jumps to two more hulls in the pack, with the same arc flash and crackle the Conductive Primer's arcs already draw.
2. **Line heads** (`LINE_HEAD_MODULES`, `src/data/lineProgression.js:111-115`) are `size: 'M'` utility modules. Every starter hull has `utility: ['S']` (`src/data/ships.js:59, 84, 111, 138`), and the fit rule is `SIZE_RANK[slot.size] >= SIZE_RANK[def.size]` (`src/systems/ships.js:693`). So a new pilot can buy a 14,000 cr head and fit it nowhere. After this change Line heads are `size: 'S'`: the rope's tip is a core verb and every hull carries a rope.

**Number.**

| What | Today | After |
|---|---|---|
| Arc Caster shots that launch anything | 0 | every shot |
| Chain walkers in `emergentPrimitives.js` | 1 (primer only) | 1 (shared by primer and Arc Caster) |
| Starter hulls that can fit a Line head | 0 of 4 | 4 of 4 |

**Budget:** 90 minutes.

## Build (the design call)

### 1. One chain walker, not two
- Generalise `arcFrom(state, source, sys, parent, visited)` (around line 742) to take a chain spec: `{ depth, range, damage, impulse, heat, provenance, accept }`.
  - `accept(candidate)` is the target filter.
  - The Conductive Primer passes exactly today's values: depth `EMERGENT_LIMITS.arcDepth`, range `T.arcRange`, damage 4, impulse `T.arcImpulse`, heat `T.arcHeat`, provenance `'conductive_arc'`, and accept = `conductivity >= 0.35`.
  - The primer's behaviour must stay bit-identical.
- The Arc Caster's spec:
  - depth = `def.emergentChain.count` (2), range = `def.emergentChain.range` (80);
  - damage on jump n (n = 1, 2) = `def.dmg × 0.75^n`, impulse = `def.impulsePerHit`, heat 0, provenance `'arc_caster'`;
  - accept: a live ship (`type === 'ship'`, `alive !== false`) that is neither the shooter nor on the shooter's team, so it jumps "in the pack" and never back to the player's wing.
- Tie-break among equal distances by entity id, so the walk is deterministic.
- Keep the lineage and `trySpawnDescendant` budget exactly as the primer uses it when a lineage is passed. The Arc Caster passes a lineage compiled from its own def (`compileEmergentAttack(def)`), so the proc budget caps it the same way.

### 2. Launch and hit
- `launchEmergent`: add `if (kind === 'arc_caster') { launchBolt(state, owner, aim, 'arc_caster', def.projSpeed || 360, (def.range || 220) / (def.projSpeed || 360), 1, def.id); cue(state, 'sfx_emergent_crackle', owner.pos.x, owner.pos.z, 10); return true; }`.
  - Its life is range ÷ speed, so the bolt dies at its range.
- `onHit` gets an `'arc_caster'` branch:
  1. `hurt(sys, state, target, def.dmg, 'emp', slot.ownerId)`;
  2. `give(state, target, ...)` with `def.impulsePerHit` along the bolt's direction;
  3. the flash at the hit;
  4. then the chain walker from the target, with the spec above.
  - Read `def` via the slot's `weaponId` (the module already maps defs by id).
- Guard it with the same `world.arcLock` that the primer path uses, so an arc hit never re-triggers a primer arc inside the same walk.

### 3. Line heads fit an S slot
- `LINE_HEAD_MODULES` gets `size: 'S'`.
- Confirm that a hull with two utility slots cannot fit two Line heads: one rope, one tip.
  - If `src/systems/ships.js` (`derived.lineHeadId`, around line 249) already resolves to one head, say so in the receipt and add a test.
  - If two can be fitted, the fit check must refuse a second module whose `mods.lineHeadId` is set, with the same denial shape the fit rule uses for a size mismatch.
- Save compatibility: a save that has a head fitted in an M slot still loads and still fits (S fits M). No migration is needed. Add one test that loads such a fit.

### 4. Not changed
- Prices, unlock gates, the Swarm floor rotation, and any other emergent primitive.

### Files
- `src/systems/emergentPrimitives.js`
- `src/data/lineProgression.js`
- `src/systems/ships.js`, only if the one-head rule needs it
- New test `test/w2-arc-line.test.mjs`
- Existing tests that pin the old size or the missing launch, rewritten with "W-2 2026-12-06" in each message

## Checks
- Run tests ONLY through the watchdog, from the repo root: `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <at most 8 test files>`.
  - Never run `test/ui-gamepad-slider-select-nav.test.mjs` or `test/clock-two-lanes.test.mjs`.
  - Run your new test, every test that imports `emergentPrimitives.js` or names `wpn_arc_caster`, `conductive_primer` or `LINE_HEAD_MODULES` (`git grep -l` them; batches of 8), and the fitting tests.
  - Attribute every red: if it also fails with your files swapped back to HEAD, it is pre-existing.
- `new test` assertions:
  - one Arc Caster shot launches one bolt;
  - a hit damages the target by 8, then exactly two more enemy hulls within 80 WU, nearest first, by 6 and 4.5, and never a wing-mate or the player;
  - the primer's arc walk is unchanged (same targets, impulses and damage as HEAD on a fixed scene);
  - a Line head fits each of the four starter hulls;
  - a second head is refused.
- `npm run -s check:sim` must still end with final sha256 `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e`.
  - The golden flight buys neither item. If it moves, that is a bug in your change.
  - Do not run behaviour-lock; the lead runs it and re-records any Swarm replay that bought an Arc Caster.
- `node --check` every changed file.
- `git status --short` shows only your files changed by you. Other agents edit other files in this shared checkout: never touch, stage, stash or restore them.

## Rules
- Edit only the files named.
- No game boots, browsers, stills or captures.
- Never stash, reset, restore, rebase or amend; stage exact paths only.
- Commit message ends with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Receipt: what the player now gets, the files, the commit hash, the test results with every red attributed, and anything left.
