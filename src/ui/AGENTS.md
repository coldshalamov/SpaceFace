# Screens and HUD

`uiRoot.js` and `screenManager.js` mount one screen at a time. The UI owns selection
such as `state.player.targetId` and sends gameplay intents to the simulation.

## Look and controls

[Station screens](../../design/frontend/STATION_STANDARD.md) use stencil, spray and riveted plate.
The flight HUD is clear glass. For tight layouts, consider reflow before shrinking type.
The floor is 12px. [UI bench](../../docs/UI_VISUAL_ITERATION.md) helps check layout and focus.

Shared tokens live in `styles/deckplate.generated.css` (hand-edited) and `orrery/tokens.js`.
`accessibility.js` exposes `motionReduce` and `flashReduce`. Interactive children of
`#ui-root` opt into pointer events.

## Flight messages

`promptDeck.js` handles timed choices, hotkeys and gamepad through `offerDecision`.
Results go to `admitReceipt` in `toasts.js`, ongoing state to HUD instruments
and alarms to `alerts.js`. [Flight attention](../../design/HUD_FLIGHT_ATTENTION.md) covers the tradeoffs.

`input.js` handles UI input. `src/systems/input.js` handles flight.
Asteroid Works lives in `asteroid/`. `screens/drill.js` is a helper.
