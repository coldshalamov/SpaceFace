# fh2-u-line-techniques: Five named Line techniques taught by one-line cards when you nearly do them

- **Player gets:** Sling, Pendulum dodge, Reel-shot, Hammer and Whip each get a name. Nearly do one and a single line tells you what it is called and how; do it and the game stamps it.
- **Design call:** Named, teachable rope moves turn accidental mastery into builds a player can say out loud. Detection reads existing throw and swing events; a bonus never breaks the rope-never-refuses law and never differs between doors. It rides on the mastery-marks stamp job (same stamp surface), so it waits for it.
- **Build:**
  1. Add five detectors to src/systems/swarmJuice.js reading the existing release and swing events.
  2. Show the near-miss card and the stamp in src/ui/swarmJuiceHud.js; each card at most once per run and once ever when learned.
  3. Add test/u-line-techniques.test.mjs: each detector fires on its input trace and not on a plain throw.
- **Files:** src/systems/swarmJuice.js, src/ui/swarmJuiceHud.js, test/u-line-techniques.test.mjs. **Lane:** screens.
- **Done means on:** Doing a pendulum dodge in a normal run shows its name once. It lands switched on and wired into the ordinary route; no flag, no second path.
- **Check:** node --test test/u-line-techniques.test.mjs through own-tree.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible, one fresh reviewer, one fix round.
- **Budget:** 70 minutes.
- **Depends on:** fh2-feel-verbs-mastery-marks
