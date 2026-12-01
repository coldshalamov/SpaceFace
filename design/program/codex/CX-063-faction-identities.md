# CX-063: Factions you can tell apart at a glance: hulls, colours, lights, voices and how they fight

Chunk: J/H · Wave 5 · Owners: the faction data (the Solar Concord Navy exists: "Trade Hub · Solar Concord Navy" on
Helios), the hull assets, the AI doctrines, and the barks

## The lead's call: five factions, each with one rule of identity
| Faction | Look | Lights | Doctrine | Voice |
|---|---|---|---|---|
| **Solar Concord Navy** (law) | white and navy plate, clean | cool white running lights | formations, scans, fines | clipped, procedural |
| **The Kiln** (Swarm's host, Madame Kiln) | soot black and molten orange | furnace-orange vents | spectacle, arenas | theatrical, dry |
| **Free Haulers' Guild** | scuffed yellow and grey, cargo-heavy | amber work-lights | convoys, escort pay | tired, practical |
| **Red Wake** (pirates) | rust red and bare metal, welded | red flood and strobes | ambush, flee at 20% (CX-038) | mocking, short |
| **The Quiet** (salvager-cultists, Ghost-friendly) | matte grey, no markings | almost dark, thin teal | stealth, sabotage | whispers, few words |

## Build
1. **Data:** each faction has its palette (hull tint maps), lights and doctrine weights, applied to the shared hull kit.
   No new hull models are required, but silhouettes may get faction add-ons (antennae, armour plates) from the parts
   library.
2. **At a glance:** in a mixed fight, faction is identifiable from the lights' colour and hull tint at the game camera.
   Test: a frame-classifier check (the mean hue of each faction's hull pixels separates by ≥ 40° in hue, or by
   luminance for the Quiet).
3. **Voices** through CX-061's speaker table, with copy from the lead (`CX-063-voices.md`) or `COPY-PENDING`.

## Targets
| Target | Measure |
|---|---|
| Faction hue separation ≥ 40° (the Quiet by luminance) in a mixed-fight frame set | the frame metric |
| Doctrines measurably differ (the Concord holds formation over 70% of the time, Red Wake flees at 20% hull, …) | the bot logs |

## Don'ts
- No faction screen of numbers (§7). No new factions without the lead.
