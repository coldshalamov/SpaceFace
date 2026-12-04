# T4 Adventure dormant-first-compile continuity witness

Date: 2026-12-04
Source SHA: `e5b3f1a5356cef41a086ab6df39492adc4ddcfdf` (includes `6cd5c34c7cf`)
Route: ordinary title `New Game → Launch`, Adventure, native headless Chromium on Windows/T4
Viewport: 1280x720
GPU renderer: `ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11)`
Command shape: one locked `probe-asteroid-appear --headless --ordinary-title --ram-only --width=1280 --height=720 --flight-ms=175000` run
Raw artifact kept on VM disk: `.devshots/asteroid-appear/2026-12-04T05-16-08-169Z.json` plus screenshots in the same folder

## Verdict

The dormant target's first native draw is now preserved and the post-draw continuity is clean, but the first compile/admission interval is still visible as a cold-route cost. The remaining first-late reason is `noMesh` before any mesh root exists, so the new post-yield urgent prioritization cannot yet classify it as urgent. This is narrower than the former long same-life authored-subtree loss: once the dormant target reached the bucket, it stayed drawn on every sampled frame.

No deliberate GPU loss/restore or warmed-context recovery was exercised. All timings below are normal flight on the original GPU context; there are no warmed-context numbers to mix into them.

## Dormant target first draw

Target dormant metallic rock `411` entered the approach at distance 262 with:

- first native sample: probe frame 45, `drawn=false`, reason `noMesh`, pool unregistered/unsubmitted, no geometry or pipeline pending
- first accepted native GL draw: probe frame 53, `drawn=true`, pool registered/submitted at index 0, adopted into variant -1
- elapsed route time between those samples: about 1.005 s wall and 8 accepted frames across the approach. The first sampled sphere-edge episode lasted 173 ms and ended when the rock left the frustum undrawn. The rock's center was outside the native frame in that first sample. [Raw target receipt](t4-adventure-id411-receipt.json)
- first native draw path: instanced/bucket draw (`drawVia=bucket`)
- repeated later entries: drawn on time at distances 223 down through the approach and again during the later pass

The rare-transition diagnostic for the first episode still recorded `firstUrgency={root:false}`, `firstRoot=no-root`, and lane `idle/queued=0/urgentQueued=0`. That is the concrete remaining owner boundary: the rock is visible before an admission root exists, so the post-yield visibility priority added in `6cd5c34c7cf` has no root to prioritize yet.

## Broader accepted-draw continuity

The run captured 634 accepted frames, zero context losses, zero sampler errors, and zero mode leaves.

| family | episodes | on time | late | left undrawn | removed undrawn | notable reasons |
|---|---:|---:|---:|---:|---:|---|
| rescue rock live | 44 | 44 | 0 | 0 | 0 | none |
| metallic dormant | 1429 | 1428 | 0 | 1 | 0 | one `noMesh` |
| common rock live | 102 | 101 | 1 | 0 | 0 | one `noMesh`, 83 ms late |
| metallic live | 658 | 652 | 0 | 5 | 1 | `poolNotSubmitted` ×1, `noMesh` ×199 across frames |

Rescue rock `335` had no reproduced loss: all 44 episodes were on time. Entity id reuse was not a factor in the target case because the dormant target retained id `411` through the observed sequence.

## Queue and promotion notes

The opening lane sample began with 47 mesh-build entries and 43 pipeline subjects, then drained. The urgent compile path was observed once for live metallic `381`: `urgent=true`, reason `contact-horizon`, drain stage `compile:1165`; it had only one undrawn frame. Separately, live metallic rocks `1243`, `388`, and `1244` left the frustum undrawn with no mesh/root; these were not dormant-first-compile cases and do not disprove the target result.

Eight promotions were observed. The ram approach did not promote target `411` before timeout, so this run does not add new same-life promotion evidence beyond the already published continuity witnesses.

## Decision

Do not ship another broad queue or shader patch from this run. The evidence supports keeping `6cd5c34c7cf` as a post-admission prioritization improvement, but the next concrete owner is pre-root dormant admission/noMesh creation: visible dormant rock `411` cannot be urgent-classified until the first mesh root exists.
