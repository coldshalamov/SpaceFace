# THE WISH: the game can show itself

**One brief for one powerful agent, start to finish.** Written 2026-12-02 by the director for the owner, who asked
for the single highest-return task to hand a strong generalist. This file is the whole assignment. You start cold:
read all of it, then read the files it names, before you change anything. It is the reserved one-agent chunk in
[`build_map.md`](../../build_map.md) and is not part of the Codex library.

**Codex: this is not your plan. Do not start any part of it.** It lives outside `design/program/codex/` on purpose.

---

## 1. What you are making, in one paragraph

SpaceFace is a top-down physics space brawler for browser and Electron. Its first-met route is: title, setup, Swarm
rounds in Madame Kiln's Foundry, a boss, `Run over`, `Again`. The game already records fights and already has a
stage that plays a recording back. **Neither end of that chain is finished, the two ends have never been proven
joined in the game people actually play, and the playback does not look like the game.** You finish it: one
recording, one playback stage, drawn in the real room's own picture, shown at the two places every player passes.

**What a player gets:**
1. **You die, and the room shows you how.** Behind the `Run over` plate the last five seconds play back in the
   Foundry as it looked while you played: same tilt, same furnace light, same shots, the Line, the hit that killed
   you.
2. **You win or leave, and the room shows your best moment.** The throw, the pile-up, the chain: the one the plate
   already names in words.
3. **The title can play real fights, and it remembers yours.** The title's moving scene becomes real Foundry
   fights in the game's own picture, and after your first run one of them is your own best moment from your last
   run. This part ships **switched off**: section 9 says why and who switches it on.

**What the repo gets:** one recorder and one stage that later work (clips, photo mode, the share card, the
signature moments) can stand on, instead of the eight tape modules and two lighting rigs it has now.

---

## 2. Why this, and why you

- The title is the first picture and `Run over` is the last picture of every run. Today the title's moving scene is
  the weakest picture in the game (the director ordered it held behind a still, `design/program/codex/CX-131`), and
  `Run over` sits on a dark frozen frame.
- The pieces exist. Nobody has joined them across the game's three realms: the simulation worker, the transport
  between worker and page, and the page's renderer. That join needs reading several thousand lines and making two
  design decisions this brief leaves to you (sections 6 and 8). A plan that only executes text cannot carry them.
- It can be proven with numbers (section 8), so you can know you are done without anyone's eye but your own.

---

## 3. Rules that bind you (they are the repo's; this brief only repeats them)

Read `AGENTS.md` at the repo root first. Its one rule is **make a good game**. The rest, as it applies here:

**The shared checkout.** Several agents edit this one folder at the same time, and one of them (Codex) builds plan
text within minutes of it being written.
- Edit only the files section 5 gives you. If you need another, say so in your report.
- Never run tree-wide `git reset`, `git restore`, `git checkout -- .`, `git clean` or `git stash`. Never
  force-push. Never make a second copy or worktree of the repo.
- **Commit and push to `master` as each stage is finished.** Committing and pushing are part of the task, not a
  step to ask about. ("Never publish", below, means deploys and releases. It does not mean `git push`.)
- Commit by exact paths (never `git add -A`, never `commit -a`). Merge, never rebase. If `.git/index.lock` exists,
  wait and retry; never delete it.
- **Before staging any file, read its `git diff`.** If it holds changes that are not yours, do not stage that file:
  leave your hunk in the working tree and list it in your report for the director to land. Staging a file sweeps
  in everything in it.
- Kill a process by its PID only, never by matching a path or a name.

**The machine.** The owner's laptop is an Intel Core Ultra 7 155U with integrated graphics; the world is drawn at
1280×720.
- **Only one game instance may run at a time.** Wrap anything that boots the game:
  `node scripts/fleet/game-lock.mjs run -- <command>`.
- Test windows are headless or hidden and inactive. Never bring a window to the front. Never steal focus.
- **Never open a second WebGL context.** The stage draws on the main renderer for this reason (the header of
  `src/render/uiStage.js`: a second context is refused on Intel graphics and has reset the live one).
- A hung probe or a stuck lock holder gets killed (by PID), not waited on.

**The engine.**
- The simulation (`src/core`, `src/systems`, `src/sim`, `src/ai`, `src/combat`) never imports Three.js and never
  touches the DOM. It runs at a fixed 60 Hz step, in a worker by default.
- Deterministic code uses `state.rng` and `state.simTime`, never `Math.random()` or wall time.
- **`npm run check:sim` must not move.** A recorder only reads. If the hash moves, that is a bug in your change.
- One owner writes each piece of state. Saves must keep loading: you add nothing to the saved shape (section 9).
- **No picture quality that changes during play.** No dynamic resolution, no automatic tiers. One preset, set once.
- Smooth play matters more than fast loading. Never buy load time with frame rate.
- Fix slowness with structure (data layout, batching, pooling), never by making the picture emptier.
- Player input stays reachable by keyboard, mouse, controller and touch. Text stays legible.

**Never.**
- Never modify or delete the historical `build/show-873a4e4` snapshot. `build/web` is the live player build and
  `Play SpaceFace.bat` rebuilds it when the source changed; that is the one thing allowed to replace it.
- Never log in to anything, never handle tokens, never publish anywhere.
- The three reference pictures in `.devshots/director/references/` stay local and are never committed.
- `design/program/codex/README.md` bans one word from every file in this repo. Read that rule and keep to it in
  everything you write, including comments and commit messages.

**Replacing shipped work** (`design/program/codex/DIRECTOR-BRIEF.md` §5c): shipped code is canon unless you can name
a real weakness in it. Anything judged by eye needs a before picture and an after picture of the same moment, and
**if the after is not clearly at least as good, it does not land.**

---

## 4. What exists today

Line numbers are from the working tree on 2026-12-02 and will have drifted. Find things by name.

### 4.1 Read by the director today (trust these)
| Thing | Where | Facts |
|---|---|---|
| The recorder | `src/sim/killcamTape.js` | A ring of the last 5 s at 30 Hz: up to 48 ships (x, z, heading per sample), 128 shots, 96 kill marks, plus the Line and force fields through `src/sim/forceTape.js` (6 lines, 7 fields). About 240 KB resident, no per-tick allocation. One module-level `session`. The registered system `killcamRecorder` feeds it and seals it on `player:death`. `takeKillcamTape()` seals and returns the tape. `killcamStageRequestFor(state)` returns the scene to ask for, or `null` (skipped, reduced motion, no tape) |
| Where the recorder runs | `src/runtime/authoritativeSystemManifest.js` | `killcamRecorder` is `{ nodeSafe: true, phase: 'sim', capability: 'run' }`: a simulation system. In the default game the simulation runs in a worker |
| The stage | `src/render/killcamStage.js` | `buildKillcamStage` plays a tape inside a `uiStage` scene: real hull models, shots through `src/render/replayWeaponStage.js` (the live bolt shader), the Line through `NpcCableFx`, fields through `FieldForcePresentation`. **Its own inventions:** hulls enlarged ×1.35 (`SHIP_VISUAL_BOOST`), kill flashes from a stage-only pool (`MAX_FLASHES`), wrecks that drift 2.4 s, and an orbiting camera (`CAM_RADIUS`, `CAM_HEIGHT`, `CAM_ORBIT_RAD_S`). Plays once and holds its last frame. Fails soft: no tape means the plate alone |
| The stage host | `src/render/uiStage.js` | Scenes `title-attract`, `crucible-killcam`, `adventure-killcam`, `held-world`, `replay-theater`. **It lights each scene with its own rig** (a key, a rim, a hemisphere, an ambient, a few point lights, about line 1326) **and draws straight to the 8-bit backbuffer, past the game's bloom and grade** (its own comment, about line 1251) |
| The title's moving scene | `src/render/titleAttractStage.js` | Builds the real Foundry set (`createFoundrySetSliced`) and plays `src/ui/swarmCabinetAttractTape.js`, translated into the kill-cam tape's shape and moved into the hall's coordinates (`foundryTapeCentre`), through the kill-cam stage. The hall it assembles is later claimed by the run (`claimTitleAttractFoundrySet` in `renderer.js`): that reuse is valuable and stays |
| The title, as ordered | `design/program/codex/CX-131-title-scene-decided.md`, "Director's review" | The still picture is strong and is being held (step 1, in `src/ui/screens/mainMenu.js`, being edited by Codex now). The moving scene was photographed as "a straight-down view of a nearly black floor". Step 3 lists five conditions to bring it back. **Step 3 is yours** |
| The room behind `Run over` | `SCENES['crucible-killcam']` in `src/render/uiStage.js` | Its own comment: "No authored set". A sky, fog, four lights, no props. **If the death replay plays today, it plays over an empty sky. There is no hall in it** |
| `Run over` | `src/ui/screens/crucible.js` | `crucibleResultsScreen.stage(ctx)` returns `null` when the pilot retired, otherwise `killcamStageRequestFor(ctx.state)`. So a death asks for the replay; a win or an early exit asks for nothing. The plate's `Best moment` row is text |
| The transport | `src/core/simLaneMain.js`, `src/core/wholeSimBrowserWorker.js`, `scripts/lib/simReadModel.mjs`, `scripts/lib/simWorkerHost.mjs` | **None of them mentions the kill-cam tape.** `takeKillcamTape()` is called on the page (`crucible.js`, `uiStage.js`, `killcamStage.js`) and reads the page's own copy of the module |
| What it looks like | `.devshots/play-route/source-720-d3d11-after-cook-receipt/04b-swarm-run-over.png` (this morning, an early exit) | The plate over a dark, frozen frame of the hall. Nothing moves |

### 4.2 From a research pass (verify before you rely on any of it)
- A second recorder of the same poses: `src/systems/killReplay.js` (a 5 s kill ring; an Adventure pose tape of
  30 s at 10 Hz for 12 actors; it publishes `state.replay.latestPoseSample`, which **is** mirrored to the page).
  It stamps marks with tick and position from `entity:killed`, `stunt:trickDetected`, `combat:damage` and
  `combat:chainKill`.
- More tape modules in `src/sim/`: `titleAttractTape.js` (an older baked title tape; `scripts/bake-title-attract.mjs`
  writes `src/sim/titleAttractTapeData.json` through it and `scripts/lib/releasePackaging.mjs` ships that file),
  `theaterTape.js`, `trailerClipTape.js`, `blackBoxTape.js`.
- The title's borrowed tape is reported as a 10 Hz pose tape recorded in another arena (`helios_core`, seed 4242).
  Nobody has checked whether it holds a single Line throw.
- Where the run's hall is when `Run over` mounts: the flight scene is reported to stay resident under the freeze,
  and the Foundry set is reported to be disposed by the renderer's arena sync once the run no longer counts as a
  Foundry entry. **What triggers that, and so exactly when the hall leaves memory, is unknown.** Find out in
  stage 0.
- The title already compiles its hall against the flight light rig (commit `c5c78e1466`, 73 lines in
  `renderer.js`, 8 in `uiStage.js`). Read that change first: it is the nearest thing to the seam you need.
- Bloom is its own module (`createBloom` in `src/render/bloom.js`). No light-rig builder is exported from
  `src/render`: the rig lives inside `renderer.js`.
- The best moment the plate names: `bestMomentFor` in `src/systems/survivalResults.js` returns a stunt, a chain or
  a round's kills, with no tick. Its sources do carry ticks (the stunt-kill rows, the chain events in
  `src/systems/swarmChain.js`, the announcements in `src/systems/swarmJuice.js`).
- Worker to page, five channels in `simLaneMain.js`: a shared pose table, a second message port for the combat
  draw packet, a ring for kill facts, the reply queue (`onChannelMessage`), and a per-frame shared-memory read.
  Rare message kinds (`ready`, `done`, `bye`, `error`) already travel by `postMessage`.
- A way to photograph the title's stage without a person: `scripts/probe-title-attract.mjs` (headless, reads
  `__SF_UI_STAGE__`). A route that dies on purpose: `scripts/probe-runover-first-enter.mjs`. A capture that pauses,
  steps the simulation and shoots at exact ticks: `scripts/capture-cx018-impact.mjs`. Dev route `?swarmRound=N`.
- Bots that play: `scripts/converge/` and `src/testing/bots/**` (headless; device-level input only).
- An exporter (`src/ui/screens/theaterExport.js`, `theaterWebm.js`) and a 30 s pixel ring
  (`src/ui/screens/flightFootageCapture.js`). **Out of scope. Do not extend them.**

### 4.3 What is weak, and why (the reason this brief exists)
1. **The death replay probably never plays in the default game.** The recorder is fed inside the worker. The page
   seals and reads its own, separate, empty copy. Nothing in the transport carries a tape across. **This is
   unproven: nobody has run it and looked.** Stage 0 settles it.
2. **A win, an extraction or an early exit shows nothing.** The stage is never asked.
3. **The stage does not look like the game.** Its own lights, no bloom or grade, an orbit the Foundry set was never
   built to be seen from, enlarged hulls, invented flashes, and behind `Run over` no room at all. That is why the title scene photographed as a black
   floor.
4. **The title plays a borrowed tape**, reported as 10 Hz and from another arena, and nobody has checked that it
   holds one Line throw. The game's one original verb may be missing from its own advertisement.
5. **Two recorders and eight tape shapes** for one idea.

---

## 5. What you own, and what you must not touch

**Yours (clean on 2026-12-02; check again before you start):**
`src/sim/killcamTape.js`, `src/sim/forceTape.js` (**add to it only**: the Adventure tape shares it),
`src/sim/titleAttractTape.js` with `scripts/bake-title-attract.mjs`, `src/render/killcamStage.js`,
`src/render/titleAttractStage.js`, `src/render/uiStage.js`, `src/render/replayWeaponStage.js`,
`src/render/replayEnvironment.js`, `scripts/probe-title-attract.mjs`, `test/killcam-tape.test.mjs`, and new files
under `src/sim/replay/`, `src/render/replay/` and `scripts/replay/`.

**Named mount points: the smallest edit that does the job, and nothing else in the file:**
| File | The only edit allowed |
|---|---|
| `src/core/wholeSimBrowserWorker.js`, its node twin `scripts/lib/wholeSimWorker.mjs`, `src/core/simLaneMain.js` | One rare message kind that carries a sealed tape (section 6). No change to tick, pose, acknowledgement or backpressure code. The game's worst freeze lived in that protocol |
| `src/runtime/authoritativeSystemManifest.js`, `src/core/registry.js`, `src/runtime/nodeSystemFactoryTable.js` | Only if the recorder's registration must change |
| `src/systems/survivalResults.js` | Only to stamp the best moment with its tick |
| `src/ui/screens/crucible.js` | Only `crucibleResultsScreen.stage(ctx)`. **This file is being edited by Codex (CX-024).** Do not stage it; leave your hunk and list it |
| `src/ui/screens/mainMenu.js` | Nothing, unless the owner switches the title on (section 9). Codex is in it |

**Not yours. Read, never edit:**
`src/render/renderer.js`, `src/render/camera.js`, `src/render/feel.js`, everything under `src/render/arenaSets/`
(the hall, its doors, its stored light: CX-181 is building them), `src/render/vfx/kit/shipMarkers.js` (CX-182),
the flight HUD (`src/ui/orrery/`, `src/ui/views/hullIntegrity*.js`, `src/ui/hud.js`), `styles/ui.css`, and
`src/systems/killReplay.js` except to read it.
- **The one exception: two seams in `renderer.js`, and nothing else in that file.** Sharing the game's picture and
  borrowing the run's hall (section 6) cannot be done from outside it. So "never edit `renderer.js`" yields to
  exactly these, and "share, never copy" and "never a second hall" do not yield:
  1. **A read-only look accessor**: one function that returns what the flight picture already uses (its lights or
     their values, exposure and tone mapping, the bloom instance, the grade). It builds nothing and changes no
     behaviour.
  2. **Lend and return the hall**: the run hands its arena set to the stage when `Run over` mounts and takes it
     back on `Again`, modelled on `claimTitleAttractFoundrySet`, which already moves the hall the other way.
  Keep both small. Leave them **unstaged** and list them in your report: `renderer.js` is 35,000 lines, other
  agents are in it, and the director lands those two hunks.

**Plans this collides with, and how it is settled:**
- `CX-131` step 3 (bring the title scene back): **yours.** Steps 1 and 2 are Codex's and may land under you. Step 2
  makes `uiStage.js` skip the title scene's draw while the still covers it. Read that file's diff before you start
  and keep that behaviour: while the still is up, your scene costs nothing.
- `CX-024` (`Run over`): Codex builds the plate and its best-moment **still**. The still stays: it is the picture
  under reduced motion and the fallback when there is no tape. You add the moving picture behind the plate.
- `CX-079` (clips, photo mode), `CX-105` (signature moments), `CX-025` (the share card): not started, and they wait
  for your recorder. Build none of their features. Leave them a recorder they can use.

---

## 6. Decisions the brief makes, and decisions it leaves to you

**Made (do not reopen):**
- **Playback is recorded poses on the existing stage.** No second simulation, no re-running the fight to seek, no
  second renderer, no second canvas. Systems hold private state outside `state`, so re-simulation would drift.
- **The recorder stays in the simulation realm** and stays read-only.
- **A tape crosses from the worker to the page only when one is sealed**: at a death, at the end of a run, and when
  a new best moment is kept. Never per tick. Never on the pose or tick path. Not through the mirrored state object.
- **The stage shares the game's picture; it does not copy it.** Lights, tone mapping, bloom and grade come from the
  same code the flight picture uses. A copied number is a second system and will drift within a week.
- **The play camera's tilt.** The Foundry set is built to be seen at the play tilt. The replay camera uses the play
  camera's tilt, height and field of view **read from where the flight camera reads them**, plus at most a slow
  push-in of 12% across the clip and at most 10° of drift. No orbit.
- **Hulls at their true size.** `SHIP_VISUAL_BOOST` goes. If a subject reads too small, the camera moves closer.
- **Never a second hall.** The stage shows the room by borrowing the run's own set, never by assembling another.
  This machine has integrated graphics; a second Foundry costs memory and makes `Again` slower. If the hall has
  already left memory when `Run over` mounts, the fix is to keep it until the stage is done, not to rebuild it.

**Yours (decide after reading, and write the decision and its reason in your report):**
1. **How the sealed tape crosses.** A one-off message with transferable buffers is the director's guess. Prove it,
   or choose better. Whatever you choose: size stated and capped, cost measured, and the freeze gate still green.
2. **How the replay gets the game's picture and the run's room.** Two honest routes; choose one, after stage 0:
   - **(a) The stage borrows.** The stage takes the look through the accessor and the hall through lend and return.
     One host for the title and for `Run over`. This is the director's lean.
   - **(b) The flight picture draws it.** Behind `Run over` the flight scene is still resident, and photo mode
     already draws a frozen world from another camera (`shouldPresentPausedPhotoFrame` in
     `src/core/presentationFreeze.js`). The tape's bodies go on a replay root in that scene with the live actors
     hidden. Parity is then true by construction, but the title still needs the stage, and `camera.js` (not yours)
     is in the path.
   Either way: one playback core that moves bodies from a tape, no second context, no second hall, and the seams in
   `renderer.js` no larger than section 5 allows.
3. **What becomes of the second recorder** (`killReplay.js`) and each other tape module: fold in, keep, or delete.
   Delete only what has no caller after your change. List what remains and why.

---

## 7. The work, in order. Finish and wire each stage before the next

### Stage 0. See it yourself (change nothing yet)
Every picture cited above is hours old, and other agents changed the hall today. Under the game lock, hidden:
1. Photograph the title's moving scene as it is (`scripts/probe-title-attract.mjs`; you may need to set
   `data-attract="live"` by hand, since step 1 of CX-131 holds the still).
2. Play Swarm until the ship dies (`scripts/probe-runover-first-enter.mjs` knows the route). Photograph `Run over`
   at 0.5 s, 2 s and 5 s after it appears. Record which stage scene is live (`__SF_UI_STAGE__`) and whether a tape
   exists on the page.
3. The same after an early exit and after a round cleared.
4. Photograph six frames of ordinary play in rounds 1 to 3 at exact ticks. These are the **reference**: what "looks
   like the game" means.
Save everything under `.devshots/wish-replay/before/`. **Write down, as a fact, whether the death replay plays
today in the default game.** If it does, 4.3 item 1 is wrong: say so and skip to stage 2.

### Stage 1. The recording reaches the screen
- In the default (worker) game, a death puts the sealed tape on the page before `Run over` asks for its scene.
- **Checks:** a node test that drives the worker host to a death and finds a valid tape on the page side; the real
  game, where `Run over` after a death reports `crucible-killcam` live and frames 0.5 s apart differ; `check:sim`
  unchanged; the tape's size in bytes, stated.
- The main-thread lane (`?simLane=main`) keeps working, by the same code path as far as possible.

### Stage 2. The recording holds what the picture needs
- **A second slot: the best moment.** When a moment outranks the run's best so far, wait 1.5 s and copy the whole
  5 s ring into a second, pre-allocated slot: 3.5 s before the moment and 1.5 s after it. If the run ends inside
  that 1.5 s, copy what is there. Rank by what `bestMomentFor` already ranks, in its order;
  give each candidate its tick. One copy per new best, never per tick.
- **Everything that took part.** Today the tape holds ships, shots, the Line and fields. A thrown rock, a thrown
  wreck or a crate that kills must be in the picture, or the kill comes from nothing. Add the non-ship bodies that
  were thrown, latched or struck within the window (cap 24).
- **What happened, not only where.** Kills with their cause, impact tiers (`src/systems/masslineImpacts.js`:
  glance, solid, crushing) and the words the game announced (`src/data/swarmJuice.js`), each with its tick, so the
  stage can show the right effect at the right instant.
- **Bounds:** resident memory under 1 MB in all, stated before and after. No allocation in the per-tick path
  (prove it: a heap sample across 60 s of a busy round). Recorder cost per tick under 0.05 ms at the 95th centile.
- **One shape.** The tape's schema gets a version. `decodeKillcamTape` still reads a `v1` tape.

### Stage 3. The stage draws the real room
- The replay shows the arena the run was in, **borrowed from the run** (section 6: never a second hall). The
  Foundry today; other arenas are being built, so take whatever set the run used and never name the hall in code.
- Lights, bloom and grade as in play (decision 2). The camera as in section 6.
- **The hall's stored light and its floor shadows are being built right now** by CX-181 and CX-182. You do not wait
  for them and you do not build them. Because the stage shares the game's picture, it shows whatever the room has
  in play on the day. Parity is measured against the live game as it is.
- Shots, hits, kills, wrecks and the Line are drawn by the game's own effects wherever those can run in the
  stage's scene. Each stage-only substitute you remove, name. Each one you must keep, name, and say why.
- **Prove it with numbers (section 8).**
- **Frame time:** with the stage live behind `Run over`, and behind the title, the 95th-centile frame is under
  16.7 ms on this machine at 1280×720. If it is not, find the cost and fix the structure. Do not thin the picture.

### Stage 4. `Run over` shows it
- **A death:** the last five seconds, once, then the final frame holds. (That is today's contract. Keep it.)
- **A win, an extraction, an early exit:** the best moment, looping, with a one-second hold at its end. If the run
  has no best moment (no kills), the hall stays as it is today and nothing is asked.
- **Framing:** the plate covers the left of the screen. The subject (pilot and killer; thrower and victim) stays
  inside the part the plate and its right-hand card leave clear. Read the layout for the safe rectangle
  (`src/ui/orrery/crucibleResultsLayouts.js`); do not guess it.
- **Legibility:** every line of the plate passes the contrast audit over the brightest frame of the replay
  (`ui-contrast` measures composited pixels). If it fails, darken behind the plate, never the whole picture.
- **`Again` is as fast as it is today.** Measure Enter-to-control before and after: no slower, and under 3 s.
- **Reduced motion:** unchanged. The still.
- **Check on the bench too:** `node scripts/ui-bench.mjs --shot=crucible-results,crucible-results-win
  --viewport=1280x720`, open the pictures, and `--walk` the screen's controls.

### Stage 5. The title can show it (ships switched off)
- **House tapes.** Cut three tapes of 12 s from real bot play **in the Foundry**, with the stage-2 recorder (it is
  node-safe, so this can run headless). Each holds at least one Line throw that kills, and the fight is inside the
  frame the title leaves clear. They replace the borrowed cabinet tape as the title's source. Bake them to a
  quantised data file by the path that exists (`scripts/bake-title-attract.mjs`, shipped by
  `scripts/lib/releasePackaging.mjs`), so a packaged build carries them.
- **The player's own.** At the end of a run, the best-moment tape is kept in local storage **outside the save**:
  one versioned record under its own key, at most 200 KB, written once per run. A missing, corrupt or old record is
  ignored without a message. The title's loop then plays the house tapes and the player's, and the player's carries
  one caption in the game's voice, for example `Your last run · Triple, round 7` (words from
  `design/program/codex/COPY.md`; add yours to that sheet).
- **The five conditions of CX-131 step 3**, all measured: the play camera's tilt; the room's own light and shadows;
  the fight framed in the right 60%, clear of the logotype and the two door cards; a Line throw kill at least
  every 12 s; 60 frames a second on this machine with the Swarm warm-up running.
- **The switch.** The title keeps its still. Your scene shows only when `data-attract` is `"live"`, exactly as the
  code is arranged today. Leave the default alone. Put a sheet at `.devshots/wish-replay/title/`: the still beside
  six frames of your scene, same size. **Whether the title changes is the owner's decision, not yours.**

### Stage 6. One system
- Remove what you replaced: the stage-only flashes, the hull enlargement, the orbit, the cabinet-tape translation
  if nothing calls it, and any test that pinned them (rewrite it
  with the new rule in its message).
- The older baked title tape has callers (the bake script and release packaging). Move them to your tapes or
  leave it standing. Do not break packaging.
- For every tape module and recorder still standing, one line in your report: what it is for, who calls it, and
  whether it should later fold into yours.
- Add a short section to `docs/` (find the right existing page through `docs/ORIENTATION.md`; do not add a new
  top-level document) saying: one recorder, one stage, how a tape crosses, how to ask for a scene.

---

## 8. Proof: "it looks like the game" as numbers

Build **one** script, `scripts/replay/parity.mjs`, on the capture seam that already exists
(`scripts/capture-cx018-impact.mjs` shows the pause, step and shoot method; `scripts/lib/visualProbeServer.mjs`,
`scripts/player-truth/routes.mjs`). Do not write a second capture library. It runs under the game lock, hidden.

1. Play a seeded round with a bot. At six chosen ticks, pause and photograph the live game with the HUD hidden.
2. Seal the tape. The tape holds no camera, so at each of the six shots **read the play camera's pose from the
   page** and keep it. Play the tape with the replay camera set to that pose (a test-only mode) and photograph the
   same six ticks.
   - **Compare like with like.** The live picture trails the simulation by the interpolation delay (50 to 100 ms,
     `src/render/snapshotFence.js`), and the tape samples every second tick. Shoot the live frame **paused, with
     the picture settled on the paused tick, on a tick the tape sampled.** Otherwise the 2 px bar fails for a
     reason that has nothing to do with the look.
3. Compare each pair:

| Number | Bar |
|---|---|
| Position of the pilot and of every hostile within 600 WU | within 2 px |
| Heading of the same hulls | within 3° |
| Mean colour of the floor, sampled in a 5 × 3 grid away from hulls and effects | each cell within 6% per channel |
| Brightest 1% of the frame (the furnace, the lamps, the shots) | within 10% in luminance, same places |
| Bodies present in one picture and absent from the other | none |

4. The script writes a sheet of the six pairs side by side and the table of numbers to
   `.devshots/wish-replay/parity/`. **Open the sheet and look at it.** A passing number is not a look: if a pair
   passes and still reads as two different rooms, say what differs and fix it.

State which graphics path you measured on (hardware through Electron, or a headless browser), and photograph one
Foundry frame on both to show they agree. If they do not, the hardware path is the truth.

**Gates that must stay green:** `npm run check:sim`; `npm run check:play-route`; the tests under `test/` that touch
the files you changed (`killcam-tape`, `crucible-results`, `title-attract*`, `ui-stage-*`); and the freeze probe
(`scripts/probe-no-freeze-electron.mjs`) after stage 1.

---

## 9. What is the owner's, and what is out of scope

**The owner's call (build it, show it, do not decide it):**
- Whether the title's still gives way to the moving scene.
- The caption's wording on the player's own tape.

**Out of scope. Do not build:** clip export, photo mode, a share card, a recogniser for named moments, any new
screen, any new setting, sound for the replay beyond what the stage already plays, any change to how the flight
picture looks, anything in Adventure beyond keeping its death camera working exactly as it does today.

**Saved data:** nothing is added to the save. The player's tape is a separate record that the game works without.

---

## 10. Done means

- A player who dies in the default game sees their death replayed in the real room behind `Run over`.
- A player who wins or leaves sees their best moment there.
- The parity table passes on six ticks, and the sheet looks like one room photographed twice.
- The title's scene meets its five conditions and waits, switched off, with its sheet.
- `check:sim` has not moved. Frame time, memory and `Again` are inside the stated bounds, with the numbers.
- What you replaced is deleted. What remains is listed.

If a stage cannot be finished, finish every stage before it completely, wire it in, and stop there. **A finished
stage 4 without stage 5 is a good result. A half-built stage 5 on top of an unproven stage 3 is not.**

## 11. Report, in this order

1. What a player now gets, in plain words.
2. What you checked and what it showed: the numbers, and the paths of the sheets.
3. What is still wrong or unverified.
4. The decisions of section 6 and their reasons.
5. Every hunk you left unstaged in a file that was not clean, by file, for the director to land.
6. Any instruction you found in an old document that told you to wait, hold or ask: name it so it can be deleted.
