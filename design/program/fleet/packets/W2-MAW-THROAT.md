# W2-MAW-THROAT: the Iron Maw's open jaw is a furnace mouth in its bow, not an orange sticker over the fight

Seat: Claude builder (render lane, the only render writer while it runs). The design call is made below; build exactly it. Commit by exact paths when your checks pass. Do not push.

**Changes.** The open jaw is drawn as in-world geometry, depth-tested like every other body:
- a furnace mouth recessed into the top of the Maw's bow, open upward and forward, its inner walls glowing;
- one real warm light on the shared scene light pool, which lights the deck, the bow's own plates and anything flying into the jaw.

Deleted: the screen-facing sprite, its canvas gradient texture, the additive ground card and the player render-order lift. The jaw has no ring or torus rim. The owner's ruling (`design/overhaul/01_THE_GAME.md` §6, 2026-11-28): "Nothing draws a ring around a ship, a target, a boss". The mouth's edge is the bow's own hull, lit by the furnace.

**Number.**

| What | Today | After |
|---|---|---|
| Screen-facing cards drawn with `depthTest:false` in the jaw | 1 | 0 |
| Render-order hacks on the player's meshes | 1 | 0 |
| Real lights the jaw throws | 0 | 1 (logical light on the pool) |
| World stills that show the Maw's jaw | 0 | 1 |

**Budget:** 2 hours.

## Why (read playtest 1324, Finding 2 first: `.devshots/codex/deep-review/research/playtest-roots-1324.md`)

- `src/render/ironMawFirebox.js` draws the jaw as a 72 WU `THREE.Sprite` with a radial canvas gradient, `depthTest:false`, over everything, plus a 150 × 90 additive plane on the deck.
- At the decisive moment the tester saw ship, payload, rope, jaw and target as one opaque orange blob.
- A glow card standing in for an object is the cheap web technique the owner bans: `docs/visual-assets/VFX_TECHNIQUE_STANDARD.md` and AGENTS.md "Build it the way a game released today would".
- The old code drew the card over the hull because "a depth-tested core is hidden by the Maw's own hull". The professional answer is to cut the furnace into the bow's top deck, so the top-down camera looks down into it because it is part of the ship.

## Build (the design call)

### 1. Where it sits: sim truth for position, the model only for height

- Read the mouth with `readIronMawMouth(state)` from `src/combat/capitalBossGeometry.js`, as it is in the tree when you start.
  - W2-MAW-FEED (landed just before you) refit it: centre 58 ahead, radius 30.
  - Its near edge is exactly the hull radius: `boss.pos + forward × (centerAhead − radius)`.
- The furnace's front edge sits on that near edge, in the boss's local frame (`forwardX/Z`).
- The furnace's top sits at the boss model's deck height at the bow:
  - take the max Y of the boss visual root's local bounding box (`owner._meshes.get(boss.id)`), over the vertices within 0.25 × radius of the bow;
  - compute it once per root and cache it by root.
- Take nothing else from the model.
- If the boss root is not available yet (asset still loading), draw nothing that frame. Never fall back to a card.

### 2. The furnace, built once and parented to the boss root so it moves and turns with the hull

- **Shape:** a half-cylinder trough, axis along the boss's forward, open at the top and at the front.
  - Width (diameter): 0.9 × mouth radius.
  - Length: 0.8 × mouth radius, running back from the front edge into the bow.
  - Its rim sits 0.3 WU above the deck height, so it never z-fights.
- **Material:**
  - `MeshStandardMaterial`, `side: DoubleSide`.
  - Dark base colour (#1a0d08).
  - `emissive` driven by a vertex-colour gradient: white-yellow (#fff1c8) at the deep back wall, deep orange (#ff6a1a) at the rim and front.
  - `emissiveIntensity` = 3.0 × fade × pulse (kept).
  - Depth test and depth write ON. Ordinary opaque pass, no `renderOrder`.
- **Closed jaw:** fade → 0 leaves a dark hatch in the bow (the trough stays). It does not vanish. That reads as a closed furnace door.

### 3. One real light

- `createSceneLight(owner.scene, 'iron-maw-throat', 'point', {...})` from `src/render/nocturne/bridge.js`. It is a logical light on the shared pool; it never constructs a `THREE.Light`.
- Warm (#ff8a3a), at the centre of the furnace mouth, 6 WU above the rim, range 2.5 × mouth radius, high priority.
- Intensity = base × fade × pulse.
- It lights the deck, the bow plates and the bodies in the swallow zone ahead of the bow. That is the ground card's job, and the card is deleted.

### 4. Keep

- `ironMawFirePulse` and `ironMawFireFade`, and their tests.
- The fade timings.
- The rule that a paused world holds the fire.
- Zero allocation per frame.

### 5. Delete

- `radialTexture`, the `Sprite` core, the additive ground plane and its constants.
- `liftPlayerOverFire` and the render-order constants.
- `git grep -n "IronMawFireboxCore\|liftPlayerOverFire\|PLAYER_OVER_FIRE_ORDER\|radialTexture" -- src test` returns nothing when you finish.
- Rewrite the `test/iron-maw-firebox.test.mjs` assertions that pinned the card. Put the new rule in each message: "W-2 2026-12-06: the jaw is a depth-tested furnace in the bow plus one pool light; no card, no ring".

### 6. A look-dev view, so the lead can judge it

- **`scripts/engine/world-stills.mjs` scan.** In `scripts/engine/world-stills/host.mjs` facts, add `mawJaw`:
  - `'open'` / `'closed'` / `null` from `readIronMawMouth`;
  - the boss's distance from the player.
- **`show <id> --follow=boss`.** The stills camera frames the live capital boss instead of the player: same height and pitch as the gameplay camera, centred on the boss's mouth point. Then the lead can shoot `boss-iron-maw-*` at a tick where the scan says `mawJaw: open`.
- Only the stills tooling changes. The gameplay camera is not touched.

### 7. Not changed

- The mouth position and volume, and every sim rule. Read `readIronMawMouth`; never edit `src/combat/` or `src/systems/`.
- `src/presentation/capitalBossPresentation.js`: the caliper brackets stay the target read.
- The renderer's call site, except what the update signature needs.

### Files

- `src/render/ironMawFirebox.js`
- `src/render/renderer.js` (only the firebox call, if its arguments change)
- `test/iron-maw-firebox.test.mjs`
- `scripts/engine/world-stills.mjs`
- `scripts/engine/world-stills/host.mjs`

## Checks

- Run tests ONLY through the watchdog, from the repo root: `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <at most 8 test files>`.
  - Run `test/iron-maw-firebox.test.mjs` plus every other test that imports `ironMawFirebox.js` (`git grep -l ironMawFirebox -- test`).
  - Add assertions:
    - the furnace is a depth-tested mesh parented under the boss root;
    - its front edge is at the mouth's near edge within 0.5 WU;
    - no `Sprite` exists and no torus geometry is built;
    - one scene light with id `iron-maw-throat` is requested;
    - nothing allocates on a steady open-jaw frame.
- `node --check` on the changed files.
- **Picture:** you cannot see it. No boots and no stills for builders. In the receipt, say:
  - where the furnace sits relative to the boss root's bounding box;
  - the scan tick range where `mawJaw` is open in `boss-iron_maw`, if you ran the scan. The scan is headless and allowed: `node scripts/engine/world-stills.mjs scan boss-iron_maw --step=50`.

## Rules

- Edit only the files named.
- No game boots, browsers, ui-bench, stills `show` or captures. The scan is allowed.
- Never stash, reset, restore, rebase or amend.
- Receipt: what the player now sees, the files, the commit hash, the test results.
