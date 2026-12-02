# CX-138: The HUD content contract. Exactly what the HUD shows in each mode, and nothing else (guards CX-055 and every plan that adds UI)

Chunk: I · Wave 3 · Owners: the flight HUD (`src/ui/orrery/**`, the HUD CSS). **Rule:** a HUD element not in this
table is not allowed. A plan that needs a new one must replace an existing one in the same region, or appear only
contextually (the "When" column).

| Region | Element | Swarm | Adventure | When shown |
|---|---|---|---|---|
| Bottom left | speed dial + hull / shield / heat bars | yes | yes | always |
| Bottom left | power row (Pull, Shove, Pin, Bomb, Plow · Line · More) | yes | yes | always |
| Bottom left (above the cluster) | one alert line (e.g. `Shield down — protect the hull`) | yes | yes | ≤ 3 s, one at a time |
| Bottom right | minimap (CX-133) | yes | yes | always |
| Bottom right (under the minimap) | `M · Chart`, `Survey` | no | yes | always in Adventure |
| Top left | LV chip with the XP bar | yes | no | always in Swarm |
| Top left | objective card (`ACT I · FIRST SHIFT`, step, distance and ETA) | no | yes | always in Adventure |
| Top centre | round plate (`ROUND n · Name`, `n left`) + chain readout (from ×2) | yes | no | Swarm |
| Top centre | boss bar (name and segmented health) | boss rounds | boss fights | while a boss is engaged |
| Top right | scrap and score chip | yes | no | Swarm |
| Top right | credits (and `Ticket owed` until paid, CX-108) | no | yes | Adventure |
| Right edge | radio / channel card (a speaker and one line, or a road-cast card with up to 3 numbered choices) | Kiln only (≤ 3 per round) | yes | ≤ 6 s per line; cast cards until resolved or passed |
| Near the target | one callout (`RMB / F · Latch` style), ending in a diamond | yes | yes | while the action is available on the aimed body |
| Centre | the prompt keycap (`E · Dock`) | no | yes | in range of the action |
| Anywhere | the incident offer chip (CX-105) | yes | yes | 6 s at a calm second |
| Screen edge | damage wedge | yes | yes | ≤ 0.8 s |

## Never on the HUD
- Floating icons over enemies.
- Rings.
- Paragraphs.
- Stat tables.
- Debug counters, unless the owner overlay is on (CX-082).
- More than 3 minimap labels.
- More than one callout.
- More than one alert line.
- A second radio card.

## Targets
A HUD inventory test: during bot runs, enumerate the visible HUD elements per mode and fail on any element missing from
this table. The bench shots `flight` and `crucibleHud` match the table.
