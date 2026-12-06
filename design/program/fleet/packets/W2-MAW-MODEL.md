# W2-MAW-MODEL — the Iron Maw gets its own body: a jawed furnace barge whose mandibles swing open on a glowing throat

Seat: Claude builder (assets lane, plus the Maw's render driver; the only assets writer while it runs). Load the `forge-graphics` skill first and follow its loop. The design call is made below; build exactly it. Commit each step by exact paths when its checks pass. Do not push.

Changes: the round-5 and round-10 Swarm boss and the Adventure capital fight stop borrowing stock hulls. Today Swarm draws the player's Leviathan carrier scaled down to radius 28, and Adventure draws an enlarged bruiser. When the jaw opens, an orange trough is laid on a deck that has no mouth. After this change the Maw is one authored Forge hull. Its bow is a pair of heavy mandibles that swing apart on a throat glowing from inside. "Throw it in the mouth" finally has a mouth in the art.
Number: Iron Maw bodies authored for it: 0 → 1. Stock hulls the Maw borrows: 2 (Leviathan carrier in Swarm, bruiser in Adventure) → 0. Runtime-built furnace meshes: 1 (`IronMawFurnace` trough) → 0. Definitions of "is this entity the Iron Maw": 2+ → 1.
Budget: step 1 45 minutes, step 2 2.5 hours, step 3 1.5 hours. Each step is its own commit and is wired when it lands.
Launch order: after W2-FREIGHT-LANE has landed and the lead has re-recorded the Foundry replays (both changes move the `boss-*` replays; they must not be in flight together).

## The design call (the lead's; build it, do not redesign it)
- **Idea (five words):** a furnace barge that eats.
- **Plan silhouette (the 60° top-down chase camera):**
  - A broad, blunt-shouldered hull, about 1.3:1 long to wide, widest at the shoulders just behind the jaw.
  - The front third is the jaw. Two heavy mandibles, `MOTION_Mandible_L` and `MOTION_Mandible_R`, form the bow's left and right edges. Between them, sunk into the deck, is an open-topped throat, `MAW_THROAT`.
  - Closed, the mandible tips nearly meet across the bow. From above it reads as a shut jaw: a dark seam between two armoured lips.
  - The aft two-thirds is a stepped forge and engine block with three big drive nozzles (`HOOK_DRIVE`). A low command blister sits offset to port, aft, and stays below the mandibles' height so it never hides the throat from the chase camera.
- **Three values:**
  - light: worn bone-grey plate on the mandible tops and shoulders;
  - mid: gunmetal secondary;
  - dark: soot-black machinery in the engine block and around the throat lip.
- **Identity colour:** furnace amber, in `band()`s along the mandible edges and across the shoulders (Neon Industrial lit trims).
- **Lights:**
  - `Material_Emissive_Throat` on the throat's inner walls and floor. It is dark iron at rest; the runtime drives it to white-orange when the jaw opens.
  - `SOCKET_Maw_Throat`, an empty at the throat floor centre, which anchors the pool light.
  - Small amber running lights on the mandible tips.
  - Drive glows in the nozzles.
- **Placement:**
  - The throat sits in the boss frame's forward band: about x 4..28 world units at the live radius 28, with the bow edge at x 28.
  - This is where the fight's mouth already is. `swarmMouth` in `src/data/encounters/capital-boss/iron-maw.js` puts the swallow disc at `centerAhead 58, radius 30`, so its near edge is the bow.
  - Do not change the fight data.
- **The jaw moves:**
  - Open: each mandible yaws outward 24° about a hinge at its aft root, near the shoulder, easing out over 0.35 s. The throat glow rises with it.
  - Close: 0.5 s.
  - It is driven by the same live jaw state the current firebox already reads.
- **Collider:** the convex skin is built from the closed pose. The opening swing is visual only.
- **Adventure:** the Adventure capital fight has no mouth mechanic (`readIronMawMouth` reads only the live Swarm fight). There the Maw wears the same body with its jaw shut and the throat dark. Do not invent an Adventure jaw signal.
- **Forbidden:** no rings, no torus, no screen-facing cards (`design/overhaul/01_THE_GAME.md` §6). The lip of the mouth is hull geometry lit by the throat.

## Step 1: one identity (commit 1)
- Add `src/data/ironMawIdentity.js` exporting `isIronMawEntity(entity)`: true when `entity.data.capitalBossEncounterId === IRON_MAW.id` OR `entity.data.capitalBodyId === 'iron_maw'` (both keys, so any fixture or older spec that carries only the encounter id still counts).
- `hullActor` (`src/data/encounters/capital-boss/shared.js:30`) takes an optional `bodyId`; `iron-maw.js:65` passes `bodyId:'iron_maw'`. `stampCapitalHullStats` (`src/missions/capitalBossSpawn.js:10-32`) writes `spec.data.capitalBodyId = actor.bodyId` when set. Both the Adventure path (`decorateCapitalBossSpawnSpec`) and the Swarm path (`src/systems/waveMaterialization.js:350-360`) already call that stamp; confirm both pass the capital-hull actor.
- `src/ui/killFeed.js:172` uses the predicate for its encounter-id test (keep its `lootTableId === 'dreadnought_boss'` clause as it is). A small test pins that a Swarm Maw spec and an Adventure Maw spec both carry `capitalBodyId 'iron_maw'` and satisfy the predicate, and an arena `dreadnought_boss` does not.

## Step 2: the body, published and routed (commit 2)
1. Write `tools/blender/forge/ships/iron_maw.py`.
   - Copy the structure of `leviathan.py` (big ship) and `kilnback.py` (one-off authored hostile; +X nose, +Y port, +Z up).
   - Add a `fleet.json` entry next to `kilnback`: layout `npc`, file `iron_maw`, `SF_SHIP_IRON_MAW`, `wholeship_iron_maw`, `SF_SHIP_IRON_MAW_ROOT`, and `"dynamic_name_includes": ["MOTION_", "MAW_THROAT", "HOOK_DRIVE", "HOOK_NAV"]` as `swarm_warden` has. That key is what keeps named nodes unmerged in the render package (`tools/blender/forge/publish.mjs:148`); Kilnback lacks it. Confirm in the published package that both mandibles and the throat are separate nodes.
   - Confirm the render package keeps the authored material name (`spacefaceAuthoredMaterialName` or the `Material_Emissive_Throat` name prefix) and the `MAW_THROAT` and `SOCKET_Maw_Throat` nodes.
   - Blender is `"/c/Program Files/Blender Foundation/Blender 5.1/blender.exe"`. Set `BLENDER` to it for `publish.mjs`.
2. Iterate the look with the skill's loop.
   - Run Blender headless.
   - Render with `node scripts/fleet-look.mjs ... --views=inspect,close,top`, then open the PNGs and critique them.
   - Do at least three cycles. Shoot both a closed pose and a jaw-open pose. The open pose needs the mandibles posed at 24° and the throat material at full emissive, for the preview only.
   - Publish with `node tools/blender/forge/publish.mjs iron_maw`. Publish rebuilds every render package because each embeds the pilots hash; other packages changing only in that embedded hash is expected and is staged with yours. If any other ship's package, GLB or census row changes beyond that, stop and report it; do not stage it.
3. Selector.
   - In `wholeShipVisualForEntity` (`src/render/partsLibrary.js:~2166`), next to the Kilnback and Scissorwake predicate branches, add `if (isIronMawEntity(entity)) return liveWholeShipSelection('wholeships/iron_maw.glb','SF_SHIP_IRON_MAW','iron_maw');`.
   - Run `git grep -n "kilnback.glb"`. Add the Maw's file to every packaged or known list Kilnback's file is in, including `partsLibrary.js` ~1958 and ~2746 and `src/runtime/sectorCastManifest.js`.
   - Do NOT use `archetypeGlb`. Do not change `archetype`, `defId`, `lootTableId` or `silhouette`.
4. Census and collider.
   - `modelTruthRowForEntity` (`src/data/modelTruth.js:~228-235`) checks `data.capitalBodyId` BEFORE `defId`. Today `defId` (`ship_leviathan`) shadows every other key; that is the trap.
   - The census (`scripts/model-truth-census.mjs`, run by publish) emits an `iron_maw` row at entityRadius 28. Copy how the Kilnback row is produced.
   - Add the same `capitalBodyId` test to `isCompoundSkinDynamicEligible` (`src/data/collisionProxyManifests.js:~258`).
   - The stamp runs before spawn, so the physics-body fingerprint needs no new key. Confirm this.
5. Leave `buildDreadnoughtEnemy` and its registrations in `src/render/visualFactory.js` alone. `dreadnought_enemy`, `last_argument`, `the_anvil` and two more enemies use it. Leave every other `dreadnought_boss` user, such as the law arenas and `survivalWaves.js:1028`, on its old route.
   - At the end of step 2 the old trough still runs. It measures the deck, so it sits on the new hull until step 3 replaces it. That is wired.

## Step 3: one driver for the jaw (commit 3)
Rewrite the inside of `src/render/ironMawFirebox.js`. Keep the file name and `updateIronMawFirebox` export, so `renderer.js` is untouched. Follow `src/render/kilnbackVisuals.js` (predicate, per-root driver, `cloneMaterialPreservingShaderHooks`).
- Once per root, find `MAW_THROAT` or the `Material_Emissive_Throat` material, and clone the material once. Each frame, drive `emissiveIntensity = base * alpha * pulse`. Keep the existing pure pulse and fade functions.
- Keep the one `'iron-maw-throat'` pool light (`createSceneLight`), placed at `SOCKET_Maw_Throat`.
- Drive the mandibles' yaw from the same alpha, with the 0.35 s open and 0.5 s close. Store each mandible's rest rotation once.
- If a node is missing, or the model is not loaded, draw nothing and set the light to 0.
- Steady frames allocate nothing.
- Delete `buildFurnaceGeometry`, `buildMaterial`, `measureDeckY`, `countMeshes`, the recount timer and the `IronMawFurnace` mesh.
- Update `scripts/engine/world-stills/host.mjs` (`mawDiag`, `poseMaw`) to report the throat material, the light and the mandible angles instead of the trough's fields.

## Checks
- Step 1: the identity test above.
- Step 2:
  - A new routing test in the style of `test/fleet-npc-wholeship-routing.test.mjs`:
    - A spec built through the Adventure decorate path AND through the Swarm stamp both select `wholeships/iron_maw.glb` / `SF_SHIP_IRON_MAW`.
    - A `ship_leviathan` spec with no `capitalBodyId` (`the_anvil`, an arena `dreadnought_boss`) keeps its old file.
    - `bruiser_brawler` is unchanged.
  - A new modelTruth test: `modelTruthRowForEntity` returns the `iron_maw` row for a Maw spec even though `data.defId` is set, and returns the old row for every other `ship_leviathan` entity.
  - Census: the census equals a fresh census run.
- Step 3: rewrite `test/iron-maw-firebox.test.mjs`. It must cover:
  - no runtime furnace mesh is built;
  - the throat material is cloned once and driven `base*alpha*pulse`;
  - alpha 0 is dark;
  - the mandibles reach ±24° open and rest closed;
  - a missing node, or an unloaded model, draws nothing with light 0;
  - zero allocation on a steady frame;
  - the pulse and fade tests are kept.
- Both steps:
  - Run tests through the watchdog only, at most 8 files per call: `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`. Redirect output to a scratch file and read the `ℹ pass/fail` lines.
  - Test files: your new tests, plus `maw-material-integration`, `hull-integrity`, `rc-02-iron-maw-boss-score`, `fb-024-swarm-capital-champions`, `swarm-boss-round`, `maw-recovery`, `maw-worker-radius`, `gate-bot-maw`, and the files `git grep -l "modelTruthRowForEntity\|wholeShipVisualForEntity" -- test` lists (in batches).
  - `node --check` on every changed file.
  - `git grep -n "IronMawFurnace\|buildFurnaceGeometry\|measureDeckY" -- src test scripts` is empty after step 3. `git grep buildDreadnoughtEnemy` still finds its registrations.
- `npm run -s check:sim` must still end with sha `63e8df38df2c427abe3060a79ff06a75c46b4fd2f5d85ce8b89b88a2ced4b31e`.
- `node scripts/engine/behaviour-lock.mjs check`:
  - The Maw's collider changes, so `boss-iron_maw`, and possibly other boss or Swarm replays, may move.
  - Run the check twice and confirm each moved replay lands on the same hash both times.
  - Do NOT re-record. The lead re-records right after you land.
- If a red test fails the same way on `git show HEAD:<file>` (a source swap), it was not yours. Name it and move on.

## Rules
- Commit with `git commit -m "<message>" -- <exact paths>` so your commit cannot sweep another agent's staged files; end the message with `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Edit only the files named here, plus the published assets and census that `publish.mjs` writes. `src/render/renderer.js` stays untouched.
- No game boots, world stills or ui-bench shots; the lead shoots the in-game stills. Blender headless and `fleet-look.mjs` renders of the GLB are allowed, and needed. Run one at a time.
- Never stash, reset, restore, rebase or amend.
- Some files are CRLF; keep their line endings (check with `file -b`).
- Receipt:
  - what the player now sees;
  - the PNGs of the closed and open jaw, as paths;
  - the files;
  - all three commit hashes;
  - the test results;
  - the replays that moved.
