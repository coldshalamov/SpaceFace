# CX-154: The five powers and the statuses, in numbers (implements CX-052, CX-017 and POWERS-PHYSICS-1's targets)

Chunk: B · Wave 3 · Owners: `src/data/fields.js`, `src/core/fields/**`, `src/systems/fields.js`, the status systems
(PR #1136), and `powersPhysicsV2` (default OFF on 2026-12-01; CX-052 decides by the bots). **Cooldowns run from the key
press** (POWERS-PHYSICS-1's bug fix: the HUD's number is the real number).

## Powers
| Power | Radius | Strength | Duration | Cooldown | Targets (from the external job; keep) |
|---|---:|---:|---:|---:|---|
| **Pull** | 190 WU well at the cursor (reach 520) | 240 WU/s² base, falloff ^1.6; V2 raises the core until the target holds | 1.2 s yank + 1.5 s hold | 6 s | ≥ 8 of 10 Wasps within 40 WU in 1.2 s |
| **Shove** | 260 WU radial | an impulse pressure front; light bodies near the edge still clear the radius (V2) | instant | 5 s | the tested light bodies at the edge clear it |
| **Pin** | a bolt reach of 600 WU | the target held still within 2 WU | 4 s | 8 s | a pinned body is a usable Line anchor |
| **Bomb** | sticks to the host; blast 180 WU | damage 40% of a Bruiser's hull at the centre, falling off linearly; impulse outward | 1.5 s fuse (the lamp blinks faster) | 2 charges, 10 s each recharge | ×4 charges with the Bomb node (the existing `×4` badge) |
| **Plow** | a cone of 70° ahead, depth 300 WU | captures up to 40 rocks; holds them through a 90° turn | while held; launches on release | 9 s | captures ≥ 20 of 40, holds through 90°, ≥ 15 travel 3 screens |

**Bends** (CX-116 Conjurer):
- **Avalanche:** Shove launches all Plow-held rocks at 1.5×.
- **Leash:** Pin chains to a second target within 300 WU.
- **Implode:** Pull's well collapses at the end, a 2× impulse inward.
- **Sinker:** the Bomb blast pulls before it pushes.

## Statuses (CX-017)
| Status | Duration | Effect | Spread or combination |
|---|---|---|---|
| Fire | 6 s | 6% hull per s (heavies 3%) | touching bodies catch it after 0.6 s; fuel-tagged bodies burst at full burn |
| Cryo | 5 s | +40% mass, +60% linear drag, turn rate -40% | fire + cryo = shatter (cryo removed, 2× impact damage for 1 s) |
| Shock | 3 s | arcs to the 2 nearest metal bodies within 120 WU, 4% hull each per arc, every 0.5 s | shock on a burning body = short (a 160 WU explosion); cryo + shock = lock (stun 1.5 s) |

## Targets
Each row as a sim test, both with `powersPhysicsV2` off and on. The cooldown measures cast-to-ready equal to the table
(±0.1 s). The bots decide V2 (CX-052).
