# fh2-converge-hold-comments-delete: Old "wait" comments in sim and data code stop giving orders

- **Player gets:** Nothing directly. An agent reading the code no longer meets "do not auto-enable until", "until then DEFAULT OFF" or "flip only when", the hold language AGENTS.md voids.
- **Feel / skill / environment:** n/a (backend).
- **Design call:** Comment-only sweep of the sim-lane folders (`src/core`, `src/systems`, `src/sim`, `src/ai`, `src/combat`, `src/data`, `src/runtime`, `src/audio`). The three known sites are owned elsewhere so no two jobs write one file: `simCoreFlags.js:147` dies with the file (field-arms job), `renderer.js:9582` goes in `fh2-converge-render-probe-arms-delete`, `uiRoot.js:1091` goes in `fh2-converge-dead-ui-modules-delete`. This job runs last and deletes every remaining order-comment the Grep finds: `DEFAULT OFF`, `do not auto-enable`, `Flip to true only when`, `until the show`, `HOLD`, `PARKED`. Delete the ones that are orders; leave the ones that describe behaviour. If a hit sits in `src/render` or `src/ui`, list it in the report instead of editing. Whole retired plan files are not touched.
- **Build:**
  1. Grep the six phrases in the sim-lane folders.
  2. Edit comments only (and the dead branch a comment names, only when that branch is the named thing).
  3. `node --check` each edited file. Several of these files are dirty in the tree from other agents: edit and stage only your own hunks, commit by path, never restore or checkout a file.
- **Files:** Any sim-lane `src` file the Grep proves. **Lane:** sim
- **Deletes:** The hold comments.
- **Done means on:** The six phrases find no order-comment in the sim-lane folders.
- **Check:** node --check on each file; npm run -s check:sim (comments only: exact).
- **Budget:** 20 minutes. **Seat:** deepseek
- **Depends on:** fh2-converge-sim-flags-field-arms-delete, fh2-converge-dead-ui-modules-delete, fh2-converge-render-probe-arms-delete, fh2-converge-audio-legacy-beds-delete
- **Wave:** 4
