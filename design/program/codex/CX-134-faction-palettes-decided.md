# CX-134: Faction palettes and markings, decided. Exact colours and one marking each (implements CX-063)

Chunk: H/J · Wave 5 · Owners: the hull tint maps and trims (memory `forge-lit-identity-trims`), the faction data, and
CX-118's material classes

| Faction | Primary plate | Secondary | Trim light | Marking (a decal from existing kit shapes) |
|---|---|---|---|---|
| Solar Concord Navy | `#e6e9ee` | `#1f2d4a` navy | `#f2f6ff` | a navy band with a small sun disc on the port bow |
| The Kiln | `#1b1b1d` soot | `#ff7a2c` molten | `#ff8a3c` vents | a molten stripe along the spine, and a number plate |
| Free Haulers' Guild | `#d9b44a` yellow | `#5a5f66` grey | `#ffb35a` amber | hazard chevrons on the cargo pods |
| Red Wake | `#8a2a1e` rust | `#6a6a6a` bare metal | `#ff4a3c` red | a red wake swoosh from the stern; welded patches |
| The Quiet | `#4a4e55` matte | `#2a2d33` | `#5ad6c8` thin teal (dim) | none: no markings is their marking |
| The player | the hull's own paint | — | the player trim hue | the shift-ticket number on the stern (CX-108); later, tally marks (CX-048) |

## Rules
- The player trim hue is reserved (CX-015): no faction uses a hue within ±15° of it.
- Markings are flat decals on hull surfaces, never floating, never glowing except the trim lights listed.
- Under each region's key light (CX-118), the five factions must stay separable in a mixed-fight frame (CX-063's hue
  test).

## Targets
CX-063's separation test, plus a frame-check that the decal positions (bow, spine, pods, stern) land on each
faction's hull class.
