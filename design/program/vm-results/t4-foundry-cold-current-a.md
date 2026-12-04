# T4 Foundry cold launch current A

## Result

One ordinary clean-master Foundry cold launch passed on native Windows/T4 at exactly 1280x720 through Chrome ANGLE/D3D11. The first uncovered world picture passed all current landmark checks — gatehouse, opening press throat, at least three throwables, and hearth rim — and trusted thrust was accepted after reveal. No console, page, or request errors were reported.

The measured critical path is still `render-pipelines` / `exact.current-sector`: 44.251 s of the 47.685 s launch-to-reveal wait. Inside it, `live.cook` took 37.631 s; within/overlapping that cook, `live.foundryFlightReserve` took 23.380 s, `cook.rockPools` took 13.250 s, and `cook.touchCompile` took 12.183 s.

- Measured source: `dd80bea09248e4a811d2786e76fe6b0c470ea333`
- Command shape: ordinary title -> Swarm setup -> Round 1 launch, `--route-only --swarm-launch-only --chromium-hardware`, 6 s title dwell and 4 s setup dwell, existing game lock
- Renderer: `ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11)`
- Raw evidence: [t4-foundry-cold-current-b.zip](https://app.devin.ai/attachments/08016aa6-0525-485d-ad56-2d4311a21fee/t4-foundry-cold-current-b.zip)

## First picture versus first accepted thrust

The launch click was at browser time 36.114 s after the 6.003 s actual title dwell and 4.001 s actual setup dwell.

| landmark | browser time | after launch click |
|---|---:|---:|
| first flight frame | 82.473 s | 46.359 s |
| first playable frame | 82.592 s | 46.478 s |
| veil lift | 83.727 s | 47.613 s |
| first uncovered world submission / reveal | 83.800 s | 47.685 s |
| trusted thrust input dispatch | 83.887 s | +0.087 s after reveal |
| first accepted thrust motion submission | 83.968 s | 47.854 s after click |

The accepted input path after the uncovered picture was fast: 87 ms reveal-to-input-dispatch and 82 ms input-to-motion-submission. The player-visible miss is therefore still pre-reveal preparation, not input acceptance.

## Critical stages and exact membership

| stage | duration | outcome / exact detail |
|---|---:|---|
| `render-pipelines` gate | 44.251 s | dominant boot gate |
| `exact.current-sector` | 43.204 s | resolved inside the render-pipeline gate |
| `live.cook` | 37.631 s | resolved |
| `live.foundryFlightReserve` | 23.380 s | 41/41 staged, 12/12 ships staged, 0 missing, 1 retained |
| `cook.rockPools` | 13.250 s | 96 roots, 2445 units, 2445 issued, 121 ready skips, 95 warm variants, 142 cold issues; issue 1.273 s, drain 11.848 s |
| `cook.touchCompile` | 12.183 s | 391 issued, 41 compile calls, 42 minted, 0 unlinked |
| `cook.fieldStock` | 8.380 s | 9 stamped, 0 rock variants, 0 keyed keys, 47 pool roots |
| `live.pendingPipelines` | 4.193 s | timed out but overlapped; 17 captured, 15 remaining |
| `live.postOpeningPipelines` | 2.031 s | depth skipped: `shadow depth disabled by active settings`; depth subjects 0 |
| `exact.residency` | 0.658 s | resolved |
| `opening.postResources` | 0.511 s | bloom route |
| `exact.submission` | 0.310 s | resolved |

Exact `cook.rockPools.issuedRoots` membership:

```text
SF_CrucibleBoundedWarm:192
detached:31
SF_AsteroidLeafPrewarm:5
GLTFKit_InstancePool_SF_K0_KESTREL_BORROWED_TIME_V4_LOD0_Beacon_Amber_beacon_0:2
GLTFKit_InstancePool_SF_K0_KESTREL_BORROWED_TIME_V4_LOD0_Lights_Cyan_0:2
GLTFKit_InstancePool_SF_WHOLESHIP_ASHLINE_DART_LOD0_MOTION_HULL_CORE_Lights_Cyan_0:1
GLTFKit_InstancePool_SF_WHOLESHIP_ASHLINE_DART_LOD1_MOTION_HULL_CORE_Lights_Cyan_0:1
GLTFKit_InstancePool_PlaceProp_place_rock_slag_pebble_0_0:1
GLTFKit_InstancePool_PlaceProp_place_rock_slag_pebble_1_0:1
GLTFKit_InstancePool_PlaceProp_place_rock_slag_pebble_2_0:1
```

## First-uncovered landmark inspection

The first-uncovered projection probe ran before any `KeyW` camera switch. It observed Foundry Round 1 in flight, viewport 1280x720 and world raster 1280x720 on the bloom path. All four hard checks passed.

The cold-launch probe's own `02-swarm-reveal.png` is captured only after the separate trusted `KeyW` control input, so it is not valid evidence for the establishing-camera tally inspection. I therefore ran a second ordinary title -> Swarm -> Launch round 1 inspection that never pressed `KeyW`; its pre-input frame and scene query are in `t4-foundry-tally-inspect-a/` in the archive.

| landmark | screen position | inspection |
|---|---|---|
| opening press throat | x=589.1, y=139.6 in the first-uncovered projection | Projection and clear-rect check passed. The press/throat structure is visible in the pre-input frame, with the transient threat banner still overlapping the upper throat area. |
| gatehouse door point | x=845.9, y=254.6 | Projection and clear-rect check passed. |
| throwables | 3 in the clear rect, 4 total observed | Passed. |
| hearth rim | rim edge intersects clear rect | Passed. |
| gatehouse-roof tally board | x=932.53, y=219.90 for the board center in the pre-input scene query | Passed visually: the board is mounted, visible, on-screen, and clearly reads as a large gold round digit with lamp rows on the gatehouse roof. |

The supplemental scene query confirms `Kiln's tally board` is visible with local position `[-354, 56.5, 260]`, world position `[-2254, 56.5, -2200]`, a 512x256 canvas texture, and the gatehouse roof visible. No first-frame tally mounting or visibility defect is evidenced.

## Caveats

- This was one matched cold sample, not a distribution.
- No baseline source overlay was used; the measurement is clean current master `dd80bea09248e4a811d2786e76fe6b0c470ea333`.
- `live.pendingPipelines` still reports a timeout with 15 remaining pipelines, but it is explicitly overlapped and did not prevent the passed first picture or control receipt.
- Depth preparation did not run because active settings disable shadow depth; no depth cost is claimed.
