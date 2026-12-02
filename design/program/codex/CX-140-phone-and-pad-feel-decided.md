# CX-140: Phone controls and pad rumble, decided. Layout in px and rumble in numbers (implements CX-071 and CX-072)

Chunk: I · Wave 4 · Owners: `src/systems/mobile/**`, the touch layer, the gamepad layer, and MOBILE-1's and CONTROLLER-1's
work (read their receipts; keep what landed)

## Phone layout (landscape, at 844×390 CSS px; scale proportionally)
| Control | Position (from the edges) | Size | Behaviour |
|---|---|---|---|
| Move stick | left zone; it appears where the left thumb lands, within x ≤ 40% | base 120 px, knob 56 px | an 8% dead zone, a quadratic response curve |
| Aim / fire stick | right zone; it appears where the right thumb lands, within x ≥ 60% | base 120 px | aiming outside 30% of the radius auto-fires |
| The Line button | right, above the aim stick's typical spot (x 82%, y 45%) | 64 px | tap latches or throws, hold reels |
| Powers | a row of 5 above the Line button (x 64-96%, y 22%) | 48 px each, 8 px gaps | tap to cast; cooldown sweep (CX-055) |
| Boost | left, above the move zone (x 10%, y 45%) | 56 px | hold |
| More / pause | the top right corner | 44 px | tap |
| HUD | the CX-138 layout, scaled to 0.8; text ≥ 14 px | — | — |

**Aim assist for the Line on touch:** a 52 px pick radius (CX-137). The callout snaps to the best body within it.

## Pad rumble (the low-frequency motor L, the high-frequency motor H; 0-1 intensity; ms)
| Event | L | H | Duration |
|---|---:|---:|---:|
| Light hit taken | 0.1 | 0.3 | 60 |
| Heavy hit taken | 0.6 | 0.2 | 140 |
| Impact you cause (by reduced mass, CX-066) | 0.1-0.7 | 0.1 | 80-160 |
| Line tension | 0 | 0.05-0.35 by tension | continuous while latched |
| Throw release | 0.2 | 0.4 | 70 |
| Kill | 0.3 | 0.2 | 100 |
| Boss arrival | 0.5 | 0 | 300 |
| Boost | 0.15 | 0 | continuous while held |

No rumble in menus. A Settings toggle and a strength slider (CX-058).

## Targets
CX-071's and CX-072's targets. A touch bot and a pad bot clear Swarm round 1. The layout passes the phone bench at
844×390 and 667×375.
