# styles/

One design system: ORRERY (`src/ui/orrery/`) over Deckplate (`src/ui/deckplate/`). Colours, sizes, durations and faces come from `--dp-*`
tokens (`styles/deckplate.generated.css`, edited by hand now, and `src/ui/orrery/tokens.js`) and the `.dp-*` / `.k-*` / `.orr-*` classes. Look:
[`design/frontend/STATION_STANDARD.md`](../design/frontend/STATION_STANDARD.md). More in `src/ui/AGENTS.md`.

- Add shared tokens to those two files rather than starting another prefix. Put a new screen's layout in `src/ui/orrery/`, not a new sheet here.
- `node scripts/check-type-floor.mjs` enforces a 12px type floor. On a narrow screen, narrow `Archivo` (`"wdth" 78–100`) or tighten
  letter-spacing before shrinking type.
- No `backdrop-filter` in flight: it is too slow.
- Reduced motion, reduced flash and forced colours are handled in the token and layout layers; reuse them.
