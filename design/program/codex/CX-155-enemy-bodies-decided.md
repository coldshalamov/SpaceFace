# CX-155: Enemy bodies, decided. Which existing hull each enemy kind wears, and its role marker, so no new art is invented (implements CX-028/120)

Chunk: H/B · Wave 3 · Owners: the hull assets (`assets/ships/**`, `assets/ui/renders/hulls/*.holo.webp` names: atlas,
bastion, colossus, drifter, hawser, hornet, ironback, kestrel, leviathan, mule, pelican, ranger, saucer, warden, wasp),
the parts library, and CX-134's faction palettes

**Rule:** if an enemy kind already has a body in the game today, keep it. Otherwise use this table: an existing hull,
scaled, plus one role marker built from parts-library pieces, in its faction's palette (Red Wake unless stated).

| Kind | Hull | Scale | Role marker (parts) | Silhouette must read as |
|---|---|---:|---|---|
| Wasp | wasp | 1.0 | — | a small dart |
| Bruiser | ironback | 0.8 | a ram plate on the bow | a blunt wedge |
| Raider | hornet | 1.0 | swept fins | a sleek swept dart |
| Lancer | ranger | 1.0 | a long spine (a truss part along the keel) | long and thin |
| Tender | pelican | 0.7 | two repair arms (gantry pieces) | round, with arms |
| Mine-Layer (Jackal) | mule | 0.7 | a bulbous rear pod (a cargo pod) | a heavy tail |
| Warden | warden | 0.9 | its shield emitters (existing) | a shield-bearer |
| Point-Defense Screen | saucer | 0.8 | flak turrets on its rim (two small hardpoints) | a turret disc |
| Customs Cutter | ranger | 1.1 | the Concord band (CX-134) | a clean patrol hull |
| Bastion | bastion | 1.0 | its frontal shield (existing) | a moving wall |
| Hauler | mule or pelican | 1.0 | cargo pods | a box hull |

## Rules
- **Pairwise silhouette IoU ≤ 0.6 between kinds** (CX-028). If two collide, change the role marker, never the hull
  family.
- **Telegraph lights** (CX-120) mount on the role marker where possible (the Lancer's spine glows, the Tender's arms
  pulse).
- **Prewarm every enemy body** before the round that spawns it (CX-004).

## Targets
The silhouette test across all kinds, plus a filmstrip per kind at the game camera.
