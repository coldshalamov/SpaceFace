# T4 native mobile current witness

Date: 2026-12-04
Source SHA: `8fe5092c8b88251a8c8e196c392abe469e812905` (fresh `build/web` production bundle)
Route: production `build/web` server, explicit `?tryAnyway=1`, one locked native landscape attempt
Browser mode: native Windows Chromium `C:\devin\chrome\chrome-win64\chrome.exe`, headless Playwright/CDP touch emulation, Android Pixel 8 UA, 844x390 CSS viewport, DSF 2, touch enabled
Raw evidence copied here: `design/program/vm-results/evidence/mobile-current-8fe509/`; originals remain under `.devshots/mobile-live/t4-mobile-title-current`

## Verdict

The previous title/New Game blocker is fixed in this build. The run reached the New Game screen, launched Adventure in 29.7 s, entered flight with the touch deck up, and completed pause/resume. 23/27 probe checks passed.

The ship did drive: the first short acceleration assertion sampled speed 0 too early, but the later powers-panel frame shows the player-visible speed numeral at 240 while the ship is firing. Because this is a production bundle with no `window.SF`, there is no accepted-world-input or accepted-renderer debug receipt; that distinction remains explicit.

The strongest unresolved product question is New Game hull-choice visibility/reachability in landscape. The first viewport shows pilot and difficulty but no hull picker; hull labels exist in the DOM. This probe did not scroll the New Game sheet, so it does not prove whether the picker is merely below the fold or unreachable.

## GPU/backend

Standalone same-mode WebGL probe, not a game boot:

- renderer: `ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11)`
- vendor: `Google Inc. (NVIDIA)`
- version: `WebGL 2.0 (OpenGL ES 3.0 Chromium)`

The production game exposed no `window.SF`; DOM and screenshots are the evidence.

## What passed

- title verbs visible and thumb-sized in landscape
- New Game opened after the title tap
- Launch visible; plain New Game entered Adventure rather than the physics toy
- launch → flight: 29.7 s
- touch deck up in flight (`mobileFlight=1`), no physics-lab rack
- HUD text clear of deck controls while idle
- stick appears under thumb and drives the visible thrust input (`mag=0.63`, `ly=-0.63`)
- boost latch, fade-out, neutral release, flick boost request
- gun hold, simultaneous fly+fire, independent aim/beam, no stuck input after release
- tether hold shows the reel ladder
- powers handle opens the ship-controls panel; pinned panel closes from open space
- pause opens, all pause verbs fit width, Resume returns to flight with the deck up

## Failed probe checks, classified

| Check | Classification | Evidence |
|---|---|---|
| New Game offers the three hulls as on-screen choices | unresolved product question | first viewport has no hull picker; DOM text includes `Hitch`, `Mule`, `Wasp` plus role labels; no scroll reachability was measured |
| hull accelerates | stale early sample, not a final input failure | `motion-observer` stayed speed 0 during the short early hold, but `15-flight-wheel.png` later shows speed 240 |
| lifting on a power requests it and closes the wheel | harness drift | probe looks for old radial `.mf-node`; current UI is the visible Ship controls grid. Power activation is unmeasured, not proven broken |
| every empty point can start the stick | harness selector gap | refused points are intentional controls such as `.sf-mt-details-button` and `.mf-boost`, not empty flight field |

## Visual receipts

- `evidence/mobile-current-8fe509/01-title.png` — landscape title
- `evidence/mobile-current-8fe509/02-new-game.png` — first New Game viewport, with hull picker absent from view
- `evidence/mobile-current-8fe509/10-flight-idle.png` — launch handoff / final system checks with deck visible
- `evidence/mobile-current-8fe509/11-flight-stick.png` — active stick and 63 thrust readout
- `evidence/mobile-current-8fe509/15-flight-wheel.png` — ship controls panel and speed 240 while firing
- `evidence/mobile-current-8fe509/20-pause.png` — mobile pause screen

## Limits

- Rotation and Continue were not reached in this single attempt.
- The run does not prove physical-phone behavior; it is native Chromium touch emulation on Windows/T4.
- Production has no debug handle, so input/worker acceptance and renderer receipts are inferred only from visible DOM/pictures, not `window.SF` truth.
