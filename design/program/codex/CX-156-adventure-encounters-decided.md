# CX-156: Adventure encounters by region, decided. Who you meet, how many, and how dangerous (implements CX-031/062/101 combat content)

Chunk: D/E · Wave 5 · Owners: the encounter system (`src/data/encounters/**`), the travel lanes, and the region data.
Kinds come from CX-120. Compositions follow R19: a few distinct kinds, never a horde. Danger levels drive CX-034's
pirate odds and CX-122's pay multipliers.

| Region | Danger | Common encounter (kinds × count) | Rare encounter | Ambient |
|---|---:|---|---|---|
| The Reach | 1 | Wasp ×3-4 (Red Wake scouts) | Raider ace ×1 + Wasp ×3 (a rival candidate, CX-038) | Concord patrols (Customs Cutter ×2), Guild haulers |
| The Belt | 2 | Wasp ×4 + Bruiser ×1 in rock fields | Mine-Layer ×1 + Wasp ×4 seeding a lane | mining traffic, a hermit miner |
| Ceres Deep | 3 | Raider ×3 + Lancer ×1 using ice cover | Bastion ×1 + Tender ×1 guarding a frozen wreck | ice harvesters |
| The Storm | 3 | Raider ×4 striking during lightning | Point-Defense ×1 + Wasp ×6 at a relay | relay drones |
| Red Wake Waste | 4 | Raider ×4 + Bruiser ×2 | Warden ×1 linking Bruiser ×2 + Wasp ×4 at a pirate nest | scavengers (salvage crews) |
| The Quiet | 2 | none hostile by default (the Quiet are calm) | Ghost-doctrine Raider ×3 (cold drift) hunting salvagers | swarmlight (CX-077), drifters |

## Rules
- **Encounter spacing:** at most one combat encounter per lane leg under 60 s. Otherwise CX-031's road cast or a calm
  place fills the gap.
- **Escalation:** each act adds +1 to the counts in the regions already open (Act III: Reach Wasp ×4-5), never by HP.
- **The first-haul ambush** (beat 11) stays exactly as BEAT-11-LOOK-1 made it: Wasp ×3-4, armed rocks, a warning.

## Targets
A route-bot sweep per region: encounter mix within the table, no lane leg over 60 s with two fights, and the danger
levels reflected in pirate odds (CX-034's test).
