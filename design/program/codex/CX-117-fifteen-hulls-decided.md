# CX-117: The fifteen hulls, decided. Mass class, handling, mounts and one signature rule each (implements CX-047)

Chunk: F · Wave 4 · Owners: the hull data (`src/data/ships*`), and the hull assets (`assets/ui/renders/hulls/*.holo.webp`
names). **Keep each hull's existing silhouette.** These rows set its role, numbers and rule.

**Handling** is relative to the Kestrel (1.0): turn and thrust. **Mass class:** light ≤ 8 t, medium 8-20 t, heavy > 20 t.

| Hull | Class | Turn / Thrust | Line mounts | Hardpoints | Signature rule | Builds |
|---|---|---|---:|---:|---|---|
| **Kestrel** | light | 1.0 / 1.0 | 1 | 2 | none: the honest starter | all |
| **Wasp** (player variant) | light | 1.35 / 1.15 | 1 | 1 | **Dash:** a short dash with 0.2 s of no collision | Bolas |
| **Hornet** | light | 1.2 / 1.1 | 1 | 2 | **Bank shot:** rocks you shoot gain +25% kick | Pool Shark |
| **Hitch** | light | 1.25 / 1.05 | 1 | 1 | **Quick reel:** the Line reels 30% faster | Hummingbird |
| **Drifter** | light | 1.1 / 0.95 | 1 | 2 | **Cold hull:** heat signature -30% (Ghost) | Undertaker |
| **Ranger** | medium | 0.95 / 1.0 | 1 | 3 | **Long eye:** target lock range +40% | Gunner |
| **Saucer** | medium | 1.3 / 0.85 | 1 | 2 | **Spin:** turns in place at full rate | Conjurer |
| **Pelican** | medium | 0.85 / 0.95 | 1 | 2 | **Big hold:** cargo +50% (Adventure) | Industry |
| **Mule** | medium | 0.8 / 0.9 | 2 | 2 | **Tow hitch:** towed bodies take 30% less drag | Wrecking Train |
| **Hawser** | medium | 0.85 / 0.9 | 2 | 2 | **Coupler mount:** fires Coupler heads without the item | Bolas |
| **Warden** | medium | 0.8 / 0.85 | 1 | 3 | **Shield link:** your shield extends to a towed body | Juggernaut |
| **Atlas** | heavy | 0.65 / 0.85 | 2 | 3 | **Second mount:** two Lines on the base hull | Wrecking Train |
| **Ironback** | heavy | 0.6 / 0.8 | 1 | 3 | **Ram plate:** collisions deal +40% outward | Snowplough |
| **Bastion** | heavy | 0.55 / 0.75 | 1 | 4 | **Bulwark:** frontal damage -30% | Juggernaut |
| **Colossus** | heavy | 0.5 / 0.7 | 2 | 4 | **Gravity:** loose bodies within 200 WU drift toward you slowly | Avalanche |
| **Leviathan** | heavy | 0.45 / 0.7 | 2 | 5 | **Tractor:** Pull radius +50% | Black Hole |

## Rules
- **Masses:**
  - light 4-8 t;
  - medium 10-18 t;
  - heavy 25-60 t (Colossus 50, Leviathan 60).
- **The tow law** (RED-TESTS-2's open red): a hull out-tows another only if its mass and thrust say so. The Warden must
  NOT out-tow the Colossus. Every tow-gated door must be reachable with at least one buyable hull.
- **Prices** follow CX-037's phases: light = Labour, medium = Claim, heavy = Capital (Colossus and Leviathan =
  Monster).

## Targets
CX-047's targets (the orbit-versus-tow classification, silhouette IoU, a trait test per hull).
