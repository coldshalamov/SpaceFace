# Handoff prompt: carry SpaceFace's performance and stability program to conclusion

You are taking over as lead of the SpaceFace performance and stability program from a Claude session
(2026-11-29). The owner wants the game to run like a shipped game: steady frames, no freezes or blips, nothing
popping in, everything on one clock, with headroom to add content. You orchestrate other agents, review their
work, run the live checks yourself, and land the results. Carry the program to its finish line (below). Skip only
the deliberately-later items at the bottom.

## Read first (in this order)
1. `AGENTS.md`: the one rule ("make a good game") and the engineering facts. They bind you.
2. `design/overhaul/23_BACKEND_PROGRAM.md`: **the ranked work list R1–R21** with value, cost, regression risk,
   guards, the rules that prevent going backwards, the scout's verdicts and the failure modes already hit.
3. `design/overhaul/21_ONE_OWNER_PLAN.md`: the measured frame split and **the owner's symptom table** (each
   symptom: mechanism, counter, gone or not). Keep it current.
4. `design/overhaul/22_UNIFIED_SYSTEMS.md`: the contracts (C1 presented world table, C2 fact stream, C3 run
   content manifest) and the ten systems that replace today's layers.
5. `.devshots/fleet/runs/RENDER-CORE-0.neon2.2026-11-29T13-19-23/RECEIPT.md`: the render-core design (why past
   batching lost, package verdicts, per-category plan, budgets).
6. `design/overhaul/24_FINISH_PROGRAM.md` is the NEXT program (loose ends, quality runs, improvements). Don't start
   it except rows that are independent of rendering, and only if a lane is idle.

## The owner's rules (non-negotiable; also in memory notes)
- **No runtime adaptation:** nothing changes resolution, quality, frame cap or work budgets in response to frame
  time during play. One preset is chosen once. Fix cost structurally.
- **Do the hard math and fix the structure.** Plan multi-session work as such; don't tune at the margin.
- **One owner per job:** build the new system beside the old, prove it, cut over, and delete the old path in the
  same change. No flags left behind.
- **Use professional/open-source techniques** where they fit. Package verdicts are in the scout receipt.
- **Report to the owner in plain language.** Lead with done or not done. No jargon or hashes unless asked. He
  doesn't read code.
- **Finish tasks; don't ask him to adjudicate technical risk.** Commit and push as part of the work.

## Working rules that have already saved or cost this program
- **One game instance at a time:** always `node scripts/fleet/game-lock.mjs run -- <cmd>`. Windows launch
  inactive; never steal focus.
- **One writer at a time in `src/render/renderer.js` / `vfx.js`.**
- **Measure on the pinned reference scene** (Swarm round 6 Foundry via the start-round seam) with the ship
  count printed beside every number. Check free host memory and other load first:
  PowerShell `(Get-CimInstance Win32_OperatingSystem).FreeVirtualMemory`. A Cursor IDE process spiked to 36 GB
  this morning and crashed the host; the game lock refuses runs under host pressure.
- **Standard capture:** `node scripts/fleet/game-lock.mjs run -- node scripts/probe-owner-baseline.mjs --capture=swarm --start-round=6 --max-min=3 --out=<dir>`,
  then read `<dir>/summary.txt` and OPEN frames in `<dir>/frames/`.
- **Every landing gets one live capture, frames opened, and the symptom table updated.** Cheap seats draft; a
  strong reviewer (Opus) reads the diff before it counts.
- **Git:** stage exact paths only (`git add -- <paths>`; `git commit -- <paths>`). Never `add -A`, reset, restore,
  stash, `checkout -- .`, clean, force-push, rebase or worktrees. Never `git log -S/-G --all`: it walks every
  asset blob, took ~900 MB per process and hung for 20 minutes. Kill processes by PID only; never by
  command-line match.
- **Determinism:** `npm run check:sim` must print sha
  `4dac41d0fdfa01057c5226c239f0e7b268065daaa05a3fe259431ab9333838cc` unless a change intends to move it.
- **Old-rule tests:** a test that pins an old rule you changed gets rewritten with the new rule in its message.
- **Owner-known reds:** `sim-worker-local-clock` "coalesced rebuild metadata" and the
  `renderer-settings-runtime-truth` static size check fail on prior code too.

## Agents and seats (usage)
- **Low on usage now:** Cursor (`dsx`, DeepSeek via cursor-agent) and both agy accounts (`neon1`, `neon2`, Gemini
  Neon). Use them only if a probe shows they respond.
- **Claude in the terminal (preferred for this program):** run Claude Code headless as parallel processes.
  - **Opus** for heavy or tricky engine/renderer work and every review.
  - **Sonnet** for straightforward, scoped work.
  - Shape: `claude -p "<full brief, or: read design/program/fleet/packets/<ID>.md and do it>" --model opus`
    (or `--model sonnet`). Add the permission flag your setup needs (check `claude --help`; e.g.
    `--dangerously-skip-permissions` for unattended runs in this repo). Run in the background, capture output to a
    file, and have it write a RECEIPT.md like the fleet packets do.
- **If you cannot choose the model of your own subagents,** run one or two parallel lanes of the Devin CLI with
  SWE-2.1 Max: `node scripts/fleet/run.mjs <PACKET-ID> devin3 --timeout-min=120`. Writes
  `.devshots/fleet/runs/<ID>.devin3.<stamp>/` with RECEIPT.md and EXIT.json. Only `devin3` (acct3) runs
  SWE-2.1 Max; acct1 is not Pro and acct4's login is shaky. Expect concurrency limits beyond one or two Devin
  sessions.
- **Packets** live in `design/program/fleet/packets/<ID>.md`. Write one per row before launching it: files,
  gate command, delete list.

## What is running or just finished from the previous lead (verify each; don't assume)
Fleet runs: `.devshots/fleet/active/<id>.json` holds the worker pid while running. On finish:
`.devshots/fleet/runs/<id>.<seat>.<stamp>/EXIT.json` + `RECEIPT.md`.

| Lane | Packet | Seat | What to do when it finishes |
|---|---|---|---|
| Sim step + stowaway leak (R9) | SIM-STEP-1 | neon1 | Review the diff. Check `check:sim`. Live capture: world pace worst 10 s (was 0.585), worker step p99 (was ~40 ms), ship count (stowaways inflated it 21 → 44) |
| Material collapse offline (R16) | ASSET-COOK-1 | neon2 | Open its side-by-side renders. Any visible drift keeps the old file. Draws per hull down ≥50% |
| HUD rates + no-op writes (R5) | HUD-RATE-1 | dsx (DeepSeek) | **Draft:** Opus reviews it before it counts. Check HUD ms + native style/paint (was ~3 + ~4 ms) and ui-bench `--walk` |
| Hitch recorder (R6) | HITCH-RECORDER-1 | devin3 | Verify Ctrl+Shift+H and the >750 ms auto-save work. `node scripts/read-hitch-report.mjs`. Then ask the owner to play a round with it |
| Stranded UI + dead-path edits | LEFTOVERS-1 | zcode (GLM) | Review it. Its files are listed in the packet |
| Markers, cast programs before the veil, Again rebuild (R11) | POPIN-RENDERER-1 | Claude subagent of the previous session (renderer writer) | It may die when that session closes. Check `git log` for its commits and `git diff -- src/render/renderer.js` for stranded edits; finish or relaunch the packet (narrowed scope in the packet + doc 23 R11) |
| Why positions freeze while effects play (R13 input) | MIRROR-FEED (brief: doc 21 symptom row 3) | Claude subagent | Look for `scripts/analyze-mirror-feed.mjs`, `scripts/probe-mirror-feed-hook.js`, `.devshots/director/polish/mirror-feed-1/`. If there's no report, re-run: per entity type, find where its DRAWN position comes from (pose table/fence vs main mirror); find why the mirror lags 2 s p95 / 10.5 s max (worker unacked, stale-ack, merges); design the drawn-vs-pose per-frame check |
| Reference capture (R1) | — | — | `.devshots/director/polish/r1-reference/summary.txt`. If missing or broken, rerun R1 first |

## R1 result (captured at handoff, .devshots/director/polish/r1-reference/)
Ran with **37% other load** on the machine (six agent lanes testing and building), so its frame, worker and mirror
numbers are NOT valid scores: fps 20, callback p50 30 / p95 54 ms, mirror age p95 6 s, reply gap worst 12.7 s. That
says the reply/ACK path collapses under host contention, which is worth knowing, but it is not a before/after.

What it DID confirm:
- `dynResMin` stayed at 1.0 the whole run, so the blur fix holds live.
- Kills ran at 131 in 193 live s (~0.68/s, the normal rate), so the kill-key change is not dropping kills. The
  three-way count is still owed for exact conservation.
- Programs linked after the veil fell to 7 (from 31).
- World clock spread stayed 0.

**Lesson:** scored captures need a quiet machine. Pause or finish lanes before R2's ladder and every before/after,
and read the summary's `machine.otherLoadFraction` (keep it under ~0.1) before trusting a number.

## Owed and unverified (do these before building on them)
- **R1:** one reference capture of the current build, plus a three-way kill count (worker emits = gameplay
  listeners = explosions painted). The kill-dedupe key changed twice today (2a74f9bb11 is the current rule:
  lifecycle + id + occupantGeneration + emit simTime). Kills per live second read 0.11 in the last capture vs
  0.32–0.78 earlier; that may be the stowaways and run length rather than a bug. Only the three-way count settles it.
- **Clock commits 0b450dc0a4 and 078055e4b8 have no live measurement.** The builder's recaptures ran at about
  1 fps (one fell back to main-thread sim). If a capture runs at ~1 fps, stop and find why before trusting any
  number. Lead: uncommitted edits in `scripts/probe-owner-baseline.mjs`.
- **R3:** the 1–2 s main-thread task a few seconds into every fight (clock-after: 1,002 ms at ~85 s, outside the
  frame callback, frame gap 1,100 ms). The cause is undetermined: post-veil content building vs feed/worker backlog
  (the worker had 99 retained replies at that moment). It's the nearest reproduction of the owner's 1–4 s frames,
  so it decides whether R14 or R13 goes first.
- **Blur fix (bbb6453041):** Auto no longer rescales. Confirm `dynResMin` stays 1 in a live capture and that
  frames look sharp. One scene measured 29 ms GPU at full resolution: watch frame p95.

## The order to carry it out (status at handoff; details and guards in doc 23)
R1 owed → R2 NET-1 (packet) → R3 owed → R4 WASTE-1 (packet) → R5 HUD (running) → R6 recorder (running) → R7 bind
on change (renderer writer; brief from doc 23) → R8 FRAME-LOOP-1 (packet) → R9 SIM-STEP-1 (running) → R10
NO-WHIPSAW-1 (packet; the resolution part landed) → R11 POPIN-RENDERER-1 (running) → R12 CONTRACTS-1 (packet) → R13
FEED-1 (brief after MIRROR-FEED) → R14 CONTENT-1 (brief after R3 + R12) → **R16 ASSET-COOK-1 (running; prerequisite
for R15/R17)** → R15 player-ship merge spike → R17 RENDER-WORLD-1 (scout receipt = design; replace, never wrap) →
R18 EFFECTS-1 → R19 POST-1 → R20 delete the worker-picture route (decided) → R21 `check:backend` ratchet.
Run independent lanes in parallel (sim, content/assets, UI/HUD, net/measurement, ONE renderer writer). The game
lock serialises live checks, so prove on fixtures and held frames first.

**Stop rule:** a change that doesn't move its own line, or moves another line the wrong way, is reverted, not tuned.

## Finish line (definition of done for this program)
On the pinned reference scene, quiet machine, owner's configuration:
- world pace in the worst 10 s ≥ 0.99, sim step p99 ≤ 8 ms;
- main-thread callback p95 ≤ ~20 ms at the 30 fps cap (headroom), no frames ≥ 100 ms in steady play;
- after-veil links, decodes, uploads and builds = 0; late bodies = 0; markers/stand-ins on glass = 0;
- drawn-vs-pose violations = 0; render code never reads the main mirror; world clock spread = 0;
- kill conservation exact; time-to-control no worse than today (target ≤ 10 s comes in doc 24 F2.2);
- `npm run check:backend` exists and is green; `check:sim` and `check:one-clock` green;
- the owner plays a Swarm session with the hitch recorder on, and it produces no report he didn't trigger
  himself.

## Deliberately later (don't start inside this program)
- **W1 WebGPU, in two steps** (`WebGPURenderer` with `forceWebGL: true`, then the WebGPU backend). Only after
  R16–R19 have collapsed today's ~77–84 onBeforeCompile hooks and custom shaders into a few material families, and
  after the visual baselines (NET-3) exist. Run `scripts/bench/webgpu-draw-cost/` first for the real per-draw
  saving on this laptop.
- **W2 a 60 fps preset,** once budgets allow; decide once, by measurement.
- **W3 a canvas HUD,** only if R5 can't meet its budget in DOM.

## When you report to the owner
Lead with done or not done. Then what he will see or feel, what you checked (and that you looked at the
frames), and what is still wrong. Plain words, short.
