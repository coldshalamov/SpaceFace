# Again payload census — T4 native evidence

## What a player now gets

The resident Again path no longer spends a frame-paced scene inventory when no detached package payload can upload. In the ordinary native D3D11 sample the payload census was skipped in **1 ms** instead of costing **1,018 ms**, while the first visible hull, controls, and session boundary remained intact.

## What was checked and what it showed

- Base instrumented measurement: `live.sessionRecookPayloadCensus` **1,018 ms**, 80 textures / 206 geometries; no texture-refill or geometry-reattach rows ran.
- Candidate [PR #1169](https://github.com/coldshalamov/SpaceFace/pull/1169): census **1 ms**, skipped as `no-detached-uploads`; `live.sessionRecookPayloads` **1 ms**; `exact.current-sector` **8 ms**.
- Ordinary native sample: click→reveal **3,311 ms**, click→first submitted thrust **3,399 ms**, console/page/request errors **0**.
- Controlled frame remained an ordinary Round 1 opening with the player hull and HUD present.
- Remaining critical gate, not part of this payload span: `exact.seal` **1,160 ms**; focused instrumentation showed **1,061 ms** of that was waiting for three authored-upgrade/LOD promises. `exact.submission` was **340 ms** and `exact.residency` **145 ms**.
- A trial that merely made the census synchronous reduced it to 6–10 ms but did not improve end-to-end timing because the same required upgrade wait appeared in `exact.seal`; that trial was not shipped.

## What is still wrong or unverified

- The 3,000 ms Again target is still missed. The next evidenced owner is the exact-seal authored-upgrade/LOD settle, not payload rehydration.
- One baseline four-cycle soak hit a separate cycle-4 route timeout/opening-plan failure; the one-cycle candidate samples had zero console/page/request errors.
- Results are Windows/T4 D3D11 VM evidence only.

## Artifacts

- [Raw report bundle](https://app.devin.ai/attachments/e3ca66c3-c9d8-4549-a07c-8d9d5753d1b0/t4-again-payload-split-artifacts.zip)
- VM raw paths: `C:\Users\Administrator\repos\spaceface-current\.devshots\play-route\t4-again-payload-split-base-again\report.json`, `...\t4-again-payload-skip\report.json`, `...\t4-again-seal-legs\report.json`
