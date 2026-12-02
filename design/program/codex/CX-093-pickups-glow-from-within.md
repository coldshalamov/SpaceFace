# CX-093: Pickups and canisters glow from their own material, read at a glance, and can be thrown

**Director's note · 2026-12-02:** the pickup range is 80 WU in the working tree, so most scrap is still on the floor at a round clear. CX-018 gap 4 makes the clear’s sweep visible; land the two together.

Chunk: B/H · Wave 4 · Owners: the pickups (scrap, canisters, cargo), the materials, and COMBAT-READ-1's finding
("pickups glow from their own material, not a drawn rim")

## The lead's call
- No rims, rings or bobbing icons.
- A pickup's kind reads from its own material light:
  - scrap: a warm metal glint;
  - a repair canister: a green-white lit band;
  - power charge: a violet core;
  - cargo: an amber placard light.
- Pickups are physical: you can latch and throw them. A thrown repair canister heals whatever it hits, so you can heal
  a wingman (CX-035).
- **Magnet pickup:** small pickups within 80 WU drift to your ship. Bigger ones need the Line.

## Build
1. Material lights per kind (a CX-050 source plus a small light-pool hook for the large ones only).
2. Physics on every pickup body (mass), and the throw effects.
3. Remove any rim, outline or ring on pickups (an audit test).

## Targets
| Target | Measure |
|---|---|
| 0 rims or rings on pickups | the audit test |
| In a mixed frame, the lead names 4 pickup kinds by colour and material alone | the frames |
| A thrown canister heals its target (sim test) | the test |

## Don'ts
- No floating icons.
