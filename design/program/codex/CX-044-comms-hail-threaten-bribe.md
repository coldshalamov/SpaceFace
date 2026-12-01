# CX-044: Comms. Hail, threaten, bribe or request, with physical outcomes and no dialogue trees

Chunk: D/E · Wave 5 · Owners: the comms radial (bench `comms-radial`), hailing (bench `hail-resident`), the encounter
system, and the factions (CX-063)

## The lead's call: four verbs on any ship in range
| Verb | What happens (physically) |
|---|---|
| **Hail** | the ship answers with one radio line. Neutrals may offer a micro-job (CX-099) or a trade |
| **Threaten** | if your ship outclasses theirs (mass × armament), they drop cargo (floating, towable) and flee. Otherwise they turn hostile |
| **Bribe** | pay credits (scaled to their faction's greed) to let you pass. Concord fines if seen |
| **Request** | ask a friendly or Guild ship for help: it joins as a temporary wingman (CX-035) for one fight |

## Build
1. The four verbs on the comms radial, each resolved by data:
   - the threat ratio, from mass × armament against morale;
   - greed by faction;
   - standing.
2. **Outcomes are bodies and behaviours:** dropped cargo is physical, and fleeing is real flight. There are no menus
   with paragraphs.
3. **Lines** per faction voice (CX-063), from the lead's copy or `COPY-PENDING`.

## Targets
| Target | Measure |
|---|---|
| A threat at a ratio ≥ 1.5 succeeds ≥ 80% of the time, at ≤ 0.8 ≤ 20% | a seeded sim test |
| Dropped cargo is towable and sellable | a test |

## Don'ts
- No dialogue trees (a refusal). One line per response.
