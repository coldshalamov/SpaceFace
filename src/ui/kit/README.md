# `src/ui/kit/` — the frontend kit's JS

Authority: `the retired direction sheet (git history)`, then `the retired kit spec (git history)`.
The CSS half is `styles/kit.css` (linked last in `index.html`). Screens import from `./index.js`.

| Module | Spec | What it does |
|---|---|---|
| `motion.js` | §7 | `settle`, `stamp`, `cut`, `reducedMotion`. Every settle is 140 ms, named by the state that started it, cancellable; reduced motion (`html.sf-reduce-motion` or the system setting) is a plain cut. |
| `temperature.js` | §5 | `setTemperature`, `deriveTemperature`, `bindTemperature`. Reads `document.body.dataset.kScreen` (written by `screenManager.syncVisibility`), `state.player.heat` (wanted at the WANTED threshold), `state.ui.docked`, `state.run.kind/phase` (the Crucible run owner — not the spec's illustrative `state.crucible.run`), `state.mode`. Writes only `html[data-k-temp]`. |
| `sound.js` | §8 | `bindSound(bus)`, `cue(name)` → `bus.emit('audio:cue', { id, gain })` with the ids the audio system already maps. No context, no files, no new ids; the eight UI recipes live in `src/data/audioRecipes.js`. |
| `dom.js` | §6.5 | `el`, `words`, `rows`, `table`, `hero`, `title` builders with component-scoped roving focus and the kit cues. |
| `card.js` | tokens | `card({ variant, selected, onPick })` -> `{ root, head, body, foot, update, dispose }` and `pill({ label, tone })`. The factory owns the padding (16 on every side, 12 compact); selected is the edge and an 8 percent tint with text tones unchanged; a button card is at least 44 px tall. Tests: `test/kit-card.test.mjs`. |
| `layout.js` | — | `stack`/`row`/`grid`/`panel` (also exported as `Stack`/`Row`/`Grid`/`Panel`) and `clampText`, `applyHudInsets`. Geometry only: every root carries `data-k-layout` (kind), `data-k-gap` (sm/md/lg) and the HUD insets `frameInsets` publishes (`--k-hud-*` vars); panel spends them as padding and scrolls instead of spilling, row wraps, grid auto-fits `minColumn` rem tracks (× `--ui-scale`) capped at the parent width, stack scrolls only with `scroll: true`. Sizes are rem × the UI-scale setting; no fixed pixel positions. `clampText` truncates with an ellipsis plus a full-text path (hover title, focus expands). Panel here is not the legacy `.k-panel` hang/stage screen grid in `styles/kit.css`. Tests: `test/kit-layout.test.mjs`. |
| `canvas.js` | — | `fitCanvas(canvas, cssWidth, cssHeight, ctx)` and `backingRatio`: the one backing-store policy for a 2D canvas. The store is CSS size x the display pixel ratio (capped at 2) and the context is scaled, so the caller draws in CSS pixels and stays as sharp as the DOM beside it. Rewrites the store only when its size changes. Tests: `test/kit-canvas.test.mjs`. |
| `lab.js` | §10 | Renders the kit page (`_kitlab.html`, also `_uilab.html`); no game code. |

`ui.init` (`src/ui/uiRoot.js`) calls `bindSound(ctx.bus)` and `bindTemperature(ctx.bus, ctx.state)`
once. A screen never sets the temperature or injects CSS. Tests: `test/kit.test.mjs`.
