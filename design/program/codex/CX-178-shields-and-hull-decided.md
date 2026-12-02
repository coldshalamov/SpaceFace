# CX-178: Shields and hull, decided. How damage is absorbed, recovered and shown (guards every combat plan)

Chunk: B · Wave 3 · Owners: the damage owner (one owner: CX-081), the HUD bars (HUD-POLISH-1's notched bars with the
damage ghost), and the hull data (CX-117)

## The model
- **Shield** absorbs all damage until it reaches 0. Overflow goes to the hull on the same hit.
- **Regeneration:** shield regenerates after 4.0 s with no damage taken, at 15% of max per second. A regen-delay node
  (Juggernaut T1 Plating does not affect it; none in v1 shortens it).
- **Shield break:** at 0, a break effect plays on the hull (CX-135's sheet primitive, a 300 ms ripple across the
  hull's surface; never a bubble or a ring). The alert `Shield down — protect the hull` shows (COPY). It recharges
  from 0 after 6.0 s, not 4.0.
- **Hull** does not regenerate in flight. It is restored by:
  - repair at stations (CX-122);
  - repair canisters (pickups, CX-093: +25%);
  - in Swarm, the Crate's `Repair 50%` card (CX-123) and +20% between rounds.
- **Death:** at hull 0. Adventure follows CX-145; Swarm goes to Run Over (CX-024).

## Numbers by class (relative to the Kestrel's 100 hull / 100 shield)
| Class | Hull | Shield |
|---|---:|---:|
| Light | 80-110 | 90-120 |
| Medium | 150-220 | 130-180 |
| Heavy | 300-600 | 180-260 |

The exact values per hull are in the hull data, within these bands (CX-117).

## The HUD (CX-138)
- Hull and shield both read as percentages (HUD-POLISH-1).
- The damage ghost drains over 400 ms.
- The shield bar shows a thin `recharging` sweep (the lit leading edge moving) during regen.

## Targets
Tests:
- absorb and overflow;
- the regen delay and rate;
- the break and its 6 s recharge;
- hull non-regeneration;
- each restore path.

The HUD shows the regen sweep only while regenerating.
