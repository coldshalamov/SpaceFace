# Player-truth verdict: FAIL — gauntlet-cryo-graveyard

- Mode: gauntlet · arena Cryo Graveyard · seed 4242 · build 521329e088 (dirty)
- Source overlay: uncommitted candidate · base 521329e0881cf3385dc84213c5dc0dd1eae53b91 · digest 76c95534aafabb6733f965e753eeb2cefdf231be45a5283c528bb04b77363308
- Source at start: 521329e088 · scripts/annotate-texture-library.mjs, scripts/audit-degenerate-textures.mjs, scripts/build-sg04-release-assets.mjs, scripts/check-asset-reachability.mjs, scripts/fleet-look.mjs, scripts/lib/releasePackaging.mjs, scripts/lib/smoothProbeRaster.mjs, scripts/probe-browser-combat-packets.mjs, scripts/probe-smooth-electron.mjs, scripts/recover-texture-library.mjs, src/audio/audioSystem.js, src/audio/bombAudio.js, src/audio/masslineInstrument.js, src/audio/synth.js, src/audio/voiceBudget.js, src/combat/stuntProjectileEvidence.js, src/core/physics.js, src/data/audioRecipes.js, src/data/nocturneLighting.js, src/main.js, src/render/fleetLook.js, src/render/nocturne/content.js, src/render/partsLibrary.js, src/render/pickupMotionPresentation.js, src/render/renderPackageManifest.js, src/render/renderer.js, src/render/shipMicroMotion.js, src/render/thruster/ribbon/contrailTrail.js, src/render/thruster/ribbon/plasmaRibbons.js, src/render/thruster/systems/eventLight.js, src/render/thruster/systems/familyFleet.js, src/render/thruster/systems/plasmaStream.js, src/render/vfx.js, src/render/vfx/effectsCause.js, src/render/visualFactory.js, src/render/visualOverrides.js, src/systems/collisionConsequences.js, src/systems/combat.js, src/systems/mining.js, src/systems/swarmSupply.js, src/ui/bootMediaPlayback.js, src/ui/loadingPresenter.js, src/ui/screenManager.js, src/ui/screens/mainMenu.js, src/ui/uiRoot.js, styles/deckplate.generated.css, styles/intro.css, styles/station.css, styles/ui.css, scripts/capture-cx086-filmstrip.mjs, src/audio/massAwareSound.js, src/core/pickupKind.js, src/render/thruster/hullBanking.js, src/render/thruster/thrusterAllocator.js
- Source at end: 521329e088 · scripts/annotate-texture-library.mjs, scripts/audit-degenerate-textures.mjs, scripts/build-sg04-release-assets.mjs, scripts/check-asset-reachability.mjs, scripts/check-retail-boot.mjs, scripts/fleet-look.mjs, scripts/fleet/refresh-material-inventory.mjs, scripts/lib/releasePackaging.mjs, scripts/lib/smoothProbeRaster.mjs, scripts/probe-browser-combat-packets.mjs, scripts/probe-smooth-electron.mjs, scripts/recover-texture-library.mjs, src/audio/audioSystem.js, src/audio/bombAudio.js, src/audio/masslineInstrument.js, src/audio/synth.js, src/audio/voiceBudget.js, src/combat/stuntProjectileEvidence.js, src/core/physics.js, src/data/audioRecipes.js, src/data/nocturneLighting.js, src/main.js, src/render/fleetLook.js, src/render/nocturne/content.js, src/render/partsLibrary.js, src/render/pickupMotionPresentation.js, src/render/renderPackageManifest.js, src/render/renderer.js, src/render/shipMicroMotion.js, src/render/thruster/ribbon/contrailTrail.js, src/render/thruster/ribbon/plasmaRibbons.js, src/render/thruster/systems/eventLight.js, src/render/thruster/systems/familyFleet.js, src/render/thruster/systems/plasmaStream.js, src/render/vfx.js, src/render/vfx/effectsCause.js, src/render/visualFactory.js, src/render/visualOverrides.js, src/systems/collisionConsequences.js, src/systems/combat.js, src/systems/mining.js, src/systems/swarmSupply.js, src/ui/bootMediaPlayback.js, src/ui/loadingPresenter.js, src/ui/screenManager.js, src/ui/screens/mainMenu.js, src/ui/uiRoot.js, styles/deckplate.generated.css, styles/intro.css, styles/station.css, styles/ui.css, scripts/capture-cx086-filmstrip.mjs, src/audio/massAwareSound.js, src/core/pickupKind.js, src/render/thruster/hullBanking.js, src/render/thruster/thrusterAllocator.js
- Renderer: ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver) — SOFTWARE GL (SwiftShader): absolute frame times are software-renderer evidence, graded only against --baseline
- Opening effect warm: not run (no receipt) · KHR_parallel_shader_compile no · software GPU
- Browser: headless Chromium 149.0.7827.55 · 1120x720 · 2026-12-02T16:14:51.628Z
- Performance context: unmarked/contended development host · diagnostic-only · observer: 3 render/readback passes every 24 frames; screenshots every 2000 ms, included in measured wall time
- Run: 163 s wall, 0 s of play sim time, 98 frames sampled, 1 screenshots · player script: idle 6 s → thrust/yaw probes → kiting fighter: RMB select a reachable hostile, track its visible lead pip or hull while firing, hold 230–400 u range, burn away from packs, chase a fresh public radar bearing with sustained forward thrust and aligned boost, reposition after selection misses, latch every 7th beat; probes + shots at every round start · public gameplay admission; no probe-owned invulnerability toggle
- Stopped: harness/route error: locator.click: Timeout 30000ms exceeded. [chrome exit null signal none | free memory 11886 MiB / 32277 MiB | dmesg unavailable: spawnSync dmesg ENOENT]
- Host pressure: dmesg unavailable: spawnSync dmesg ENOENT

| Check | Result | Measured | Threshold |
|---|---|---|---|
| route | **FAIL** | intro-not-shown → main menu | every step through public controls |
| round_resolution | **UNKNOWN** | — | finite quota materialized and resolved, and ≥1 input (src/systems/survivalWave.js _checkCleared and survivalWavePlanner.js: scheduled Gauntlet cohort resolves before native cleanup; no duration floor) |
| kills_before_input | **n/a** | — | 0 |
| reward_before_input | **n/a** | — | 0 |
| spawn_motion | **UNKNOWN** | — | 0 bodies >8 u/s |
| player_control | **UNKNOWN** | — | thrust Δv≥3 u/s · yaw Δ≥0.2 rad |
| tumble | **UNKNOWN** | — | — |
| player_ship | **UNKNOWN** | — | ≤0.5% frames |
| lod_churn | **UNKNOWN** | — | 3 |
| popping | **UNKNOWN** | — | ≤6/min |
| readability | **UNKNOWN** | — | separation ≥1 |
| vfx_coverage | **UNKNOWN** | — | p95 ≤0.25 |
| backdrop_coverage | **UNKNOWN** | — | threats over bright backdrop p95 ≤30% |
| loadout | **UNKNOWN** | — | 0 irrelevant · 0 undescribed · 0 silent swaps |
| frame_time | **UNKNOWN** | — | — |
| round_transitions | **UNKNOWN** | — | ship whole · probes answer · in plane, first 8 s of each round |
| rounds_reached | **n/a** | — | — |
| crucible_realm | **UNKNOWN** | 0/0 Adventure frames · armory n/a | 0 Adventure frames · armory > 0 offers |
| sim_stalled | **n/a** | — | ≥0.5 s sim per 60 s wall while phase is active and not loading |
| play_interrupted | **n/a** | — | flight HUD only during active play; a screen the script did not open fails |
| offscreen_marker | **n/a** | — | one screen-edge marker while a hostile is off-screen; none while every hostile is in frame; the side matches that hostile |
| first_hour_budget | **n/a** | — | latch ≤60s · raid ≤180s |

## Worst offenders
- **route** (FAIL) — stalled at route: harness/route error: locator.click: Timeout 30000ms exceeded. [chrome exit null signal none | free memory 11886 MiB / 32277 MiB | dmesg unavailable: spawnSync dmesg ENOENT]
  - route: harness/route error: locator.click: Timeout 30000ms exceeded. [chrome exit null signal none | free memory 11886 MiB / 32277 MiB | dmesg unavailable: spawnSync dmesg ENOENT]
- **round_resolution** (UNKNOWN) — no round started
- **spawn_motion** (UNKNOWN) — no spawn moment recorded
- **player_control** (UNKNOWN) — no control probe ran
- **tumble** (UNKNOWN) — too few play frames
- **player_ship** (UNKNOWN) — too few play frames
- **lod_churn** (UNKNOWN) — too few play frames sampled
- **popping** (UNKNOWN) — too few play frames
- **readability** (UNKNOWN) — not enough on-screen samples per class (enemy 0, asteroid 0, projectile 0, pickup 0; need 5); capture coherence: 0 body samples rejected for capture-motion, identity/visibility changes, or HUD occlusion; 0 screenshots lack a recorded capture interval; body/player coverage uses native opaque ID/depth pixels, radius-box overlap remains diagnostic
- **vfx_coverage** (UNKNOWN) — too few VFX scans · skipped 0
- **backdrop_coverage** (UNKNOWN) — no per-pixel splits sampled · skipped 0
- **loadout** (UNKNOWN) — loadout screen not audited
- **frame_time** (UNKNOWN) — too few frames
- **round_transitions** (UNKNOWN) — no round after round 1 was reached
- **crucible_realm** (UNKNOWN) — sectors seen: n/a

## Files
- verdict: `design\program\player-truth\gauntlet-cryo-graveyard\verdict.md`
- contactSheet: `design\program\player-truth\gauntlet-cryo-graveyard\contact-sheet.jpg`
- json: `design\program\player-truth\gauntlet-cryo-graveyard\verdict.json`
