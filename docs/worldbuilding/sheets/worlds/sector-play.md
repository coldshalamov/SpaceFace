# Sector play sheets · what a pilot does in eight sectors

> **22 December 2026.** The [world pages](../../../../design/overhaul/world/README.md) win over this sheet: they say what is in each sector and what you do there. What stands here is the route, the rumours, what the law does and which Rope head is sold where. The Directorate Tower, the Hush, the Hook, the capsized bazaar and the Trophy Wall are replaced.

**What the player gets.** In each of eight sectors the pilot sees one moving thing worth flying to from the arrival gate,
touches it with a verb they already own, meets three people who each want something (started by flying near them), learns
what the law does here and what kills you here, finds two jobs (one smarter from overhead, one smarter from behind the
ship), one place above or below the lane, one Rope head sold nowhere else, and leaves with a bar rumour that names the next
sector's wonder and the gate to take.

**Touches.** The play section of each world sheet: [Helios](s1-helios.md), [Ceres](s23-meridian.md), [Vesta](s23-vesta.md),
[Nereid](s45-nereid.md) (new), [Pallas](s45-hollow.md), [Nyx](s45-nyx.md) (new), [Kepler](s67-kepler.md) (new),
[Sker](s67-sker.md). Builder jobs: group `sector-play-sheets` in `plans/first-hour/fh2-jobs.json`
(spec `.devshots/fleet/lead-1220/specs/DIRECT-SECTOR-PLAY-SHEETS.spec.mjs`).
**Check in play.** Fly the route below on one save. In each sector: the wonder's far light shows in the first frame after the gate, one
resident speaks within 300 wu of their mark, the shipworks shelf carries that sector's Rope head and no other station does,
and the bar's rumour names the next stop. Director DIRECT-SECTOR-PLAY-SHEETS, 21 December 2026.

## 1 · The route, and when each wonder is first met

Each rumour names the next stop and the gates to take; two of them cross a sector on the way (the sector graph in
`src/data/sectorAnchors.js` is not a line). Each wonder is a first sight in hours 3 to 40; none repeats the Mill (Adventure
min 58) or the hatch under the lane (min 105) that DIRECT-TEN-MOMENTS spends in the first two hours.

| # | Sector (tier, security) | Wonder, and its verb | First touched | Sold only here | Rumour points to |
|---|---|---|---|---|---|
| 1 | Helios Prime (0, 0.98) | The Directorate Tower: 48 lit rows tick root to tip; at Wanted 2 the Post Lift carries your file up its roof rail. **Rope** the lift off the rail and your file is lost. | seen min 1; touched hour 3+ | Coupler Head 4,200 (cheapest here; unchanged) | Ceres gate |
| 2 | Ceres Belt (1, 0.72) | The Cathedral and the Mill (existing rows); hours 3+ are its vaults (DIRECT-DEEP-PLACES). | hour 1 | Breaker Head 16,000 | back through Helios, Vesta gate |
| 3 | Vesta Forge (1, 0.60) | The Furnace Crown and the Pour (FX-SECTOR-WONDER). **Throw** a body in: gone. | hours 2-4 | Weld Head 20,000 | Tethys gate, then Nereid gate |
| 4 | Nereid Shoal (2, 0.30) | The Shoal: ice melts in sunlight, three bergs throw shadow lanes. **Tow** in the shade and it arrives whole. | hours 6-9 | Bell Head 30,000 | Io gate, then Pallas gate |
| 5 | Pallas Drift (2, 0.42) | Ravel's loom: 24 stones and one empty slot in a weave under a ghost moon. **Rope** one out, let go, it flies home through whatever is between. | hours 8-12 | Index Head 46,000 | Nyx gate |
| 6 | Nyx March (2, 0.28) | The Hush: a breathing violet curtain; inside, no marks on the glass and no Wanted. **Rope** a lamp in to carry light. | hours 12-16 | Hush Head 28,000 | Kepler gate |
| 7 | Kepler Scar (3, 0.12) | The capsized Scar Bazaar, rocking upside down. **Swing** on the Hook, its mast tip, across the radiation scar. | hours 16-20 | Barb Head 18,000 | Sker gate |
| 8 | Sker Haven (3, 0.08) | The Trophy Wall: a plate for every Reach kill, and yours after you die here. **Rope** your plate off and it rides your hull. | hours 20-28 | Evidence Clamp 52,000 | Veil gate (the Lit Veils) |

Tethys Junction is played through Contract 47-A Books 1-3 (`plans/first-hour/briefs/dir.47a-books-0-3.md`) and is crossed
here only on the way to Nereid. The `src/data/sectorWonders.js` sites (the Ship Inside the Ice at Nereid, the Unwritten
Bridge at Nyx) stay each sector's work site; the canon wonder above is its landmark.

## 2 · Calls that hold for all eight

| Call | Tradeoff, and why this side |
|---|---|
| Every wonder verb is one the pilot owns by hour 3: the Rope, a throw, a swing. No wonder needs a power or a relic. | Fewer "now I can finally" beats; any hull can touch any wonder on the first visit. Relics keep their own sites (`plans/first-hour/briefs/dir.relic-sites.md`). |
| Each later sector's wonder and residents live in **one flight plant** (`src/systems/plants/`, `modes:['flight']`, `sectors:[...]`), spawned on approach, speaking through `comms:popup`, paying through `economy:grantCredits`, remembering through `state.story.flags`. Residents sit in a second file the plant calls, so only the six wonder rows touch the plant registry. Helios's residents stay on staged scenes (CONTENT-HELIOS-WANTS, already written). | A plant per sector is one file a builder can read whole, and residents never fight, so they need no encounter pressure budget. Helios keeps the staged-scene tech because its row is already cut and its scenes recur through aceMemory. |
| Bodies the pilot can rope are **real physics bodies**: spawned with `helpers.spawnEntity`, moved only by setting `vel` or by the physics. Never write `pos` by hand the way `heistWarshipPourPlate.js` does (lines 76-81, 99-102): the Rope must pull what the plant moves. | Slightly harder steering code; in exchange the Rope, collisions and throws all work on wonder bodies the same as everywhere. |
| Budget: a wonder adds at most 30 simulated bodies; its spectacle is render-only and instanced. A resident file adds at most 4. | Density against frame rate on an Intel laptop: the Shoal and the ghost moon are drawn by the hundred, simulated by the dozen. Only simulated bodies are lit to read as touchable. |
| A want is solved with a verb, never a menu. Walking away keeps it open; nothing times out except where a sheet says so. | Fewer branches; every resolution is something done with the ship. |
| Each sector keeps its own palette, light key, sound bed and silhouette (director call C2). Nereid, Nyx and Kepler get their own look moods instead of sharing Haumea's, Tethys's and Vesta's. | Three more moods to keep; in exchange a screenshot of any of the eight names its sector. |
| The exclusive shelf is one Rope head per station, at `HEAD_PRICES` (`src/data/lineProgression.js:82`), matched to who makes it where it fits (Drift at Ceres, a welding head at the Forge, the crystal-cracking Bell with Nereid's ice crews, Archive stock via the Drift Auction at Pallas, Quiet at Nyx, Reach at Kepler, Concord stock off Sker's impound shelf). A head sold at its home port needs no Swarm unlock there, the rule the Coupler already has. Magnet, Override, Spore, Seal and Multi-latch stay on every shelf. | One kind of thing per shelf keeps the rule plain and spends the Rope's priority. The Magnet (58,000) would have matched the Forge's Pitborn but priced an hour-3 shelf out of reach, so player cost beat the lore match. |
| Two board jobs per sector by world recipe 1 (`docs/BUILD_RECIPES.md`), clerks' voice, no units, verbs owned by then. The view never switches; the job makes one view smarter. Losing a chase fails nothing; the job stays on the board. | These ten count toward DIRECT-TWO-VIEW-SET's twelve. |
| The next-sector rumour answers the barkeep's rumours question first until the pilot has visited the sector it names (`state.world.discovery[sectorId].visitedCount > 0`), ahead of the house war and the dock rumour; after that the bar returns to today's order. | The house war and the dock story lose some airtime early; the pilot always knows where to go next. |
| Places above or below the lane are named here and built by DIRECT-DEEP-PLACES (height exists only inside marked places). | No height work lands from these sheets. |
| Words: clerks under ten words with one object; radio people in sentence case, three lines at most; numbers on a receipt are words or a credit sum, never a fight readout. | — |

## 3 · Disagreements (built on the call anyway)

- Canon puts the Hush in Nyx March; the code also calls a silent planet in Eunomia Gulf "the Hush" (`src/data/flavor/070-hush.js`, `planet_hush`). These sheets build the Nyx Hush; the Eunomia planet should be renamed in a later tidy so two places never share a name.
- FX-SECTOR-WONDER says "for the other sectors … one job per sector, copied from this row". This group replaces that copying for Helios, Nereid, Pallas, Nyx, Kepler and Sker; its Vesta half stands.
- Nereid's work site is "The Ship Inside the Ice" in code; canon's wonder is "the Shoal". Both stay: the Shoal is the landmark, the ship is a job in it.

## 4 · Changes to existing rows (the lead applies these)

| Row | Change |
|---|---|
| FX-SECTOR-WONDER | Replace "For the other sectors, take the wonder the canon table names and give it motion and a verb by the same rule; one job per sector, copied from this row." with "Helios, Nereid, Pallas, Nyx, Kepler and Sker are built by group `sector-play-sheets` (docs/worldbuilding/sheets/worlds/sector-play.md); do not copy this row for them." |
| DIRECT-DEEP-PLACES | Add candidates: under the Shoal at Nereid (the Ship Inside the Ice's keel below the floe sheet); under the False Gate at Nyx March; the Trophy Wall's crane well at Sker Haven. The Tower shaft's lift is the Post Lift from SIM-TOWER-POST-LIFT. |
| DIRECT-TWO-VIEW-SET | The jobs in CONTENT-CORE-VIEW-PAIR, CONTENT-NEREID-JOBS, CONTENT-PALLAS-JOBS, CONTENT-NYX-JOBS, CONTENT-KEPLER-JOBS and CONTENT-SKER-JOBS (ten) count toward its twelve; design the other two and its six fights. |
| CONTENT-HELIOS-WANTS | Name the tolled miner Dace Holm and the salvor Ketty Brask, so this sheet and the scenes agree. |
| CONTENT-FINDS-OPEN-DOORS | Gate beacons that name the next sector reuse the CONTENT-NEXT-SECTOR-RUMORS lines verbatim; one wording per place. |
