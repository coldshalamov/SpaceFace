# CX-101: The world at scale. Six regions of places that pass the Town Recipe, generated from data and validated by bots

Chunk: E/D · Wave 5 (after CX-030, CX-031, CX-088) · Owners: the sector, region and place data (`src/data/**`
sectors, places, `travelLaneRoutes.js`), the place sets in `src/render/**`, and the Forge kit for any new place art

## Why
Adventure is "40+ hours to see it all" (01 §2). The first hour is being finished. The rest of the map must not be empty
lanes or copy-pasted stations. That is a refusal: "procedural places that play the same".

## The lead's call
Six regions (CX-088's skies). Each region holds:
- **3 towns** (the Town Recipe, CX-031: a dock, a job board, a market, a resident with a want, a nearby hazard, a lit
  landmark);
- **6 points of interest** (a wreck field, a pirate nest, a mining belt, a derelict, a gravity well or a planet edge,
  and a faction outpost);
- **lanes between them** (CX-097);
- **one regional boss encounter** tied to the campaign (CX-060).

Every place is **composed from data plus kit parts**, but each region has a **signature rule** so places do not play the
same:
| Region | Signature rule |
|---|---|
| The Reach | busy traffic |
| The Belt | dense rock to cue-shot |
| Ceres Deep | ice that freezes hulls (cryo zones) |
| The Storm | lightning that arcs to metal |
| Red Wake Waste | wrecks everywhere to crack |
| The Quiet | darkness, where only your lights reveal |

## Build
1. **A place schema and validator:** `scripts/validate-places.mjs` checks every place against its recipe (town or POI
   type). It covers required elements, reachability by the route bot, no floating props (CX-053's census), and lights
   with sources (CX-050's audit).
2. **Generate the regions' places from data,** one region per slice, each through the validator and a route-bot pass
   (CX-007: fly to every place, dock at every town, complete one job per town).
3. **Each region's signature rule** as a small, deterministic sim behaviour with a test.
4. **Content text** (town names, resident wants, landmark names) comes from the lead's `CX-101-names.md`. Until it
   exists, use neutral placeholder names marked `COPY-PENDING`, and never invent lore prose.

## Targets
| Target | Measure |
|---|---|
| 18 towns and 36 POIs pass the validator | the validator |
| The route bot reaches every place and completes a job at every town, with 0 dead ends | the bot |
| A blind check: a frame classifier (CX-088) identifies the region from a random frame ≥ 90% of the time, and places differ (no two towns share a layout hash) | the tests |

## Don'ts
- No procedural sameness. No place without a job or a fight. No lore paragraphs.
