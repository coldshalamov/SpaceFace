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

The recovered callback rows do continue briefly after that transition, so the browser process was not completely frozen. Maximum sampled callback cost in the retained rows was about 107 ms and maximum sampled render cost about 32 ms, but those rows are the stalled loading/draft seam, not the requested settled crowded-flight window.

## Concrete blocker

The concrete blocker is **the Round 5 Foundry launch/loading seam**: control never reaches live flight, so pass timers and the draw census have no valid measurement window. The owner to inspect first is the launch/admission path that sits between `mode: loading`, `phase: draft`, `sector_helios_prime` and the first playable Round 5 frame — not the renderer pass split. Any renderer attribution from these captures would be fabricated.

## What is still wrong or unverified

- The raw drain only preserves about one minute of rows because the process was stopped before later drains; the longer stall is documented from the live run observation, not fully represented in retained rows.
- No pass timers, draw census, worst active pace or renderer CPU/GPU split exist for this job.
- The retry did not produce a screenshot sequence suitable for visual diagnosis.
- This blocker is independent of the completed Round 12 tape measurements, the model-continuity evidence and the long-play soak; those jobs did reach live flight.
