# AST-W3-crowd-draw · BUILD: crowds of ships, pickups and wrecks draw through one instance path

Budget: 150 minutes
Changes: src/render/instanceLayer/*, src/render/renderer.js actor birth/update/retire for traffic, drones, pickups and wrecks; delete the per-hull direct submitters and the orphaned probe builder they replace
Number: draw calls for a busy Adventure traffic scene (count submissions through the live renderer path in a focused test); every visible hull still draws; every behaviour-lock replay matches

You are GPT-6.3 Astra, building the design call you wrote yourself in AST-R6. Brief, in full:
plans/first-hour/briefs/fh2-x-crowd-draw.md (line numbers in it are from e8dca149a56: re-read before editing). Your X2 load work
(residency, program table, single upload) is landed; build on it. This is a render-side change: the simulation must play
bit-identically (a moved replay is a bug; stop at 10 minutes of hash forensics and report).

The owner's latest concern: systems that are too tightly synchronised cause hitching. While you are in renderer.js actor
birth/retire, if any per-actor path waits on, flushes or synchronously reads the GPU or the worker in the frame, delete that wait
as part of this change and say so in the receipt.

Rules: root AGENTS.md. Tests via node scripts/test-kit/own-tree.mjs --own=<files> -- node --test --test-concurrency=2 <files>.
Sim checks via node scripts/fleet/game-lock.mjs run -- node scripts/test-kit/own-tree.mjs --own=<files> -- npm run -s check:sim:quick
and behaviour-lock check --dir=.devshots/lock/w3-crowd-draw (the shared goldens are stale right now: compare your edited run with a
clean own-tree run at the same base, as you did for system-table). src/render/renderer.js and src/render/visualFactory.js may carry
another builder's uncommitted Foundry fix: git status --porcelain -- <f> before editing; if modified, bash scripts/fleet/own-commit.sh
begin <f> before your first edit and own-commit.sh commit "<msg>" <f> to land only your hunks. Commit by path with tag
[fh2:x-crowd-draw] and Co-Authored-By: GPT-6.3 Astra <noreply@openai.com>. One player-build boot at the end is allowed, inside
game-lock, to look at busy Adventure traffic (SPACEFACE_EVIDENCE_HARDWARE_GPU=1 node scripts/probe-player-build.mjs --electron
--label=w3-crowd); open the stills and say what you saw.

**Files:** src/render/instanceLayer/instanceLayer.js, src/render/instanceLayer/bodyArchetypes.js, src/render/instanceLayer/feedFromPoseTable.js, src/render/renderer.js, src/render/partsLibrary.js, src/render/staticChildMatrices.js, src/core/renderTable.js, test/
