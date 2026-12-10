# fh2-d-rig-delete-old-screens: The old Swarm hangar screen and the Shipworks fit tab are deleted

- **Player gets:** Nothing visible changes: the Rig is the only loadout screen.
- **Design call:** Delete the hangar picker and the fit panel code and every id that opened them; keep Shipworks as a station tab that opens the Rig, and keep anything in loadoutPresets.js the Rig uses. A source-reading test pins that the old ids are gone.
- **Build:**
  1. Remove the old paths and their layout rules.
  2. Add the test.
- **Files:** src/ui/screens/crucible.js, src/ui/station/screens/shipworks.js, src/ui/orrery/station-shipworksLayouts.js, src/ui/ship/loadoutPresets.js, test/rig-no-old-screens.test.mjs. **Lane:** screens.
- **Deletes:** The hangar picker UI, the Shipworks fit panel and their layout rules.
- **Done-when:** Only the Rig fits parts, in both doors. It lands switched on and wired into the ordinary route; no flag, no second path; the old path named under Deletes is gone in the same chain.
- **Check:** node --test test/rig-no-old-screens.test.mjs; node scripts/ui-bench.mjs --shot=station-shipworks --walk.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible; one fresh reviewer reads the diff; one fix round.
- **Budget:** 60 minutes.
- **Depends on:** fh2-d-rig-screen, fh2-d-rig-preview
