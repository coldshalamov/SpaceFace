# W2-PHONE-HUD-FLOOR — on a small window, every flight-HUD word renders at 14 px or larger, and the station's People tab stops collapsing

Seat: Claude builder (screens lane: flight-HUD style sources, the marker canvas, the station People layout). The design call is made below. Build exactly that. Commit by exact paths when your checks pass. Do not push.

Changes: the decided rule (CX-071, CX-121, CX-140, `HUD_TEXT_FLOOR_PX = 14` in `src/ui/hudSize.js`) is that no flight-HUD word renders under 14 px at any window size. `test/hud-text-floor.test.mjs` checks only the `--sf-hud-fs-*` tier variables. Text styled outside the tiers, or shrunk by a scale on its box, slips past it.

The lead measured rendered size (computed font size × the box's on-screen scale) on the bench at 844x390, on HEAD d5f4a9d56d4:
- `.sf-radar-objective-readout` ("◆ BEACON · 457 m"): **12 px**, styled at 12.
- `.sf-tell__kind` / `.sf-tell__hint` (the threat tell, "FLYBY · Break the beam"): **12.3 px**, styled at 12.
- Everything at the floor renders at 13.7-13.9 px: the power-rail key caps 1-5 and "RMB / F", the "Q More" cap, "457 m · ETA 13s", and the chart's "M · Chart". Each is styled at 14 inside a box that the window fit scales by about 0.98.

A cloud run of the real game at 844x390 measured lower still: "RMB / F" 12 px, the interact cap "E" 13 px, "8.7 km" 13 px. It also found the loose-rock marker line, which the marker canvas draws, at 12 px. That is the same mechanism with a smaller fit scale.

Station People tab (bar) at 844x390 (`--shot=station-bar --viewports=844x390`): the selected character's detail column collapses to about 45 px between the list and the portrait. "Captain Maera Vols" and "Hull Ghost" print one letter per line. The bench's own checks did not flag it; it shows in the PNG.

Number:
- Flight-HUD words rendering under 14 px at 844x390: 13 → 0.
- Station People detail text wrapping one letter per line at 844x390: yes → no.

Budget: 2 hours.

## Build (the design call; do not redesign it)
1. **The floor holds after the fit scale.**
   - Find the box that scales the flight HUD text below 1 at small windows: a `transform: scale`, `zoom` or `scale` on the cluster, power rail or chart, driven by `effectiveHudSize` / `--sf-hud-size` or a compact media step.
   - Fix it in one place. Either the fit scale applies to geometry only and text sizes are not scaled, or the tier variables in `hudSize.js` (the `HUD_TEXT_VARS_CSS` builder) are emitted as `max(14px / <scale>, …)`, so the rendered result stays ≥ 14.
   - Choose whichever the existing code makes one-place. No per-element patches.
2. **The two 12 px styles join the tiers.**
   - `.sf-radar-objective-readout` and `.sf-tell__kind` / `.sf-tell__hint` read a `--sf-hud-fs-*` variable (label or small tier). Delete their private sizes.
   - To fit a word, condense it (Archivo `font-stretch: 80%`) or drop a redundant word. Never go under 14.
3. **The marker canvas.** `src/ui/markerCanvas.js` draws the loose-rock marker line. Its font size in CSS px takes `HUD_TEXT_FLOOR_PX` as its minimum, divided by the same fit scale if the canvas sits inside the scaled box. It is multiplied by the device-pixel ratio as its other text already is.
4. **Station People at small windows.** At 844x390 the detail column keeps a readable minimum width: at least the width of its longest word at its size, and never one letter per line.
   - Use the layout's own tools: the portrait shrinks first, then hides below a height or width step, or the detail column stacks under the list.
   - Follow `design/frontend/STATION_STANDARD.md`. The 1600x900 picture must not change.
5. **Guard.** Add `test/hud-text-floor-elements.test.mjs`:
   - the radar objective readout and the threat tell read a `--sf-hud-fs-*` variable and carry no private font size;
   - the fit-scale mechanism keeps rendered text ≥ 14: assert on the emitted CSS expression, or on the computation in `hudSize.js`;
   - the marker canvas's minimum font is `HUD_TEXT_FLOOR_PX`.

## Rules
- Files:
  - the style sources these elements live in (find them with `git grep -n` on the class names above; likely `src/ui/views/hudStyles.js`, `src/ui/visorHudSkin.js`, `src/ui/powerRail.js`, the radar and threat-tell modules);
  - `src/ui/hudSize.js`;
  - `src/ui/markerCanvas.js`;
  - the station People (bar) layout file;
  - the new test.
- **Do not edit `src/ui/hud.js`.** Another builder is in it, and two builders committing one file by path sweep each other's changes. If a fix truly needs `hud.js`, stop at that item and report what it needs.
- zcode is in `main.js`, `canvasTextureStore.js`, `src/ui/screens/clips.js` and `src/ui/screens/flightFootageCapture.js`. Stay out of those.
- The title and settings focus order belong to the W1 title and settings work. Do not touch `mainMenu.js` or `src/ui/kit/dom.js`.
- No game boots and no captures. `ui-bench` stills are allowed for this job: one at a time, never in parallel.

## Checks
- Measure rendered sizes with the bench's script hook. This prints every visible word under 14 px with its class:
  ```
  node scripts/ui-bench.mjs --shot=flight --viewports=844x390 --probe="js:(() => { const out = []; for (const el of document.querySelectorAll('body *')) { const t = [...el.childNodes].filter(n => n.nodeType === 3 && n.nodeValue.trim()).map(n => n.nodeValue.trim()).join(' '); if (!t) continue; const r = el.getBoundingClientRect(); if (r.width < 1 || r.height < 1) continue; const s = getComputedStyle(el); if (s.visibility === 'hidden' || +s.opacity === 0) continue; const fs = parseFloat(s.fontSize); const sc = el.offsetHeight > 0 ? r.height / el.offsetHeight : 1; const px = Math.round(fs * sc * 10) / 10; if (px < 14) out.push(px + 'px ' + JSON.stringify(t.slice(0, 28)) + ' .' + String(el.className || '').split(' ')[0]); } return out.join(' | '); })()"
  ```
  - After your change, the only entries left are `.sr-only` text and `font-size: 0` glyph suppressors.
  - Run it at 844x390, 1280x720 and 1600x900, and with `--shot=mobile-flight --phone`.
- Open the PNGs before and after: `flight` at 844x390 and 1600x900, `mobile-flight --phone`, `station-bar` at 844x390 and 1600x900. Look at each one. The 1600x900 pictures must not change except for text size.
- `--walk` the `station-bar` screen.
- Run, through the watchdog only, at most 8 per call:
  `pwsh -NoProfile -File .devshots/codex/deep-review/safe-test.ps1 <files>`
  - `test/hud-text-floor.test.mjs`, `test/w2-short-hud.test.mjs` and the new guard;
  - every test `git grep -ln "markerCanvas\|hudSize\|sf-tell\|radar-objective\|station-bar\|stationBar" test` lists.
  - Anything red must be red on HEAD too (prove it), or be fixed.
- `node --check` on every touched file.
- `npm run -s check:type-floor` stays green.

## Report
Lead with done or not done. Give the commit sha(s), the probe output before and after at 844x390, the PNG paths, and anything you could not verify.
