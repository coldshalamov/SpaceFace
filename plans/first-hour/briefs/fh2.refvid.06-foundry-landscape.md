# Recognise the same Foundry crossing from both heights

`fh2-refvid-06-foundry-landscape` · PLAY-SCENE · w2-art-foundry · [Build map](../../../build_map.md#flight-and-combat-decisions)

**Scenery first.** Use the existing hall dimensions and train state. If the actual geometry differs, align the paint to the live edge. The proposed skyline and freight markings cannot add hitboxes, obscure a threat, move the rails, change a timetable or open a new route. A change to physical clearance is a separate gameplay decision.

**Files:** `src/render/arenaSets/foundryLevelArchitecture.js`, `src/render/arenaSets/foundryStencils.js` **Lane:** render

**Check in play.** Recognise the same numbered bay during a pass. A cancelled train clears its warning.

## 07  Build a street you can find again

The Foundry has a railway, portals, a floor plan, opening props and machinery. The quickest way to lose its identity would be to put a second city on top. Use the railway as the long sightline. Give the existing places distinct profiles and new faces where a chase camera can see them.

### Plan of the freight road

The centreline is Z 800. The moving freight strip spans Z 764–836. Its rails sit at Z 787 and 813, and the partition openings at X ±1150 span Z 710–890. Use the existing partitions as two dramatic frames. The closed tunnels continue beyond the ends of the hall. They are working portals for trains and remain dead ends for this flight route.

| Along local X | Paint and silhouette | What a pilot does with it |
| --- | --- | --- |
| −2225 | 01 · Cooling racks. Three dark sloping fins, two short and one long. | Enter from the west. The matched fins give a fast impression of acceleration. |
| −1525 | 02 · Hammer shop. Big cyan numeral, a pair of moving press heads on the real press cycle. | Read the warning, pass on the clear side or push an enemy under a die. |
| −750 | 03 · Spool yard. Upright copper reels with one conspicuously empty axle. | Get out of the traffic lane and lead a pursuer around the real supports. |
| 0 | 04 · Transfer. Clear floor across the line. Broken white smile with the bolt missing. | The marked turn back to the start. Keep this crossing clear. |
| +750 | 05 · Pour house. Dark walls, thin hot seams and a tall staggered group of stacks beyond. | A close, strongly backlit pass. Give enemies a dark surface behind their pale rims. |
| +1525 | 06 · Crane shop. A hanging striped billet with a cut corner. | Existing moving loads read from a distance. Their visual and physical paths agree. |
| +2225 | 07 · Dispatch. A fan of enormous ivory rails and a terminating chevron. | Turn before the end cap. A barred tunnel silhouette says where freight goes and the pilot cannot. |

Use the earlier 250 m spacing for intermediate distance ticks. Anchor these seven numbers to the seven real bay columns. At each column stamp the number on the floor 100 m either side of the route centreline. Put the same glyph on the top and rail-facing wall of the nearest compatible existing structure in that column. Use actual geometry when placing signs. If no surface exists, use a flush floor stencil and a visible vertical plate on an existing partition or gantry in the column. No collisionless signposts.

**Construction recipe.** Preserve the existing 34 m sleeper interval. In the 22 m clear strip between the inner edges of the rails put a 10 m-wide illuminated industrial slot. Show 26 m of slot then one 8 m dark sleeper. Every fourth slot gets a heavy grate with three thick bars. Use a common world origin for these repeats so they line up across draw batches. Keep the hazard stripes at the existing outer edge. The glow is enclosed heat below a load-bearing rail bed. The player takes no new ambient damage from the paint.

Use the existing 110 m machine setback beyond the freight strip. Keep both partition openings and the collision-free routes admitted by the hall planner. Dress the existing machine bases first. The earlier 60 × 90 × 18 processing shed, 90 × 140 × 55 warehouse and 70 × 70 × 140 tower are envelope references for new modules. A new solid must enter the authored hall plan, obstacle lookup, both steering and projectile collision and sightline cutaway together. If a footprint conflicts, keep the gameplay opening and move the extra silhouette outside the wall. Never narrow an existing flight gap for decoration.

**Freight timing.** Derive all cues from the actual next train. Light the crossing strips in its direction of travel 2.0 s before predicted entry. At 0.8 s the final pair of lamps alternates and a low double clang comes from the approaching side. Hold solid warning while occupied. Extinguish after the last car clears. For a stationary or halted car show occupied stripes only. A cancelled dispatch clears its approach warning. The actual car already in the lane still blocks it. Use the train's real collision consequences for the switchman shot in §03. No arbitrary proximity reward.

### Give every bearing a signature

| Wall in hall coordinates | One distant object | Recognisable detail |
| --- | --- | --- |
| Negative X | Furnace group | Three uneven stacks, heights 180, 250 and 140 m above the cap, moving exhaust leaning together. |
| Positive X | Unfinished carrier | An 850 m dark keel held in two gantries. A tiny welding arc travels 110 m along its belly, rests, then returns dark. |
| Positive Z | Freight interchange | Preserve the existing far-works band. A stepped elevated line passes in front of its glow and disappears behind the stacks. |
| Negative Z | Broken casting wheel | A 340 m diameter wheel with a missing wedge. One amber tooth catches light at its upper edge on each 36 s revolution. |

Put the landmark bases at least 300 m beyond the wall face. Keep the near wall's deliberately low camera-side profile. Use fixed world locations and existing atmosphere so a pilot turning around sees the relationship reverse. The silhouettes live behind the playable hall. They never become targetable obstacles. A fast moving object nearby and a slow object in the distance sell the depth. Avoid a flat continuous black strip at eye height. Maintain the game's neon clockwork, bright bolts, cut sheet metal, stencils and irreverent sprayed faces.

Build through `src/data/foundryHall.js`, `src/render/arenaSets/foundryLevelArchitecture.js` (`freightRows` and `gatehouseRows`), `foundryStencils.js` (`createFoundryBackdrop`) and `foundrySet.js` in the same directory. Batch repeated rails and signs by material. Reuse the existing lifecycle for loading, culling and disposal. Use luminous surfaces for painted lights. One dynamic light per bulb is an unnecessary cost.
