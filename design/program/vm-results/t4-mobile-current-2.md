# T4 native mobile landscape witness (current master)

Source `1b0bf36c1f5859a6d93d68d490f7dfaf7caee626`; Windows/T4, NVIDIA driver 596.86. One native landscape built-release attempt ran through `scripts/probe-mobile-flight.mjs --land --try-anyway` under the game lock at 844×390 with the T4 Chromium executable. A matching lightweight WebGL probe reports `ANGLE (NVIDIA, NVIDIA Tesla T4 (0x00001EB8) Direct3D11 vs_5_0 ps_5_0, D3D11)`. This is Chromium mobile emulation evidence, separate from a physical phone.

Raw run remains at `.devshots/mobile-live/t4-mobile-current-2/` on the VM. Selected raw evidence is copied under `evidence/mobile-current-2-t4/`.

## Result

The title route works. New Game opened, Launch remained on screen, and the run reached ordinary Adventure flight in **22.5 s** with the touch deck up. **23/28** probe checks passed. The ship turned and accelerated, boost latch, flick, gun, combined fire/flight, tether reel, powers-panel open/pin/close, pause open, and pause horizontal fit all passed.

## Product-facing findings

1. **Hull choice is still not demonstrated in the first landscape New Game viewport.** `02-new-game.png` shows pilot name, difficulty, Back, and Launch, but no visible hull choice. The DOM probe saw six hull text nodes (`Hitch`, `Mule`, `Wasp`, plus duplicate long/semantic labels), so the exact probe count assertion is not clean; the visual reachability question belongs to the New Game mobile layout/turntable owner.
2. **Pause opens but Resume did not return to flight.** The probe opened pause, found all pause verbs horizontally inside the width, tapped the computed Resume center, and 1.5 s later still read only `["pause"]`. `20-pause.png` shows the lower pause action area clipped at the bottom of the 390 px-high landscape viewport. Owner boundary: pause-screen mobile vertical fit/scroll or Resume hit-target placement, not the pause open path.

## Probe-evidence boundaries

- `stick appears under the thumb and drives thrust` failed only on the probe's axis readout: the visual stick was active at magnitude 0.63, and the independent motion witness shows speed **0 → 24** with hull rotation **1.571 → -0.029**. The probe fell back to desktop/live-input axes (`rx≈1`, `ly=0`) because the current mobile bridge axes are not exposed at its old read path. Treat this as a probe readout gap, not a failed drive.
- Power activation remains **unmeasured**, not proven broken. The current UI opens the ship-controls powers panel, while the probe still swipes toward the old radial `.mf-node[data-index="1"]` target and then looks for a “requested” toast.
- The empty-point grid hits actual visible controls (`sf-mt-details-button`, `mf-boost`) at several coordinates. Those are probe grid/classification misses, not proof that empty space cannot start the stick.

## Evidence

- `evidence/mobile-current-2-t4/report.json`
- `evidence/mobile-current-2-t4/motion-observer.json`
- `evidence/mobile-current-2-t4/02-new-game.png`
- `evidence/mobile-current-2-t4/10-flight-idle.png`
- `evidence/mobile-current-2-t4/11-flight-stick.png`
- `evidence/mobile-current-2-t4/15-flight-wheel.png`
- `evidence/mobile-current-2-t4/20-pause.png`
- `evidence/mobile-current-2-t4/gpu-probe.json`

## Decision

Do not resurrect the title-route blocker: ordinary native mobile emulation now reaches flight. The next mobile product owner is the landscape New Game hull picker / pause vertical fit. Before measuring power activation or stick axes again, update the probe to the current ship-controls panel and current mobile-bridge truth surface.
