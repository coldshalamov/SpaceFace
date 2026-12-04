# T4 native mobile-emulation release boot

Date: 2026-12-04
Route: built served release (`SPACEFACE_WEB_ROOT=build/web`), explicit `?tryAnyway=1`, real CDP touch emulation, one game lock per boot
Browser: native Windows Chromium executable `C:\devin\chrome\chrome-win64\chrome.exe` on the T4 VM
Raw evidence kept on VM disk: `.devshots/mobile-live/t4-native-release*/`, `.devshots/vm-lanes/t4-mobile-native*.log`

## Verdict

The release boots real WebGL flight imagery on the Windows/T4 Chromium path, but the existing mobile probe cannot currently reach its required New Game start. Portrait correctly stops at the rotation gate. Landscape passes that gate and later shows a live flight HUD, yet no visible main menu/New Game route appears, so the probe times out before it can start the controlled run. This is the first genuine route blocker.

Because the controlled New Game route was never reached, this run does **not** prove touch ship control, powers open/close, pause/resume, or Continue. Those remain unmeasured rather than failed.

## Boot observations

| boot | size | result |
|---|---:|---|
| portrait | 390x844 | stopped at the intended gate: “Turn your phone sideways to fly” |
| landscape | 844x390 | no title/New Game button became visible within 180 s; final frame already showed a live flight HUD with hull/shield/heat, speedometer, radar legend, starfield, planet, and nebula |

The landscape screenshot is real rendered 3D flight imagery, not a software-CI blank or a static error page. The production bundle correctly has no `window.SF` debug handle, so the probe was DOM-only.

## Missing measurements

- Exact in-game GPU renderer string: not exposed by the production DOM; the browser executable was the VM's native Chromium and the scene rendered, but no ANGLE renderer receipt was capturable.
- First accepted renderer receipt: not exposed by the production DOM after the route blocker.
- Touch opens/closes powers: unmeasured.
- Touch drives ship: unmeasured.
- Pause/resume: unmeasured.
- Continue finish: unmeasured; the unexpected already-in-flight state is precisely why the controlled New Game route could not be established.

## Harness correction included here

`probe-mobile-flight.mjs` now honors `SF_CHROMIUM` for the native browser executable, supports `--try-anyway` by adding the existing explicit `tryAnyway=1` boot opt-in, and uses the short production debug-handle probe when `SPACEFACE_WEB_ROOT` is set. Without that correction the production run wasted the full ten-minute boot timeout waiting for a debug handle that production correctly never exposes.

## Next owner boundary

The next concrete owner is release-route state, not touch input: determine why the built release route reaches flight without exposing the ordinary title/New Game flow to the probe. Only after that route is established can the existing probe measure the touch deck, powers, pause, rotation continuation, and Continue behavior.
