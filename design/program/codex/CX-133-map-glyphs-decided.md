# CX-133: Map glyphs, decided. One glyph per thing across the minimap, the chart and the HUD (implements CX-043)

Chunk: I · Wave 4 · Owners: the icon kit (`assets/ui/kit/icons/{24,32,48}/*.svg`, `_sprite-*.svg`, `glyph-paths.json`),
the minimap, the local chart and the galaxy chart

## The table (use these kit icons; where "new" is written, compose from the existing glyph paths' strokes, never a
## circle around anything)
| Thing | Glyph | Colour (tokens) |
|---|---|---|
| You | the existing player arrow | the player trim |
| Wingman (CX-035) | a smaller arrow | the player trim at 70% |
| Enemy (hostile) | a filled chevron | the danger red |
| Rival (CX-038) | the chevron with a notch | the danger red, brighter |
| Neutral ship | a hollow chevron | `--dp-ink-dim` |
| Station or town | the existing station glyph | `--dp-ink` |
| Your yard | the station glyph with a corner tick | amber |
| Job target | `icon-target` | amber |
| Asteroid or field | `icon-asteroid` | `--dp-ink-dim` |
| Minable rock | `icon-mining` | `--dp-ink` |
| Wreck or salvage | `icon-wreck` | `--dp-ink-dim` |
| Derelict | `icon-derelict` | `--dp-ink-dim` |
| Locked area | `icon-locked` | `--dp-ink-dim` |
| Gravity well | new: three inward ticks (no ring) | `--dp-ink` |
| Trial course (CX-126) | new: a chamfered gate frame | cyan |
| Danger area (CX-034) | area shading at 8-15%, never an outline ring | the danger red |

## Rules
- **Size:** 16 px on the minimap, 24 px on the chart, and ≥ 20 px on a phone.
- **Labels:** at most 3 on the minimap at once (the nearest objective, the nearest threat, the active job). The rest
  appear on hover or focus.
- **Counts** (e.g. 34, 16) on the minimap appear only when a cluster of the same kind is under 40 px. Show `×{n}` at
  12 px, never bare numbers.

## Targets
A glyph audit test: each map element type maps to exactly one entry in this table. The bench chart shots pass. No
ring or circle outline drawn around any glyph.

## Ranges and zoom (decided)
- **Minimap range:** 350 m in combat (hostiles within 600 m), 700 m in flight, 3.0 km on lanes. Changes ease over
  0.8 s; never more than one change in 3 s.
- **Local chart:** zoom levels 2 km, 8 km and 30 km.
- **Galaxy chart:** the six regions (CX-101) with lanes.
