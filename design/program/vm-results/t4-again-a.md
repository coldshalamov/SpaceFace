# CX-024 Again soak — T4 native D3D11

Lane 1 result for `cx-024-again-soak` on the Windows/T4 VM.

## What a player now gets

Ten ordinary Again clicks in one Foundry session all reached flight and submitted thrust. None met the 3,000 ms target: median click-to-first-submitted-thrust was **3,450 ms**, worst **5,229 ms**. Input itself was not the bottleneck once the veil lifted; input-to-motion-submission stayed between **57 ms and 114 ms** in every cycle. The remaining miss is the pre-reveal restart gate.

## What was checked and what it showed

- Checkout measured: `4fe0768fc3d97680f651863f9cdf55c3ec45f6af`.
- Command: `node scripts/run-vm-lane.mjs --job=cx-024-again-soak --backend=d3d11 --label=t4-again-a`.
- Route: ordinary Swarm setup, native Chromium WebGL through `ANGLE (NVIDIA, NVIDIA Tesla T4, Direct3D11)`, 1280×720, game lock.
- Boot check before launch: 3,669 browser/worker files, 0 missing, 0 invalid.
- Console/page errors: 0. Failed requests: 0.

| Cycle | Click→reveal ms | Click→submitted thrust ms | Input→submission ms | Asset request starts | Programs created | Shader compile calls | Result |
|---:|---:|---:|---:|---:|---:|---:|---|
| 1 | 5,132 | 5,229 | 81 | 1 | 4 | 8 | submitted |
| 2 | 4,383 | 4,466 | 69 | 5 | 0 | 0 | submitted |
| 3 | 3,906 | 3,975 | 57 | 0 | 1 | 2 | submitted |
| 4 | 3,755 | 3,855 | 86 | 0 | 0 | 0 | submitted |
| 5 | 3,156 | 3,229 | 61 | 0 | 0 | 0 | submitted |
| 6 | 3,496 | 3,615 | 107 | 3 | 0 | 0 | submitted |
| 7 | 3,064 | 3,188 | 114 | 0 | 0 | 0 | submitted |
| 8 | 2,955 | 3,036 | 68 | 4 | 0 | 0 | submitted |
| 9 | 3,218 | 3,285 | 57 | 0 | 0 | 0 | submitted |
| 10 | 3,132 | 3,226 | 85 | 0 | 0 | 0 | submitted |

Asset request starts are browser request starts and include cache-served requests. Shader counts are page WebGL API calls during click-through-thrust.

### First restart evidence

The slowest restart, cycle 1, spent **1,558 ms** in `live.sessionRecookPayloads` inside a **1,577 ms** `exact.current-sector`; after that the exact restart path still paid `exact.seal` 122 ms, `exact.capture` 66 ms, `exact.submission` 470 ms, and `exact.residency` 270 ms before reveal. Its click-through-control window also minted 4 programs / 8 shader-compile calls and started 1 asset request.

Later restarts mostly did not compile programs: cycles 4–10 except cycle 3 had zero create-program and zero compile-shader calls. Cycles 2, 6, and 8 still started 5, 3, and 4 asset requests respectively without minting programs, so those repeats are package/payload or cache work rather than fresh shader links.

### Fastest and slowest controlled frames

Slowest (cycle 1, 5,229 ms):

![Slowest Again controlled frame](https://app.devin.ai/attachments/fbd6674b-6996-4ea2-b1a5-0cecd6ef1f83/04c-again-controlled-01.png#w=1280&h=720)

Fastest (cycle 8, 3,036 ms):

![Fastest Again controlled frame](https://app.devin.ai/attachments/dadc7e01-ac62-4283-b69b-15f51d580b76/04c-again-controlled-08.png#w=1280&h=720)

Both frames are ordinary Round 1 openings: doors open, the player ship is present and already thrusting, the Wasp threat card/radar contacts are present, and the HUD is complete. I did not see a missing-scene or fallback visual difference that explains the timing gap. The speedometer difference follows the capture moment after input, not a visual failure.

## What is still wrong or unverified

- Every restart still misses the 3,000 ms target. Even with zero shader compile calls, the best cycle was 3,036 ms, so the persistent miss is not explained by program relinks alone.
- The first restart has a concrete payload-recook cost (`live.sessionRecookPayloads`, 1,558 ms) plus small fresh shader work. The later-cycle residual is the restart gate/seal path, but this probe does not keep per-cycle cook ledgers beyond cycle 1.
- The raw probe records counts but not the identities/URLs of the small number of cache-served asset requests or the minted program keys. That is a probe evidence gap; the exact filenames could not be truthfully named from this run.
- These are T4/D3D11 results on the VM only, not owner-laptop or Intel-iGPU verdicts.

## Artifacts

- [Raw capture bundle](https://app.devin.ai/attachments/106c014c-0bce-41f3-be40-7ec776e9ff32/t4-again-a-artifacts.zip) (report JSON and all controlled-frame PNGs)
- VM raw report path preserved on disk: `C:\Users\Administrator\repos\spaceface-current\.devshots\play-route\t4-again-a-again\report.json`
- Runner summary preserved on disk: `C:\Users\Administrator\repos\spaceface-current\.devshots\vm-lanes\t4-again-a\summary.md`
