# fh2-converge-title-attract-tape-delete: The dead title attract tape and its 292 KB data file are deleted

- **Player gets:** A smaller download and no stale tape. The title shows the punk smiley plate (owner's logo direction), not a recorded fight.
- **Feel / skill / environment:** Feel: the title opens at once. n/a otherwise.
- **Design call:** Converge packet D-C1. Delete `src/sim/titleAttract.js`, `titleAttractTape.js`, `titleAttractTapeData.json` (292 KB), `scripts/bake-title-attract.mjs`, `test/al-show-3-attract-4242.test.mjs`, the `releasePackaging.mjs:273` entry, `src/sim/AGENTS.md:5-9`, the comment at `killcamTape.js:7`, the qualifier at `titleDoorsLayouts.js:77`. Rewrite `opening-environment-admission.test.mjs:144-176` to the cabinet tape. KEEP `test/title-attract.test.mjs` and `title-attract-asset-loader.test.mjs` if they import the live loader (check; if they import a deleted file, point them at the live one).
- **Build:** 1. Grep importers. 2. Delete and rewrite as above. 3. Confirm release packaging lists no missing file.
- **Files:** `src/sim/titleAttract.js`, `src/sim/titleAttractTape.js`, `src/sim/titleAttractTapeData.json`, `scripts/bake-title-attract.mjs`, `test/al-show-3-attract-4242.test.mjs`, `test/opening-environment-admission.test.mjs`, `src/sim/AGENTS.md`, plus the one file each that `Grep` names for `releasePackaging`, `killcamTape` and `titleDoorsLayouts` (comment-level edits). **Lane:** sim
- **Deletes:** ~700 lines plus a 292 KB data file.
- **Done means on:** The title loads with no attract tape; packaging is unchanged otherwise.
- **Dirty-file rule:** `git grep` proves zero importers for each file at HEAD before it is deleted (a file with an importer stays, and the report says so); Several of these files are dirty in the tree from other agents: edit and stage only your own hunks, commit by path, never restore or checkout a file.
- **Check:** node --test on the three attract/admission tests and `releasePackaging` tests; node --check.
- **Budget:** 35 minutes. **Seat:** deepseek
- **Depends on:** none
- **Wave:** 3
