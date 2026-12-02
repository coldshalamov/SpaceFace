# CX-127: The asteroid works view, decided. How the build puzzle looks and is controlled (implements CX-033's UI)

Chunk: F/I · Wave 5 · Owners: the asteroid works UI (new), the icon kit (`assets/ui/kit/icons/**`), and the finish
tokens

## The view
- **Camera:** top-down onto a cross-section of the rock: a slice through its grid, like a mine survey map. Not
  isometric, not 3D (TASTE-RULES §2: the plainest readable option).
- **Grid cells** at 48 px (desktop) or 40 px (phone). Each cell is a recessed well (`--dp-fin-well`). Its material
  shows as a flat tint plus a small icon, never a texture photo:

| Material | Tint |
|---|---|
| Dirt | `#5a4a3a` |
| Iron | `#7a5a48` with rust bands |
| Copper | `#b06a3a` |
| Silver | `#a8b0b8` |
| Ice | `#9fd0f0` |
| Gas pocket | `#6a8a5a` with a soft pulse (the one animated cell type) |
| Crystal | `#b8a0ff` |
| Rare-core | `#ff8a3c` |
| Empty (mined) | a dark well with no tint |

- **Buildings** sit on cells as raised plates (`--dp-fin-plate`) with an icon from the kit. Where an icon is missing,
  use the building's first letter in the label face. Never draw new art in this plan.
- **Conduits** are 3 px straight lines between buildings. Power conduits are amber; material conduits are cyan. They
  run only through empty or dirt cells, and a conduit through ore shows a small red ✕ on that cell (refused).
- **Survey** (hold `S` or the pad's Y): each empty cell shows its best building's icon at 50%, lit by a value glow
  (dim → bright = value). A lost site (adjacent ore mined) shows a faint ✕.

## Controls
| Action | Mouse and keyboard | Pad | Touch |
|---|---|---|---|
| Move cursor | mouse | D-pad / LS | tap |
| Place | click / Enter | A | tap a cell, then tap Place |
| Rotate | R | X | the rotate button |
| Draw conduit | drag from building to building | hold A and move | drag |
| Remove | right click / Delete | B | long-press |
| Survey | hold S | hold Y | the Survey button |

## Panel
- **Left:** the building list (6 types, CX-033), each with its cost (CX-122) and its adjacency rule in one line, e.g.
  `Drill · on ore · +25% per same ore beside it`.
- **Right:** the rock's income per hour as a rolling number (CX-055), and storage.

## Targets
The bench shots of the view pass at 1280×720 and on a phone. Every control is reachable by all three schemes. The
rules engine (CX-033) drives the view: no duplicated rule logic in the UI.
