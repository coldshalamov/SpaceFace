# design/

Start at [the build map](../build_map.md#which-plan-to-use) for order and scope. The [owner's rulings](overhaul/00_RULINGS.md) resolve intent. The [bible](bible/README.md) indexes design decisions. Inspect the current code or game for what actually works. Keep new sector and level plans on the world PR.

| Path | What it is |
|---|---|
| `design/overhaul/` | Owner decisions, original game description and detailed background |
| `design/game/` | Content and feel: the Armory, the Pit, jobs, arenas, story, first hour |
| `design/frontend/` | `STATION_STANDARD.md` is the current look for screens; `ORRERY.md` is the retained visual language |
| `design/VISION.md`, `design/GDD_2_0.md`, `design/FEEL_CONTRACT.md` | The fantasy, the pillars, the feel bars |
| `design/adr/`, `design/lab/adr/` | Architecture decisions |
| `design/program/` | Engine constraints (`engine/`), packets (`fleet/`), idea shelves and older programs. Facts only, never orders |
| `design/expansion/`, `design/alien-ecology-program/`, `design/depth-program/` | Kept for later |

New work is a row in `plans/first-hour/fh2-jobs.json`, with a brief under `plans/first-hour/briefs/` if it needs one, rather than a new plan
document. Retired plans live in git history.
