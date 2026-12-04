# T4 native mobile-emulation release boot

Date: 2026-12-04
Route: built served release (`SPACEFACE_WEB_ROOT=build/web`), explicit `?tryAnyway=1`, real CDP touch emulation, one game lock per boot
Browser: native Windows Chromium executable `C:\devin\chrome\chrome-win64\chrome.exe` on the T4 VM
Raw evidence kept on VM disk: `.devshots/mobile-live/t4-native-release*/`, `.devshots/vm-lanes/t4-mobile-native*.log`

## Verdict

The release renders on the Windows/T4 Chromium path. Portrait stops at the rotation gate. The landscape probe timed out waiting for New Game. The final screenshot shows the HUD and 3D scene. The probe did not record the active game mode, so that frame could show the title backdrop with exposed HUD chrome.

Because the controlled New Game route was never reached, this run does **not** prove touch ship control, powers open/close, pause/resume, or Continue. Those remain unmeasured rather than failed.

## Boot observations

| boot | size | result |
|---|---:|---|
| portrait | 390x844 | stopped at the intended gate: “Turn your phone sideways to fly” |
| landscape | 844x390 | New Game visibility wait timed out after 180 s. The final frame shows hull/shield/heat, speedometer, radar legend, starfield, planet, and nebula. |

The production bundle exposed no `window.SF` debug handle. The probe used the DOM.

## Missing measurements

- Exact in-game GPU renderer string: not exposed by the production DOM; the browser executable was the VM's native Chromium and the scene rendered, but no ANGLE renderer receipt was capturable.
- First accepted renderer receipt: not exposed by the production DOM after the route blocker.
- Touch opens/closes powers: unmeasured.
- Touch drives ship: unmeasured.
- Pause/resume: unmeasured.
- Continue finish: unmeasured because the probe never reached New Game.

## Harness correction included here

`probe-mobile-flight.mjs` now honors `SF_CHROMIUM` for the native browser executable, supports `--try-anyway` by adding the existing explicit `tryAnyway=1` boot opt-in, and uses the short production debug-handle probe when `SPACEFACE_WEB_ROOT` is set. Without that correction the production run wasted the full ten-minute boot timeout waiting for a debug handle that production correctly never exposes.

## Next owner boundary

Repeat landscape on a clean release build with the failure snapshot. The published game mode, active screen, New Game button state, and touch deck establish whether the break is in route entry, screen visibility, or input actionability. When the ordinary title route opens, continue into the touch checks.
