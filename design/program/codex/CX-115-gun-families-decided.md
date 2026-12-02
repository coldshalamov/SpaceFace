# CX-115: The gun families, decided. Damage, kick, rhythm, heat, status, look and sound per family (implements CX-011/CX-092)

Chunk: B · Wave 3 · Owners: the weapon data, `design/overhaul/31_WEAPONS_AND_STATUS.md` (where it already names
families, keep its names and map them to the rows below), CX-051's effect primitives, and CX-066's sound families

**The law (2):** sorted by DPS, impulse runs in reverse.
- DPS is relative to the Pew (1.0).
- Kick is impulse per second against a 1-tonne Wasp, relative to the Pew (1.0).
- Final numbers are tuned by CX-103 within ±20% of these ratios. The order is fixed.

| Family | Fantasy | DPS | Kick | Rhythm | Heat | Status | Look (CX-051) | Sound (CX-066) |
|---|---|---:|---:|---|---|---|---|---|
| **Hose** (minigun) | shred, never move them | 2.2 | 0.15 | sustained; spin-up 0.4 s | climbs; never locks (it slows to 70% at max) | none | thin tracer trail, tiny cone sparks | a fast metal purr; the pitch rises with spin |
| **Pew** (pistol) | the honest default | 1.0 | 1.0 | semi-auto, 4/s | light | none | a short cone flash, a trail | a crisp snap |
| **Needle** | precise, crits on exposed backs | 1.3 | 0.6 | burst of 3 | light | +50% on rear-arc hits | a hairline trail, a pin flash on hit | a high tick-tick-tick |
| **Concussion** (shotgun) | close shove, bank rocks | 0.9 | 2.6 | pump, 1.2/s, 7 pellets | medium | none | a wide cone, a surface wave on hit | a deep cough |
| **Thump** (cannon) | wallop; the target becomes a weapon | 0.7 | 5.0 | 0.8/s | medium | tumble at > 3 rad/s (CX-013) | a heavy slug trail, a big cone, a deck shock decal | a bass thud with a tail |
| **Flamethrower** (#1136) | close burn that spreads | 1.6 (DoT) | 0.1 | sustained, 6 m range | high; never locks | fire, spreads (CX-017) | a flame cone with its own light | a roaring hiss |
| **Thermite** (#1136) | sticky burn, room combos | 1.1 | 0.3 | lob, 1/s | medium | fire on a surface for 6 s | a molten blob trail, deck scorch | a sizzle, then a pop |
| **Tumbler** (CX-013) | send them spinning into the dark | 0.0 | 4.0 (torque) | charged 1.1 s | none | strong spin | a thin aim line, a ripple on hit | a rising whine, then a soft crack |
| **Singularity Mortar** | the Black Hole build | 0.5 | -3.0 (pull) | lob, 0.5/s | high | a 4 s micro-well (CX-014 kernel) | a lensing pocket with infalling debris | a low inward rush |

## Rules
- **No overheat lockout ever** (the craft floors). Heat slows the rhythm, and never stops a starter tool.
- **Status on a gun** follows CX-017's physics.
- **Offer order in Swarm** (CX-023):
  - Pew, Hose, Concussion and Thump are the starting four;
  - the Swarm door offers the authored three (TRUTH-AUDIT-1 fixed a fourth free gun);
  - Needle and Flamethrower come from round 4 on;
  - Thermite and Tumbler from round 6 on;
  - the Mortar from round 10 on.
- **Look and sound** use only the listed primitives and families (TASTE-RULES §4-7).

## Targets
CX-011's law test over all nine families. Each family's 6-frame filmstrip (fire, hit, result). A blind distinctness
check (CX-092).
