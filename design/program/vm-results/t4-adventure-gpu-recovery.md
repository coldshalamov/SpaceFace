# T4 Adventure GPU recovery witness

Date: 2026-12-04
Source SHA: `8fe5092c8b88251a8c8e196c392abe469e812905`
Probe branch: deliberate-recovery arm in `scripts/probe-asteroid-appear.mjs`
Route: ordinary title `New Game → Launch`, Adventure, native headless Chromium on Windows/T4
Viewport: 1280x720
GPU renderer: `ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11)`
Raw artifact: `evidence/adventure-gpu-recovery-t4/witness.json`; original kept on VM disk at `.devshots/asteroid-appear/2026-12-04T07-45-57-036Z.json`

## Verdict

Deliberate WebGL loss/restore completed successfully in real Adventure flight. The renderer reached context generation 1 with one loss and one restore, no terminal error, no canvas replacement, and complete stale-dispose provenance: 2660 listeners detached across 3204 objects / 3206 geometries / 1885 materials / 203 textures / 14 render targets.

Flight recovered. The first accepted recovered probe frame was probe frame 26 / world submission 28 at `contextRestoreSeq=1`; `lastWorldSubmit` was generation 1, tick 211. A following thrust input reached speed 12.79 at probe frame 34 / world submission 36, ten probe frames after the pre-loss sample.

The exact target rock `67` also survived the recovery and promotion route. At the post-recovery check it was on-screen, dormant, and drawn (`probeWorldFrame=31`). The same id then promoted by player contact 2.639 s after the ram leg began and remained drawn through the dormant→live handoff and into pooled submission. All 235 asteroid episodes in the run closed on time; there were zero blinks, zero late episodes, zero left-undrawn episodes, and zero removed-undrawn episodes.

## Target continuity evidence

- target: common rock `67`, radius 41
- pre-loss selection: staged dormant target; the selection fallback did not yet have a track episode at the exact trigger instant, so pre-loss drawn visibility is not proven by this run
- post-recovery same-id check: `onScreen=true`, `dormant=true`, `drawn=true`, `probeWorldFrame=31`
- generation: dormant rows exposed no occupant generation to this probe (`null`), so same-life continuity is proven here by stable id/row/live continuity, not by generation equality
- promotion: recorded for id `67` at probe time 52.805 s
- ram timeline around promotion: dormant drawn at probe frames 45/55/65; live drawn at frames 75/85/95/105; pool flag became present after promotion and final rows drew through the bucket path
- final outcome: `promoted=true`, contact proximity 51 WU

## Harness change

`probe-asteroid-appear.mjs` now has a `--gpu-recovery` arm. It selects/stages a dormant ordinary rock, triggers the real presented context's `WEBGL_lose_context` loss/restore, records recovered context generation, first accepted recovered probe frame, first thrust-control frame, and forces the ordinary ram leg to promote that exact target. The probe track is exposed inside the page for this measurement only.

## Limits

This is a positive induced-recovery witness, not proof that every recovery path is healthy. The exact-trigger pre-loss draw receipt is the remaining harness gap: relocation/staging did not give the target a probe track episode before loss in this successful run, even though the same target was verifiably on-screen and drawn after recovery. A stricter follow-up should wait for that pre-loss draw receipt before triggering loss. This run does not measure ordinary cadence and should not be mixed into cadence comparisons.
