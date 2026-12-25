# src/ui/

DOM/CSS overlay. It reads state and emits gameplay intents; the one direct write is selection it owns, such as `state.player.targetId`.
Input and platforms: `docs/systems/input.md`, `docs/systems/platforms.md`.

## Look

Stencil, spray and riveted plate, not dark-SaaS cards. The guide is
[`design/frontend/STATION_STANDARD.md`](../../design/frontend/STATION_STANDARD.md), with
[`design/frontend/ORRERY.md`](../../design/frontend/ORRERY.md) for atmosphere. Treat their examples as help: what the screen is for, usable
controls and readable text come first.

- Shared tokens: `styles/deckplate.generated.css`, `src/ui/orrery/tokens.js`. Layouts: `src/ui/orrery/` (older ones in
  the deckplate sheet, which is edited by hand now: nothing generates it). Station head, Market and Bar use `src/ui/orrery/stationStandard.js`.
- Consider the existing panel treatments (`dp-plate`, `dp-glass`, `dp-mfd`) before a new one. No `backdrop-filter` in flight.
- On narrow screens, reflow before shrinking type. `scripts/check-type-floor.mjs` enforces 12px.
- The HUD is clean glass: no cockpit or visor framing, screen-edge arcs or pilot portraits.
- Motion follows `motionReduce` / `flashReduce` in `src/ui/accessibility.js`. Player-facing text passes `check:player-facing-labels`.

## Where flight messages go

A timed decision with buttons goes to the prompt deck. A result goes to a receipt line (`src/ui/toasts.js` / `admitReceipt`). Ongoing state is a HUD
instrument, an alarm goes to `src/ui/alerts.js`, and a big moment has its own presenter. See `design/HUD_FLIGHT_ATTENTION.md`.

## Owners that are easy to miss

- `uiRoot.js` / `screenManager.js`: mounting, one visible screen at a time.
- `promptDeck.js`: the one flight decision surface (Digit1-9, gamepad, lifecycle). Encounter, inspection, parley, signal, recovery and customs
  modules are adapters that turn their events into `offerDecision` specs; they own no DOM or keys. Styling is in `styles/prompt-deck.css`.
- `input.js` here is UI input; `src/systems/input.js` owns the simulation's input.
- `asteroid/` is the live Asteroid Works; `src/ui/screens/drill.js` is only a helper.
- Help/Settings owns the list of key binds.
- Layers: canvas 0 < vignette 5 < HUD and receipts 10–11 < prompt deck 20 < modal backdrop 90 < screens 100 < alerts 1100. `#ui-root` is
  `pointer-events:none`; interactive children opt in.

## Seeing it

`node scripts/ui-bench.mjs --shot=<id>` mounts the real screen over a still in seconds (`--list` for ids, `--walk` to try each control). Its state
is made up, so it shows composition, not live behaviour. `scripts/ui-look.mjs --only=<id>` boots the game for a screen the bench can't mount; leave
that to the verifier. Guide: [`docs/UI_VISUAL_ITERATION.md`](../../docs/UI_VISUAL_ITERATION.md). Other checks: `check:ui-a11y`,
`check:wcag-contrast`, `node scripts/check-ui-screen-imports.mjs`.
