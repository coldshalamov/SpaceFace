# AST-W7-one-program-table · BUILD: flight needs one small, declared set of shader programs, compiled once

Budget: 180 minutes
Changes: src/render/programTable.js and the material factories it serves (one declared program table, folded variants, stable source); src/render/pipelineReadiness.js (one precompile of the table behind the veil; the per-unit admission machinery it replaces is deleted)
Number: the shader programs requested by the Swarm Foundry opening plus the Adventure opening fall from 207 to 48 or fewer, counted by a headless census of the live material set, and two census runs in separate processes produce byte-identical program sources. In-play acceptance (what the owner feels): zero program compiles or links after the loading veil lifts, across a Swarm round and a minute of the Adventure opening, and no drawable held hidden for readiness after the veil (that hold is what the player sees as pop-in)

You are GPT-6.3 Astra. You built AST-X2-load this morning; read your own receipt first:
.devshots/fleet/runs/AST-X2-load.astra.2026-12-13T09-18-08/RECEIPT.md

The player problem, plainly: the game takes about a minute to load, and most of it is shader work. The director's player-build
boot this afternoon broke the Swarm load into stages: preparing-run 10.2 s, authored-visuals 4.4 s, render-pipelines 40.6 s,
entering-flight 4.4 s (.devshots/play-route/again-starts-diag4/smoke-trace.log). Your X2 sample held 207 programs: 90 Standard,
12 Physical, 20 Lambert, 11 Basic, 2 Phong, 4 sprite, 1 points, 67 custom with 65 distinct source pairs. Your warm launch also
ADDED 60 GPU cache keys on top of the cold run's 95, so about 60 programs had different source text on the second launch and
missed the cache: that is why a warm launch still took 35 s.

What the owner's own machine recorded today (his 12-08 build, a 392 s session; copy at .devshots/hitch-1213/hitch-ring-2026-12-13T20-06-45-458Z.json):
9,033 frames, mean 29.5 fps under a 30 fps cap, worst 467 ms. Its classifier put 5,770 slow frames in "other", 53 compile, 42 upload, 66 gc. The
real hitches are frames of 80-470 ms whose main-thread callback took only 20-60 ms: the time went to the GPU process (first-use program links and
uploads that the main thread never sees), which is why the classifier calls them "other". The owner says the game hitches and pops in; both come from
work that should have happened behind the veil. Make the hitch ring attribute GPU-process program links and uploads after reveal (count them), so the
director's boot can read the in-play acceptance from it.

Design call (director):
1. One declared program table, the way a current release does it (a shader variant collection / PSO precache): the set of
   programs flight needs is known up front, derived from the live material registry (not a hand list), and compiled in one
   batch behind the loading veil, overlapping asset decode instead of following it. A program requested in play that is not
   in the table is a bug and shows in the existing dev counters.
2. Fold variants until the opening scenes need 48 or fewer programs. Note: selectFlightProgram's SURFACES set lists basic,
   lambert, phong and physical but not standard, and Standard is the biggest family (90): check that first. Lit surfaces
   share a few families with feature bits as uniforms and neutral 1x1 textures instead of per-map defines; constant light
   counts across scenes; Lambert/Phong fold into the lit family when they look the same. The 67 custom programs: effects that
   are variants of the same math (additive glows, beams, rings, sparks, gauges) become one effect family with a mode uniform;
   genuinely distinct effects stay distinct. Nothing a player sees should change, except where folding a variant is
   indistinguishable at the flight camera.
3. Stable source: no per-launch text in any shader (ids, counters, seeds, insertion order, light counts that depend on load
   order). Two launches must produce byte-identical program sources so the GPU disk cache hits every program the second time.
4. One readiness owner. src/render/pipelineReadiness.js is 4,194 lines of per-unit admission, batching and polling built
   around too many programs. Once the table is compiled as one batch, delete the machinery it makes unnecessary, move every
   caller, and keep the safety it still needs (context loss, the veil's hard gate).

Build a headless census (scripts/, reusing what render-program-trace or flight-program-table already do) that walks the live
materials the two openings create and prints the program count and a hash of the sorted program sources; run it in two
separate processes. Look checks: world-stills of the Foundry (round 1), Helios harbour and Cryo before and after; open the
PNGs and compare. No game boots: the director boots the player build once after you land and measures the render-pipelines
stage (target: 10 s or less cold, 3 s or less warm) and the in-play acceptance from the hitch ring.

Owner rulings since this packet was first written: F attaches the Rope and F again lets it go (00_RULINGS.md, 12-13). Stop-the-line fixers are in
the save/restore path and the flight input path right now; the director cuts the owner's next build from a commit before yours, so land in coherent
steps and never leave HEAD broken between commits.

Others in the checkout right now: Opus builders on the chart (src/ui/chart/), the phone deck (src/systems/mobile/), the HUD
(src/ui/hud.js, hudStyles.js), New Game, the title art, the Swarm rooms (src/systems/survival*, src/data/swarm*,
src/render/arenaSets/arenaStageSet.js, src/render/lookMoods.js, src/render/lawArenaDressing.js, src/render/vfx.js) and the
Foundry art (src/render/arenaSets/foundry*.js). If a material you must fold lives in one of those files, git status it first
and use own-commit --as=ast-w7 so only your lines land.

The laptop's SSD drops its link under I/O bursts and the machine hard-crashed twice today: one test or still command at a
time, never bulk-copy files, never build the player bundle.

Rules: root AGENTS.md. Tests via node scripts/test-kit/own-tree.mjs --own=<files> -- node --test --test-concurrency=2 <files>.
Sim is untouched by this job: check:sim:quick once at the end through game-lock + own-tree must stay deterministic and must not
move any replay. Many files carry uncommitted edits by others: git status --porcelain -- <f> before editing; if modified,
bash scripts/fleet/own-commit.sh begin --as=ast-w7 <f> before your first edit and
bash scripts/fleet/own-commit.sh commit --as=ast-w7 "<msg>" <f> to commit. Commit by path in coherent steps with tag
[fh2:x-program-table] and Co-Authored-By: GPT-6.3 Astra <noreply@openai.com>.

**Files:** src/render/programTable.js, src/render/pipelineReadiness.js, src/render/flightCook.js, src/render/gpuQueuePace.js, src/render/renderer.js, vendor/three.module.js, src/render/, scripts/, test/

Write your receipt with: what the player now gets, program count and source hash before/after (both processes), the
families you folded and the stills you compared, files changed, checks run and their output, decisions you made, what you
could not verify, what is left, and a "Wonky" list.
