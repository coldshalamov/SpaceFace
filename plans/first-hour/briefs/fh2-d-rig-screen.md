# fh2-d-rig-screen: The Rig: the ship itself is the loadout screen, in both doors

- **Player gets:** Open the Rig from the Swarm door or from Shipworks and your own ship fills the screen with its slots on it; pick a slot, see the shelf, fit a part, see the ship change.
- **Design call:** One screen, one layout. The ship model is the centre; each slot is a lit hardpoint on it (neon clockwork: ticked ring, not a menu list as the main form). Picking a hardpoint opens its shelf beside the ship as the existing pilotCards faces. Swarm shows the Swarm shelf, Adventure shows the Adventure shelf with prices. Every control is reachable by keyboard, mouse, controller and touch. It is built on the layout kit once that lands; until then it uses the existing size rules.
- **Build:**
  1. rig.js and rigLayouts.js; register the screen.
  2. The Swarm door and the Shipworks tab both open it; the old hangar picker and fit panel are no longer reachable.
  3. Add catalog ids rig-swarm and rig-adventure; shoot both; --walk; open the PNGs.
- **Files:** src/ui/screens/rig.js, src/ui/orrery/rigLayouts.js, src/ui/screens/crucible.js, src/ui/station/screens/shipworks.js, scripts/lib/uiBenchCatalog.mjs. **Lane:** screens.
- **Deletes:** Unreachable-ing the old paths here; their code is deleted by fh2-d-rig-delete-old-screens in the same chain.
- **Done-when:** Both doors open the Rig on the default launch. It lands switched on and wired into the ordinary route; no flag, no second path; the old path named under Deletes is gone in the same chain.
- **Check:** node scripts/ui-bench.mjs --shot=rig-swarm and --shot=rig-adventure, then --walk; open the PNGs.
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 90 minutes.
- **Depends on:** fh2-d-rig-shelves, fh2-feel-swarm-curve-11, fh2-feel-swarm-curve-28
