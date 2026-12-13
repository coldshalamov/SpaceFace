# AST-R2-render · READ-ONLY design review: loading, rendering and the picture

Read-only. Change no tracked file. Write findings to your RECEIPT.md (scratch files allowed under `.devshots/ast/`).
Budget: 75 minutes
Changes: none (read-only investigation)
Number: none

## Who is asking and why

The owner hired you (GPT-6.3 Astra, xhigh) as a technical partner to a Claude director. An earlier Codex session wrote the current
plans (`build_map.md`, `plans/first-hour/PERFORMANCE-PLAN.md`, `design/program/engine/TARGET.md`, `plans/first-hour/fh2-jobs.json`).
**Assume they have blind spots.** Think from first principles; then say where they are right, wrong or missing something.

Read `design/overhaul/01_THE_GAME.md` (vision + the owner's verbatim words) and `design/overhaul/07_LOOK_AND_LIGHT.md` if present.
The look the owner wants: industrial machinery pushed to arcade energy, lit like a real place; every glow has a source and lands on a
surface; no bloom blobs, no billboard stickers, no rings around things.

## The facts on the table (12-13, Intel Core Ultra 7 155U, Intel integrated D3D11 via ANGLE, 1280×720 Medium)

- **Swarm takes 58 s** behind the loading veil; Adventure 21.6 s after setup. Buffer work overlapped shader linking, but the two
  waits still took 10.5 s and 12.7 s. "146 of 247 subjects touched" at release.
- Submitted frame interval median / p95: Swarm 21.9 / 42.4 ms; **Adventure 48.1 / 90.0 ms** (≈20 fps).
- Evidence: `.devshots/play-route/director-batch-s-aapgz/report.json` and its PNG frames. Look at `03-swarm-flight-b.png`,
  `06-adventure-flight-b.png`, `01-title.png` yourself.
- Open render assignments: `crowd-draw`, `retire-draw` (run `node plans/first-hour/fh2-status.mjs --job=crowd-draw` and
  `--job=retire-draw`). Several batchers, bridges and constructors coexist (instanceLayer, rigidOpaqueBatch, opaqueMaterialBatch,
  compiledWorldDrawCommands, persistentSubmitLanes, visualFactory, sectorArchetypeBank, leanBodies...).

## Questions (answer each with a design call, not options)

1. **Ten seconds to fight.** What does a current A-list game do about shader/pipeline compile and asset upload stalls, and what is the
   equivalent here in WebGL2/ANGLE (program cache keyed by variant, KHR_parallel_shader_compile, fewer variants via an uber-material,
   build-time variant dedupe, binary geometry packs)? Give the architecture that gets Swarm to ≤ 10 s and Adventure to ≤ 8 s on this
   laptop, as ordered steps with owner modules and what each step deletes.
2. **60 fps on the iGPU.** Where do 48 ms go in Adventure? From the code and report, name the draw/shading/post costs and the
   structural fix for each (instancing coverage, material count, overdraw from nebula/post, shadow passes, fill rate, resolution).
   No runtime adaptive quality (owner rule): presets are chosen once.
3. **One renderer path.** Map every path that draws a ship, rock, projectile, wreck and pickup today. Name the one that survives and the
   migration order that deletes the rest.
4. **The picture.** Look at the three frames. In Swarm the enemies are tiny specks on a flat grey floor; in Adventure the ship floats in
   black space. As a technical art director: what 5 changes to camera, scale, lighting and materials would make these frames read as a
   2026 game with character, inside the frame budget? Be concrete (values, modules).
5. **Where the current plans are wrong.** Bullet list, blunt, with file evidence.

## Rules

- No tests, benches, boots, browsers, `npm run`, `git log -S`, or root-wide `grep -r`. Use `git grep` and reading. The laptop crashes
  under heavy load.
- RECEIPT.md: protocol headings; substance under "Decisions I made" as numbered proposals:
  `title · player outcome · design · files · deletes · risk tier (1-3) · size (S/M/L) · how to check`.
