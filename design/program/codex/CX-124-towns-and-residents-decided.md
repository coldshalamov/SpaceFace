# CX-124: Towns and residents, decided. What each of the 18 towns is, its hazard, its landmark, and one resident with a want (implements CX-031/101)

Chunk: E/D · Wave 5 · Owners: the place data (CX-101) and the People tab (`station-hub`). Names come from COPY.md
§CX-101. Every town meets the Town Recipe (a dock, a job board, a market, one resident with a want, one hazard nearby,
one view). A resident's want is a **physical job** on the People tab (CX-099 kinds). The line below is their one
sentence.

| Region | Town | Character | Hazard nearby | Resident · want (exact line) | Job kind |
|---|---|---|---|---|---|
| The Reach | Helios Station | the trade hub, sunlit, Concord-watched | traffic lanes | Nessa Venn · `I need a crate moved before the auditor wakes up.` | Haul |
| The Reach | Tollgate | a toll station astride the lane | toll drones | the gatekeeper · `The toll drones are running loose. Bring them home.` | Tow |
| The Reach | Kestrel Yard | the yard you started in | the yard's crusher line | the yard foreman · `A tug went dead in the scrap field. Drag her in.` | Tow |
| The Belt | Ceres Belt Works | a mining cooperative | rock streams | the shift boss · `Survey the north seam. Ore, not rumours.` | Survey |
| The Belt | Ironhold | a fortified smelter | pirate scouts | the smelter chief · `Red Wake keeps tagging our ore barges. Escort one.` | Escort |
| The Belt | Last Seam | a dying mine town | collapse zones | an old miner · `Seal the last tunnel. Nobody else will.` | Sabotage |
| Ceres Deep | Coldwater | an ice-harvest station | cryo zones | the harvester · `Ice fields shifted. Map them before the next freeze.` | Survey |
| Ceres Deep | Rime Dock | an ice-locked dock | frozen wrecks | the dockmaster · `Break the ice off the Hollis and tow her clear.` | Salvage |
| Ceres Deep | Glassworks | a crystal refinery | crystal shards | the glassblower · `Bring me a core sample. A whole one.` | Salvage |
| The Storm | Spire Relay | a relay tower on the storm's edge | lightning | the relay tech · `The dish needs a part from the wreck below.` | Salvage |
| The Storm | Ion Market | a charged bazaar | ion surges | the trader · `Race this to the Spire before the storm turns.` | Race |
| The Storm | Lantern Ward | a lamplit shrine district | the lamp arcs | the warden of lamps · `A lamp went dark. Relight it by hand.` | Tow |
| Red Wake Waste | Bone Yard | a scrapper camp in a carrier graveyard | scavenger fights | the scrapper · `There's a black box in the third carrier. Get it.` | Salvage |
| Red Wake Waste | Cinder Port | a pirate port, uneasy | Red Wake patrols | the fixer · `Lose a Concord tail for me. Quietly.` | Sabotage |
| Red Wake Waste | Wake's End | the last port before the Quiet | drifting mines | the ferryman · `Clear the mines on the ferry line.` | Clear |
| The Quiet | Vigil | an outpost of the Quiet, no lights | darkness | a Quiet watcher · `Bring back the crew tags from the Frozen Fleet.` | Salvage |
| The Quiet | the Drift | a slow drifting colony | slow collisions | a drifter · `Push the Drift off its course before the well takes it.` | Tow |
| (Pit) | Kiln's Pit | the arena door in Adventure | — | Madame Kiln · `The floor's open. Bring a hull you don't love.` | Swarm round at your yard (CX-034) |

## Rules
- Each want is a real job: its completion has a physical outcome (CX-099) and a payout from CX-122's band.
- Completing a want changes the town once (CX-038's "places that change"). The resident's line then becomes the
  generic `Thanks. The Reach remembers.` (COPY).

## Targets
CX-101's validator plus: 18 of 18 wants completable by the route bot, each with its line shown exactly.
