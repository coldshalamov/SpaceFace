# Screen styles

Despite its name, `deckplate.generated.css` is hand-edited. It shares `--dp-*` tokens
with `src/ui/orrery/tokens.js`. [Station layouts](../design/frontend/STATION_STANDARD.md)
live in `src/ui/orrery/`.

For tight spaces, consider Archivo's width axis (78–100). The type floor is 12px.
Shared styles support reduced motion, reduced flash and forced colours.
`backdrop-filter` is expensive in flight.
