# T4 Adventure front continuity — current master

Date: 2026-12-04
Source SHA: `8fe5092c8b88251a8c8e196c392abe469e812905`
Route: ordinary title `New Game → Launch`, Adventure, native headless Chromium on Windows/T4
Viewport: 1280x720
GPU renderer: `ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11)`
Command shape: one locked `probe-asteroid-appear --headless --ordinary-title --width=1280 --height=720 --flight-ms=175000` run
Raw artifact kept on VM disk: `.devshots/asteroid-appear/2026-12-04T06-16-07-345Z.json` plus five tied screenshots in the same folder

## Verdict

The first-flight-hold fix is a real improvement for the prior rescue-rock family: 168/168 live rescue-rock episodes drew on time, with zero late, left-undrawn, or removed-undrawn cases. Optic stone/diamond episodes were also clean.

Live promotion root continuity is still not clean. Seven common rocks promoted during the run. Two promoted rocks (`431`, `417`) had clean first live draws and no undrawn episodes; one (`395`) drew 782 ms late through the promotion; two (`423`, `415`) drew live but later had short undrawn episodes; and two (`403`, `412`) never drew after promotion before leaving the frustum, for 5.090 s and 5.777 s respectively.

The concrete owner is now instanced-pool submission/admission for newly promoted common rocks, not mesh construction, root visibility, or camera/frustum eligibility.

## Run totals

- accepted frames: 3172
- context losses: 0
- episodes: 2703
- counts: 2697 on time, 1 late, 4 left undrawn, 1 removed undrawn
- rescue rock live: 168/168 on time; no miss reasons
- optic stone live: 713/713 on time
- optic diamond live: 265/265 on time
- common dormant: 1220/1221 on time; one 782 ms late `poolNotSubmitted`
- common live: 299/304 on time; four left undrawn; reasons were 33 `noMesh` frames and 91 `poolNotSubmitted` frames
- blink counts: 95 live common-rock blinks (94 `poolNotSubmitted`, 1 `noMesh`), 25 within 1 s of promotion; 4 dormant common-rock blinks, all `poolNotSubmitted`

## Promotion outcomes

| id | first live draw | residual |
|---:|---|---|
| 423 | on time | one `noMesh` frame, then `rowOrEntityGone` after 114 ms, 1.180 s after promotion |
| 415 | on time | one `poolNotSubmitted` frame, left frustum after 91 ms, 5.003 s after promotion |
| 395 | 782 ms late | seven `poolNotSubmitted` frames during the promotion episode, then drew |
| 431 | on time | none |
| 403 | never before exit | 44 consecutive undrawn frames / 5.090 s, `poolNotSubmitted` |
| 412 | never before exit | 46 consecutive undrawn frames / 5.777 s, `poolNotSubmitted` |
| 417 | on time | none |

## Owner evidence for 403/412

Both rocks entered their post-promotion live episodes at distance 20 m with the root already present, visible, and recorded in-frustum at zero offset from the entity. Their leaf mesh existed, was visible, and was adopted into a pool leaf. The first sample had:

- `firstReason=poolNotSubmitted`
- `geometryPending=false`
- `pipelinesPending=true`
- `sfAdmittedOnce=false`
- `membership.adopted=true`, `membership.submittedIndex=-1`, `membership.variant=-1`
- mesh scan: one visible adopted mesh, zero hidden meshes
- mesh-build queue: 0 in the lane samples around promotion
- pipeline subjects still high and rising around promotion (223 at 108,677 ms for 403; 225 at 108,968 ms for 412)
- lane `queuePos` for both ids: `-1`

This means the missing picture is not a missing mesh root and not a camera-frustum miss. The pool leaf exists but is not included in a submitted instanced draw. The admission/pool-submission path is still behind pipeline preparation/admission at the moment of promotion.

## Other residuals

- `866` had a 3.117 s `noMesh` live episode; at its first sample there was no root and zero meshes while ambient compile was at `compile:1255`.
- `423` had one `noMesh` frame followed by `rowOrEntityGone`; this is a separate root/row continuity residual, not the dominant cost.
- The screenshots tied to frames 1275–1332 are preserved on disk; frame 1302 shows the same sampling instant where `866` was `noMesh` and `403`/`412` were `poolNotSubmitted`.

## What this does not prove

This does not rollback the first-flight-hold improvement: the direct-authored rescue-rock family is clean in this run. It also does not prove a shader-runtime defect by itself. It proves the next owner boundary: newly promoted common rocks can already have a visible adopted pool leaf while remaining absent from the submitted instanced draw for seconds.
