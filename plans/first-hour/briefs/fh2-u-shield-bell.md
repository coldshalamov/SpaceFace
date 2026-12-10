# fh2-u-shield-bell: Tow a Shield Bell that carries a protective bubble on your line

- **Player gets:** A towable bell that holds a shield bubble. Drag it over an ally or a fight and shots stop at the bubble; defence becomes a place you tow through the fight.
- **Design call:** A towable hazard need not be a trap. The bell reuses the existing pylon shield eligibility rule exactly (one shield rule, not two): whatever the pylon bubble stops, the bell stops. The bubble is drawn as a surface sheet on the shots it stops, not a ring around anything.
- **Build:**
  1. Add a shield_bell kind to src/data/hazardTotems.js pointing at the pylon shield rule.
  2. Make src/systems/hazardTotems.js carry the bubble with the totem body.
  3. Add test/u-shield-bell.test.mjs: a shot into the bubble is stopped by the same rule the pylon uses.
- **Files:** src/data/hazardTotems.js, src/systems/hazardTotems.js, test/u-shield-bell.test.mjs. **Lane:** sim.
- **Done means on:** A towed Shield Bell stops shots in a normal save, under the same rule as the pylon. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-shield-bell.test.mjs through own-tree; npm run -s check:sim (re-record the golden in the same change if the change is meant to move it, otherwise a moved hash is a bug).
- **Risk tier:** Tier 3 (high): tier 2 plus check:sim (and behaviour-lock for replays it can move) and a migration with an old-save fixture where saved shape changes; strongest reviewer, one fix round.
- **Budget:** 70 minutes.
- **Depends on:** fh2-feel-environment-space-totem-director
