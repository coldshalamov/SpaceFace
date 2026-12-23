# What each pile of content is for

The repository lists about 5,700 things of 267 kinds. This page says what becomes of each large pile, so nobody polishes one no player meets.
**Ship** means on an ordinary route at the sale. **Later** means it waits for its milestone. **Fold** means it becomes part of something else. **Go** means it is removed with whatever replaces it.

### KIND-01 What is the rule for any pile?

**Decision.** A thing ships if a player meets it on an ordinary route and would miss it. Otherwise it folds, waits or goes. Saved ids always keep loading. No pile is improved before its first item is met in play.

**Why.** Most of the content was never seen by anyone.

**Check.** Take ten items from any pile. Say where a player meets each.

**Now.** Partly — a rule here. Row STRUCT-CUT-DOORLESS-MODES is the first cut.

**Picture.** No

### KIND-02 Swarm piles?

**Decision.** As below:

| Kind | Fate |
|---|---|
| Course rounds, enemies, bosses, stakes, starter hulls, unlocks, dares | Ship (rounds, enemies, bosses, difficulty, between-runs) |
| Survival waves, acts and the older courses | Fold into the one course |
| Swarm events, twists, mutators, room machines, kill machines | Ship, one a round at most |
| Draft offers, ranks, pairs, evolutions, legendaries | Ship: about 30, 10, 5 and 7 |
| Old 500-item weapon set, capital copies, special weapons, hero and signature weapons | Fold into eight verbs (WPN-14) |
| Hazard totems, status effects, reactive matter, light and lens puzzles | Ship only where a room uses them (WPN-10, WPN-12) |
| Capital boss encounters | Six ship, two swap rooms, the rest wait (BOSS-09) |
| Fortify sockets and devices, Hangar, League, Circuit, Gauntlet, orbital gallery, line trials | Go; the best trials become dares |
| Moments, streak names, trick receipts | Fold into the charge sheet (JUICE-06) |
| Codes and cheats | Ship (ACC-06) |

**Why.** Swarm is small on purpose.

**Check.** Open the Swarm door as a new player and find nothing that is not on this list.

**Now.** Partly — most of the "Go" row is still in `src/data/`.

**Picture.** No

### KIND-03 Adventure's jobs and events?

**Decision.** As below:

| Kind | Fate |
|---|---|
| Works contracts, bounties, freight and courier jobs, warrants | Later, each with a load and a problem (ECON-05) |
| Encounters and set pieces | Later: ten that use the Rope first, the rest as stock |
| Activity pockets, roaming stories, wreck missions, wreck court cases | Later, at most one near you at a time |
| Alien life missions and the Bloom's stages | Later, with their sector (WORLD-11) |
| Races, race contracts, tournaments, Rope sports | Later, through real lanes, reached from a person at a dock |
| Rivals, warrant hunters, named aces, nemesis records | Later: Sable first, one a sector |
| Raids and pirate doctrines | Later (BUILD-05) |
| Kettle line, Last Shift clues, Red Kite marks, spectrum cases, moral traps | Later, only where their sector is dressed |
| Heists and the outlaw ladder | Later (ECON-10) |
| Timed world events | Later (WORLD-06) |

**Why.** Forty kinds of job can share six problems.

**Check.** In the first hour no two jobs feel alike.

**Now.** Partly — most have code and no place in an ordered hour. Counted by `scripts/fleet/inventory.mjs`.

**Picture.** No

### KIND-04 Things to buy, carry and fit?

**Decision.** As below:

| Kind | Fate |
|---|---|
| 66 goods, rock kinds, ores and alloys | Ship as they are, three shown first (ECON-03) |
| Ships | Four in the Pit. Outside, one ladder of prices (ECON-01) |
| Modules, fits, blueprints, affixes, capital parts | Later: each visible on the hull, or it folds (GROW-06) |
| Pilot Tree, tech nodes, research | Tree and Rope Class stay. Research goes (GROW-01) |
| Relics | Later: eight, one power each (GROW-03) |
| Site machines, robots, belt charters and doctrines | Ten machines, the rest folds (BUILD-02) |
| Paints, decals, finishes, plates and titles | Ship as rewards, never sold for real money |
| Traders, drones, outposts, fences | Later: a person or a place first, a menu last |

**Why.** Every purchase should be something you can point at.

**Check.** Look at your ship and name what you bought.

**Now.** Partly — nearly all exist as data. Counted by `scripts/fleet/inventory.mjs`.

**Picture.** No

### KIND-05 Things to read and hear?

**Decision.** As below:

| Kind | Fate |
|---|---|
| Codex pages | Keep, optional, no pop-ups (STORY-06) |
| Mail | Three kinds: a job, a consequence, a joke. The rest goes |
| Radio lines, barks, bar rumours, station signs, band channels | Keep: one speaker at a time (VOX-01, VOX-07) |
| Crew candidates | Later: a person who works a machine you own, not a menu of moods |
| Festivals | Later, as timed events, never by the real calendar |
| Named lane contacts | Later: three at each dressed dock |
| Achievements and titles | Fold into dares (META-05) |
| Sound recipes | Keep the ones a player hears; five become recordings (SND-01) |
| Settings | Six on page one (ACC-04) |
| Moral traps, endgame choices | Later (STORY-04) |

**Why.** Reading is a spice.

**Check.** Nobody closes an unread page to get on with the game.

**Now.** Partly — all exist, in larger numbers. Counted by `scripts/fleet/inventory.mjs`.

**Picture.** No

### KIND-06 Things that stand in the world?

**Decision.** As below:

| Kind | Fate |
|---|---|
| Space kit pieces, wreck models, rock bodies | Keep as one shared stock. Reuse before making a new one |
| One-off wonders | One per dressed place (WORLD-02). The rest wait for their sector |
| Station signs, billboards and posters | Keep: official stencil with a spray answer (ART-01). No ad nobody can read in flight |
| Solid shapes of big machines | Keep only where a player can touch the machine. The shape must match the picture |
| Mission conditions and triggers | Keep the ones a job uses. The others fold |

**Why.** A place needs one thing worth looking at, not a hundred.

**Check.** Fly past anything. If it looks solid, it is.

**Now.** Partly — live as data, `src/data/everydaySpaceKitDressing.js`, `src/data/stationSigns.js`. Row FX-SECTOR-WONDER open.

**Picture.** No
