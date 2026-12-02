# CX-120: Enemy sheets, decided. Size, speed, attacks with exact telegraphs, behaviour and the counter for every kind (implements CX-028)

Chunk: B/C · Wave 3 · Owners: the AI doctrines (`src/ai/**`), the enemy data, and SWARM-LATE-ROUNDS-1's fix
(specialists keep their verbs, 2026-12-01). Keep each kind's existing hull and silhouette; these rows set behaviour and
numbers.

**Speeds** are relative to the player's Kestrel top speed (1.0). **Times** are sim seconds. **Telegraphs** are always
on the body (CX-015).

| Kind | Mass | Speed | Attack | Telegraph | Behaviour | Counter (taught) |
|---|---:|---:|---|---|---|---|
| **Wasp** | 1 t | 1.1 | twin darts, 3/s at ≤ 450 WU | none (light, constant) | packs of 2-6; orbit then dive; flee at 15% | the Hose; a thrown rock into the pack |
| **Bruiser** | 6 t | 0.7 | ram (a big hit), a short cannon | ram: a 1.5 s engine flare plus a crouch | charges in straight lines; armoured front | a cannon to the side; sidestep into walls or machines |
| **Raider** | 2 t | 1.25 | strafing lasers | a 0.8 s wing-light chase | strafe and retreat; aces flee at 20% (CX-038) | Pin, or the Line to drag it back |
| **Lancer** | 3 t | 0.8 | a charged beam, 900 WU | a 1.6 s spine glow plus a thin aim line | holds range behind cover | cover; close in; a thrown body breaks the charge |
| **Tender** | 4 t | 0.75 | none; repairs and shields allies within 300 WU | its shield arcs pulse when it links | stays in the pack's centre | the Line rips it out; kill it first |
| **Mine-Layer (Jackal)** | 3 t | 0.9 | lays mines in its wake (3 s arm) | mines blink amber before arming | runs ahead of you, seeding | Shove the mines back at it |
| **Warden** | 8 t | 0.6 | a shield link over 3 allies | a visible link line, steady | anchors a formation | Pin the Warden and the link drops |
| **Point-Defense Screen** | 5 t | 0.5 | flak that shoots down bullets and projectiles | flak muzzles track your shots | stays near its group | thrown bodies (not bullets) get through |
| **Customs Cutter** | 6 t | 0.9 | heavy lasers, only if fired near | none until provoked: then a 1 s siren light | calm until touched; polices the area | do not provoke; or lure pirates into it |
| **Bastion** | 20 t | 0.4 | heavy shells; a frontal shield | the shield brightens before a shell, 1.2 s | advances in a wall | go around; a rock avalanche into the wall |
| **Hauler** (neutral or pirate) | 15 t | 0.6 | none | — | flies its lane; flees if attacked | tow it (it is loot), or threaten it (CX-044) |

## Rules
- **Never crash into each other.** Separation and lanes within each pack. At most 1 friendly collision per minute in
  round 10 (CX-028).
- **No HP sponges.** Difficulty comes from composition (CX-089).

## Targets
CX-028's counter tests per kind, plus a telegraph test per attack (the visual starts at least its listed time before
the damage).
