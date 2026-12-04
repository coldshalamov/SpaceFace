# Crowded Foundry stage-profile blocker

Lane 2 blocker evidence for the crowded Foundry stage profile. This is not a matched renderer cut measurement.

## What a player now gets

No player-facing behavior changes. The measured finding is harness/boot evidence: two native T4 attempts at the crowded Foundry stage profile never reached a live flight window. Both entered the Round 5 loading/draft path for `sector_helios_prime` and then produced no live world submissions, no worker timing windows, no pass/render split and no wave timing rows. The job cannot honestly name a renderer or simulation owner from these captures because there is no settled flight window to measure.

## What was checked and what it showed

Attempts preserved on disk:

- `C:\Users\Administrator\repos\SpaceFace\.devshots\vm-lanes\crowded-foundry-stage-a\raw.ndjson`
- `C:\Users\Administrator\repos\SpaceFace\.devshots\vm-lanes\crowded-foundry-stage-b\raw.ndjson`

The first attempt sat at the visible loading seam near 90% with high CPU for about eighteen minutes and was stopped after making no progress. The retry reached the same seam, repeated scheduling rechecks without gaining control, and was also stopped. The raw recorder was then analyzed offline with the existing `probe-owner-baseline --analyze-only` reader after supplying only the missing report envelope; no game was booted for that analysis.

Recovered row evidence:

| Attempt | recorder samples | recorder span | terminal mode/phase | live flight rows | worker windows | render-split rows | program creates after veil |
|---|---:|---:|---|---:|---:|---:|---:|
| `crowded-foundry-stage-a` | 1,167 | 68.75 s | `loading` / `draft` | 0 | 0 | 0 | 0 |
| `crowded-foundry-stage-b` | 1,192 | 63.73 s | `loading` / `draft` | 0 | 0 | 0 | 0 |

Both captures end their state timeline immediately after:

- `mode: menu -> loading`
- `phase: inactive -> draft`
- `sector: null -> sector_helios_prime`
- wave already set to `5` by the launch path

The recovered frame/callback rows do continue briefly after that transition, so the browser process was not completely frozen. Those rows are the stalled loading/draft seam, not the requested settled crowded-flight window; the separate long-task evidence below is much larger than the ordinary per-frame rows.

## Loading-seam evidence

The retry screenshots are suitable for visual diagnosis after all: attempt A preserves `000-title.png` through `009-loading.png`, and the final loading frame is the ordinary Swarm Foundry load screen at **90%**, label `Lighting the scene`, with the flight-control card visible. The screen is not black or missing its scene; the staged Foundry hall is already visible behind the progress UI.

The long-task recorder now names a more specific cost owner. Attempt A contains a **9.28 s** `SchedulerPostTaskCallback` in `src/render/compilePresentSlice.js` and repeated **5.53 s**, **10.33 s** and **8.03 s** blocking `src/core/backgroundPost.js` callbacks. Attempt B repeats the same pattern with multiple **1.7-9.93 s** blocking `backgroundPost` callbacks. During the same interval the program-owner scan keeps creating one or a few WebGL programs at a time: crucible warmup materials under `SF_CrucibleBoundedWarm` (`Material_Mechanical_ShadowEnamel`, `Material_Hull`, physical/standard variants) and then repeated rigid-batch specimen variants under `SF_RigidOpaqueBatchSpecimenWarm` (`SF_Shared_hull_textured_hull` and unnamed `MeshStandardMaterial` variants). Program totals climb into the 380-419 range while the load bar remains at 90%.

This does not prove every one of those compiles is unnecessary. It does prove the seam is still doing serialized multi-second shader/program warmup work on the visible loading path rather than reaching first playable control.

## Concrete blocker

The concrete blocker is **the Round 5 Foundry launch/loading seam**, specifically serialized shader/program warmup owned by `src/render/compilePresentSlice.js` and `src/core/backgroundPost.js`: control never reaches live flight, so pass timers and the draw census have no valid measurement window. The first concrete owner to inspect is the crucible/rigid-batch specimen warmup path (`SF_CrucibleBoundedWarm` and `SF_RigidOpaqueBatchSpecimenWarm`) that compiles physical/standard material variants one at a time behind the 90% `Lighting the scene` bar. Any settled-flight renderer attribution from these captures would still be fabricated.

## What is still wrong or unverified

- The raw drain only preserves about one minute of rows because the process was stopped before later drains; the longer stall is documented from the live run observation, not fully represented in retained rows.
- No pass timers, draw census, worst active pace or renderer CPU/GPU split exist for this job.
- The screenshots establish the visible 90% lighting seam, but no frame-after-control exists because control never arrives.
- This blocker is independent of the completed Round 12 tape measurements, the model-continuity evidence and the long-play soak; those jobs did reach live flight.
