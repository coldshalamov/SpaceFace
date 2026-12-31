<!-- LIFETIME: STABLE -->
# Seeing a screen

Try `node scripts/ci/look.mjs screens` for the [shared desk and phone captures](GAME_EVIDENCE.md).
`node scripts/ci/look.mjs doors` gets the actual title routes and first flight.

The bench mounts the real UI module with sample state over a still. Use it for layout,
focus and controls. Use a live game for simulation, persistence or a real return path.

List screen ids with `node scripts/ui-bench.mjs --list`. Pick the screen and action you changed.

```sh
node scripts/fleet/game-lock.mjs run -- node scripts/ui-bench.mjs --shot=pause
node scripts/fleet/game-lock.mjs run -- node scripts/ui-bench.mjs --shot=station-market --walk
node scripts/fleet/game-lock.mjs run -- node scripts/ui-bench.mjs --shot=pause,settings --viewports=960x540,1920x1080 --focus
```

Open the relevant PNG in `.devshots/ui-bench/` at play size. Check that the player can
read the text and find the next action. Layout warnings help catch clipping or overlap.
They can miss a schematic label colliding with a footer or low contrast on an empty ledger.

| Option | Use |
|---|---|
| `--walk` | Reset to arrival for each click, save changes, then exercise focus. A control left untried may be below the fold or beyond `--max`. |
| `--focus` | Exercise keyboard and d-pad navigation, activation, Back where available, target size and ring contrast. `TRAP` identifies a failure. |
| `--bg=path/to/still.png` | Try a specific backdrop in place of the default title, station or world plate. |

[UI owners](../src/ui/AGENTS.md) covers message routing, controls and styles.
[consoleStandard.js](../src/ui/orrery/consoleStandard.js) supplies shared keycaps, focus rings
and three levels of lighting. Keep the instrument face, raised panel and floating dialog
visually distinct when they stack.

A crowd of light enemies on the flight HUD (band, group arrows, counts, scope density,
damage totals) has its own states:

```sh
node scripts/fleet/game-lock.mjs run -- node scripts/ui-bench.mjs --shot=swarm-crowd-100,swarm-crowd-500
```

## When the bench is the wrong tool

For `NOT MOUNTABLE`, find the live id with `node scripts/ui-stills.mjs --list` and try
`node scripts/fleet/game-lock.mjs run -- node scripts/ui-look.mjs --only=<id>`.
Share a boot if several changes need the same player route.
