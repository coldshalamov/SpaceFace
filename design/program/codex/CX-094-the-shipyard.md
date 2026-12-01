# CX-094: The shipyard. Your hull on a lit stand, parts fitted in place, choices you can feel before you buy

Chunk: F/I · Wave 4 · Owners: the station Shipyard tab (`9 hulls & 12 guns in stock`), the bench `ship`, the hull and
gear rendering (CX-047, CX-048), and the catalogue (CX-036)

## The lead's call
- The shipyard shows **your hull on a lit stand** (CX-054's hangar light language). Hardpoints glow where gear can
  mount.
- Selecting a gun mounts a preview on the hull, and the stat panel shows only 3 numbers that matter (damage per
  second, kick, heat rhythm), each with ▲/▼ against your current gear.
- **A test range:** a `Try` button runs a 20-second sandbox outside the station: a rock, two drone targets, and your
  ship with the previewed gear. Free, no save impact.
- Hulls: a hangar line-up with silhouettes, mass class and signature trait (CX-047). Buying swaps the hull on the
  stand, with a 1.5 s crane animation.

## Build
1. The stand scene (reusing the title's hangar, CX-054), the mount previews and the 3-number panel.
2. **The `Try` sandbox:** a tiny scripted scene with the real sim. Return to the shipyard with its state unchanged.
3. Polish to CX-055's finish. Controller and touch reach.

## Targets
| Target | Measure |
|---|---|
| A preview mount appears ≤ 200 ms after selection | the UI timing test |
| `Try` loads in ≤ 2 s and returns with the shipyard state unchanged | a test |
| The bench `ship` and shipyard shots pass | the bench |

## Don'ts
- No stat tables longer than 3 rows (§7). No rarity colours.
