# CX-028: An enemy roster where every kind has a job, a silhouette and a counter

Chunk: B/C · Wave 3 · Owners: the AI (`src/ai/**`, `combatDoctrine.js`, `pack/packBrain.js`), the enemy data, and the
hull assets

## The rule
R19: composed encounters of distinct kinds. A kind is defined by **what it makes the player do**.

## The roster (the lead's call; keep these names where they exist, and add the missing ones)
| Kind | Job in a fight | Silhouette | The counter it teaches |
|---|---|---|---|
| **Wasp** | swarms and harasses in packs of 3-6 | small, a sharp dart | the Hose, or a thrown rock into the pack |
| **Bruiser** | rams, armoured front | blocky, a wedge | a cannon from the side, or a Pin and then a flank |
| **Raider** | strafes and retreats, the ace that flees (CX-038) | sleek, swept | Pin, or the Line to drag it back |
| **Lancer** | a charged beam from range | long, a spine | cover behind rocks, close the distance |
| **Tender** | repairs and shields others | round, with arms | kill it first: the Line rips it out of the pack |
| **Mine-layer** | seeds mines in your path | bulbous rear | Shove the mines back at it |
| **Hauler** (neutral or pirate) | carries cargo, flees | a box hull | a tow (it is loot) |

## Build
1. **An audit:** map existing enemy kinds to these roles, merge duplicates (CX-081), and build the missing roles with
   the hull kit.
2. **Behaviours:**
   - each kind's AI expresses its job readably (telegraphs on the body, CX-015);
   - calm until engaged (R11);
   - competent flight (no crashing into each other: the owner's old complaint).
3. **Silhouettes:** pairwise distinguishable at the game camera (CX-047's IoU test, ≤ 0.6 for enemies).
4. **Counters:** a scripted test per kind proves its counter works best (e.g. the Tender pulled out of its pack by the
   Line dies in under 4 s; shot with guns inside the pack, it lives over 10 s).

## Targets
| Target | Measure |
|---|---|
| 7 roles exist, each with its counter test passing | `node --test` |
| Friendly-collision crashes among enemies ≤ 1 per minute in round 10 | the bot log |
| Silhouette IoU ≤ 0.6 pairwise | the test |

## Don'ts
- No HP-sponge variants as "new kinds". No enemy without a counter.
