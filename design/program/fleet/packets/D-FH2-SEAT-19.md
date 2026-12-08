# D-FH2-SEAT-19 — BATCH: the rope stops rebuilding its bookkeeping sixty times a second, so roping many things costs the same small amount every tick

Seat: deepseek. Batch packet: follow the Batch packets section of design/program/fleet/PROTOCOL.md (1 job; write the receipt at minute 0 and update the row as the job lands; commit the job the moment its checks pass; after minute 40 start no refuter or fix round). Do not push. No game boots.
Checklist row: fh2-engine-sim-03 (plans/first-hour/briefs/fh2.engine-sim.03-attachment-revision-caches.md; plan of record .devshots/director/pipeline/fh2-jobs.json).

Changes: one job below, built by a subagent, refuted by a fresh one, and committed with its [fh2:fh2-engine-sim-03] tag.
Number: the job LANDED or REVERTED with the refuter's reason; the named tests pass at HEAD plus the job through own-tree; `npm run -s check:sim:quick` (through `node scripts/fleet/game-lock.mjs run --`) stays sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb (this job is replay-exact; a moved hash is a bug in the job).

Budget: 60 minutes.

## Job 1 — fh2-engine-sim-03: rockCore and the plating guard stop allocating a Set and arrays every tick
Files: src/systems/rockCore.js, src/systems/hullFracture.js, src/systems/collisionConsequences.js, test/attachment-revision-caches.test.mjs (new)

Background (anchors re-found today; re-find with `git grep -n` before editing). The attachment roster has a revision: `noteAttachmentRosterChanged` (src/combat/runtime.js:62) bumps `state.combat.attachments.revision`, called on create, cut and prune (src/combat/attachments.js:546, 673, 706), on restore (persistence.js:443, 690, rigWorkshop/persistence.js:304) and in reactiveMatter.js. Reel and telemetry updates do not bump it, and neither consumer below reads them.

Part A — rockCore (src/systems/rockCore.js):
- `playerLineBodies(state)` (~:49-65) walks every attachment and `update` (~:127-141) builds `new Set(bodies.map(...))` each tick, then sums `bodyMassT`.
- The brief names a `throwCable` field; it does not exist in rockCore today. Cache only what the code computes: the line body list and the rating inputs.
- Add a module-level `WeakMap` keyed by the `state.rockCore` object (never a field on `rc`: it would enter saves and snapshots) holding `{ container, revision, flailIds, bodies }`.
- In `update`: reuse the cached `bodies` array when `attachments` is the same object, `attachments.revision` is a safe integer and equal to the cached one, and the flail ids equal the cached ones (compare `rc.flail.links` to the cached id array element by element; at most 5 links, no allocation). Otherwise rebuild exactly as today (including the `seen` Set) and store the result.
- A body can die or change mass without a roster bump. So every tick, even on a cache hit, loop the cached bodies once with a plain `for`: if any is missing from `entityOf`, has `alive === false` or has no `pos`, rebuild; otherwise sum `bodyMassT` in the same order as today (the float sum order must not change, so the rating is bit-identical). No Set, no `map`, no new array on a hit.
- Keep `rc.lineBodies = bodies.length` and everything after (rating, tier, events) unchanged. When `state.simLane === 'worker'`-style mirrors or a non-integer revision are present, skip the cache and rebuild every tick (same rule as attachments.js:410-417).

Part B — protected plating (src/systems/hullFracture.js `protectedPlatingIds`, :76-97):
- It builds a Set and does `Object.values(attachments.byId)` each flight tick (called from `holdAttachedPlatingLifetimes` :112, which collisionConsequences.js:162 runs every flight tick, and from `restoreCollisionTearOffs` :128).
- Split the answer in two. The attachment endpoints Set is cached in a module-level `WeakMap` keyed by the `state.combat.attachments` container with `{ revision, ids }`, rebuilt with `for (const key in byId)` plus `Object.hasOwn` and only active attachments (add ownerId and targetId). Skip the cache when the revision is not a safe integer.
- The player-mirror fields sit outside the revision: `state.player.miningTargetId`, `tether.active/targetId/sourceId`, `remoteMassline.active/sourceId/targetId/caughtId`. Build a small string-free key from those values (compare field by field against a cached record, no allocation) and cache the merged Set per (revision, mirror key). If either changes, rebuild the merged Set.
- Callers only read the Set (`for ... of`, `.has`); never mutate the returned Set. Return the cached Set directly. Keep `restoreCollisionTearOffs` working (it also only reads).
- collisionConsequences.js needs no logic change unless its update path builds its own copy: confirm with `git grep -n protectedPlatingIds -- src` and leave the file untouched if nothing else needs changing (list it in the receipt as unchanged).

Test (new file test/attachment-revision-caches.test.mjs; model state building on test/rock-core-509-511.test.mjs and test/collision-tearoff.test.mjs; read the latter for how a plating wreck and a tow are seeded):
- Cross-check: over a scripted 600-tick rope fight (create a player line, reel, add and remove flail links, cut, re-create, change `miningTargetId`, `tether`, `remoteMassline`, kill a roped body, change a body's `rockTonnage`) call the cached `rockCore.update` rating and the cached protected-plating Set and compare on EVERY tick to a straightforward uncached recomputation written in the test (a copy of the old code). Any difference fails with the tick number.
- Recompute count: create, reel, cut, re-create a line and assert the line-body list is rebuilt only on create and cut (expose a counter through a small exported test hook only if needed; prefer asserting that the returned cached Set is the same object across reel ticks and a new object after cut).
- An NPC tow plus a player line holds plating TTL (`holdAttachedPlatingLifetimes` keeps `ttl` from falling), and after the cut the TTL decays again.
Checks (each through own-tree, run from the repo root):
- `node scripts/test-kit/own-tree.mjs --own=src/systems/rockCore.js,src/systems/hullFracture.js,src/systems/collisionConsequences.js,test/attachment-revision-caches.test.mjs -- node --test test/attachment-revision-caches.test.mjs test/rock-core-509-511.test.mjs test/collision-tearoff.test.mjs test/hull-breakup-bounds.test.mjs test/tether-breakup-progression.test.mjs`
- `node scripts/test-kit/own-tree.mjs --own=src/systems/rockCore.js,src/systems/hullFracture.js,src/systems/collisionConsequences.js,test/attachment-revision-caches.test.mjs -- node scripts/fleet/game-lock.mjs run -- npm run -s check:sim:quick` must print sha256 5d8d588f010405a79ca5cd364d5f2d59ece6e4c61e59b103bcc436c84d320ccb.
Job rules: no flag, no default-off switch; the old per-tick walks, Set and mapped-array allocations on the hit path are deleted, not kept beside the cache; a behaviour change a test pins updates that test in the same commit; never `git add` a path that is not this job's; never edit design/program/engine/replays. Commit: `git commit -m "<plain sentence> [fh2:fh2-engine-sim-03]" -- <the four paths>`.

Shared checkout: several agents edit this folder at once. Before editing any file, run `git diff --quiet -- <file>`. If it is not clean, use scripts/fleet/own-commit.sh (PROTOCOL.md rule 2) or skip the job and list it in the receipt. Preserve line endings: run `file <path>` before and after, because some files are CRLF. Never run git reset, restore, checkout --, clean, stash, merge or rebase. Never `git add` a path that is not your job's. Commit only with paths: `git commit -m "<plain sentence> [fh2:<job id>]" -- <paths>`; a bare `git commit` takes every other agent's staged files. Check through `node scripts/test-kit/own-tree.mjs --own=<that job's files> -- <command>`. A red that shows only without --own is someone else's in-flight work. check:sim:quick only through game-lock. Never run `grep -r` from the repo root (use `git grep`).

Keep list (polish adds, never rips out): the Foundry is an enclosed factory hall with downward gravity; the open-space arenas stay open space; the worn-metal neon industrial look stays, punk only as a slight drift; the HUD's typographic voice, the title screen, the ship model and the three verbs (rope, throw, telekinesis) stay.

## Do not touch
src/systems/survivalArena.js, src/systems/swarmArena.js, src/core/timeEffects.js, src/systems/heroBeat.js, design/program/engine/replays, and anything outside each job's files.
