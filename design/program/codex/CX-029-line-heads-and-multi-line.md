# CX-029: Line heads and the second Line. Chain, Coupler, Hook and Magnet, and the Bolas

Chunk: B/F · Wave 4 (after CX-010) · Owners: the Line systems, the pilot tree's Rigger branch, and the head items in
the Crate (CX-023) and the catalogue (CX-036)

## The heads (the lead's call)
| Head | What it does | Build |
|---|---|---|
| **Hook** (default) | latches anything | all |
| **Chain** | a heavy line: the towed body's mass counts ×1.5 for collisions (wrecking ball) | the Wrecking Train |
| **Coupler** | fire it at one body, then a second: it ties the two together and you are free | the Bolas |
| **Magnet** | latches metal from 1.5× range and pulls loose metal debris along | the Rigger's sweeper |

The second Line (the Rigger capstone, or the Atlas hull's second mount): two independent Lines. LT and RT hold
behaviour changes while two are active (controller), and RMB/F plus Shift+RMB/F on keyboard.

## Build
1. **Heads as data** on the one Line system (no second rope system), each with a sim test.
2. **The Coupler's tie** is a physical constraint between two bodies: they orbit each other. If they are enemies, they
   collide into each other within about 2 s (the Bolas's sentence).
3. **The second Line:** the input mapping above, CX-058 remapping, and the HUD shows two Line states (CX-055 finish).
4. **The look:** Chain links visible at a close zoom; the Coupler's tie in a different hue from your Line; the Magnet's
   field shown as metal filings streaking along it (force made visible, no ring).

## Targets
| Target | Measure |
|---|---|
| A Coupler tie of two Wasps kills both by collision within 3 s in ≥ 4 of 5 seeded tests | the sim test |
| Chain tow: collision damage of the towed body is ×1.5 | the sim test |
| Two Lines: both work independently by keyboard, mouse, controller and touch | the input test |

## Don'ts
- The rope never refuses (R12). No new rope physics: extend the existing constraint.
