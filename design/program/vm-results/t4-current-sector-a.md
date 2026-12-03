# Exact current-sector launch cook — t4-current-sector-a

Lane 1 · clean current-master cold Foundry trace · native T4 D3D11 · 1280 × 720

## What the player saw

On this VM a completely clean current-master boot still keeps the ordinary Foundry loading veil closed for about **55 seconds** after Launch. The first controlled, world-submitted thrust arrived **55.453 s** after the Launch click. The controlled frame is a real 1280 × 720 bloom raster with the player, HUD, arena floor, threat label, and an incoming Wasp visible.

![First controlled Foundry frame](https://app.devin.ai/attachments/3f6d88e8-17d8-4309-9e5a-e613aed47a89/02-swarm-reveal.png)

## Run

- Checkout: `6e9e2c238fa400dab9aff5ef474aa682feb3e519` (`master` at measurement time)
- Boot dependency check: `6e9e2c238f: checked 3669 browser and worker files, 0 missing, 0 invalid`
- Route: ordinary title → Swarm setup → Foundry round 1, no source overlays or compatibility shims
- Requested dwell: 6,000 ms title, 4,000 ms setup; observed harness dwell fields: 8,324 ms title, 4,003 ms setup
- Browser renderer: `ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11)`
- Host: Windows Server 2022, Intel Xeon Platinum 8259CL, 8 logical cores, 32 GiB RAM, NVIDIA T4 driver 596.86
- Game lock: used; one browser/game instance
- Raw captures: [t4-current-sector-a-artifacts.zip](https://app.devin.ai/attachments/99d0a0e2-95f2-47c8-96be-5af68bd42650/t4-current-sector-a-artifacts.zip); original files retained under `.devshots/play-route/t4-current-sector-a/` on the VM disk

## Player-visible timing

| Boundary | Result |
|---|---:|
| Launch click → revealed flight DOM | 55.222 s |
| Launch click → first controlled submitted thrust | **55.453 s** |
| Reveal → KeyW dispatch | 0.036 s |
| KeyW dispatch → world-submitted motion | 0.195 s |
| Flight veil wait | 54.849 s |
| First playable frame before DOM reveal | 1.287 s earlier |

Render preparation before reveal accounts for most of the launch wait. The single observed KeyW-to-motion interval was 195 ms. This sample exceeded the 50 ms release target, and the p95 requires repeated inputs.

## Cook overlap inside `render-pipelines` / `exact.current-sector`

Ledger intervals are reconstructed as `end = t`, `start = t - ms` relative to opening-cook begin.

| Step | Interval (s) | Duration | Evidence |
|---|---:|---:|---|
| `exact.current-sector` | 0.001–50.057 | **50.057 s** | resolved; budget 360 s |
| `live.foundryFlightReserve` | 1.638–28.615 | **26.977 s** | wave 1, target/staged 41/41, ships 12/12, missing 0 |
| `live.cook` | 3.042–45.198 | **42.156 s** | resolved |
| overlap of reserve with live cook | 3.042–28.615 | **25.573 s** | 94.8% of the reserve duration overlaps live cook |
| `cook.touchCompile` | 5.881–17.753 | 11.872 s | 331 subjects, 37 compile calls, 21 minted |
| `cook.fieldStock` | 20.636–29.977 | 9.341 s | 42 pool roots; overlaps the reserve tail |
| `cook.rockPools` | 30.812–45.198 | **14.386 s** | 2,418 units, 2,418 issued, drain 12.639 s |
| `live.postOpeningPipelines` | 46.280–49.900 | 3.620 s | 2,160 color subjects/touched |
| `exact.submission` | 50.168–50.541 | 0.373 s | resolved |
| `opening.postResources` | 50.702–51.377 | 0.675 s | bloom |
| `exact.residency` | 50.542–51.409 | 0.867 s | resolved |

The important overlap is real: `live.foundryFlightReserve` starts before `live.cook` and 25.573 s of it runs inside the cook interval. That overlap does **not** open the gate earlier because the first-picture contract explicitly waits for the reserve before lifting the veil. After the reserve resolves at 28.615 s, `live.cook` still runs another **16.583 s**, dominated by `cook.rockPools` at **14.386 s**.

`cook.rockPools` is the clearest repeated piece of work: it issued **2,418** pool units, recorded **2,043** issue-dedupe skips and **2,151** hidden-touch skips, and spent **12.639 s** draining. Its largest issuer was `SF_CrucibleBoundedWarm` with 192 issued rows, followed by detached warms and instance-pool variants.

## Runnable candidate / owner

Owner: `src/render/renderer.js` / the presentation-GPU layer (`src/render/AGENTS.md` names `renderer.js`, `precompile.js`, `adaptiveQuality.js`, and `lod.js` as frame/hitch/quality owners).

Runnable candidate: attack `cookLiveSceneGpu`'s `cook.rockPools` admission tail before changing the reserve contract. The evidence supports either deduping/culling hidden pool units before the 12.6 s drain or moving genuinely non-first-picture pool warm work into the already-existing deferred first-picture tail. Do not simply parallelize `live.foundryFlightReserve` further: it is already almost entirely overlapped with `live.cook`, yet still blocks reveal because it is awaited.

## Visual and route checks

- `SWARM_REVEAL`: passed; player true, bodies 15, raster 1280 × 720.
- `SWARM_LAUNCH_TO_CONTROL`: passed as a measurement; 55.453 s.
- `CHROMIUM_HARDWARE`: passed on Tesla T4/D3D11.
- `NO_CONSOLE_ERRORS`: passed; zero console errors, page errors, failed requests, and HTTP errors.
- `FOUNDRY_FIRST_SCREEN`: failed its landmark gate. In the inspected frame the world and actors are present, but the projected landmark expectations do not fit the opening composition: gatehouse is offscreen right (`x=1348` in a 1280-wide viewport), press throat is near the top edge (`y=30`), only one of four throwables is inside the clear rectangle, and the hearth-rim points are offscreen below. This run used the earlier cold-launch verifier, which scored the landmarks after KeyW could dismiss the wide opening camera. These coordinates describe the scored view. Commit `665db772c1` samples the first uncovered submission before that input. Opening-composition acceptance remains pending on that verifier.

## Setup note

The first attempt failed before game boot because the harness was pointed at a non-existent stock Chrome path. No game or compatibility shim was involved. After correcting `SF_CHROMIUM` to the VM browser (`C:/devin/chrome/chrome-win64/chrome.exe`), the clean committed boot check and measurement above ran successfully.
