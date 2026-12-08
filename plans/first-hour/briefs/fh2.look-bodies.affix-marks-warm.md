# fh2-look-bodies-affix-marks-warm: Champion affix hardware stays in the warm family, so cool light still means friends

- **Player gets:** A champion's shield dome, claw and command mast glow amber, ember or crimson like every other enemy light, so the one cool-coloured thing on the field is still you or an ally.
- **Feel / skill / environment:** Feel: a clear colour code. Skill: read the champion by its silhouette and its glow, in a crowd. Environment: the glows fall on the deck.
- **Design call:**
  - Advisor call 2: "Hostile trims stay in a warm family; cool colours are reserved for the player and friendlies." The affix marks are built (lawArenaDressing.js ~1568-1700, one little machine per `data.swarmAffix`), but two use cool hues today: shielded and magnetic are "tide cyan", splitter and commander "brood green". The silhouettes stay exactly as authored (keep list).
  - New hues, by affix: shielded amber 0xffb02e, magnetic amber 0xffb02e with a crimson claw tip, splitter ember 0xff6a2a, commander crimson 0xff3340, volatile and hasted stay ember (already warm). A veteran's dark collar stays.
  - This is the visual half of the champion read; the name and affix word live in fh2-feel-swarm-curve-17 (nameplate).
  - The file has uncommitted edits from other agents: change only the hue constants inside the affix builders and keep every other line as is.
- **Build:**
1. `git diff -- src/render/lawArenaDressing.js` first; edit only the affix hue constants and the comment block at ~1568-1585 (also delete the stale mention of tintSwarmHostileHull, which no longer exists).
2. Test (test/affix-marks-warm.test.mjs): every affix id maps to a warm hue (red channel above blue channel by at least 2x); none of the four cool values remain.
3. Open a Swarm still with a champion (foundry-r12-t700) if one is present.
- **Files:** src/render/lawArenaDressing.js, test/affix-marks-warm.test.mjs. **Lane:** render
- **Deletes:** The cool tide-cyan and brood-green affix hues.
- **Done means on:** Always on for every affixed hull.
- **Check:** node --test test/affix-marks-warm.test.mjs; existing lawArenaDressing tests.
- **Budget:** 40 minutes. **Seat:** lane
- **Depends on:** fh2-look-bodies-hostile-warm-trims
- **Wave:** 3
