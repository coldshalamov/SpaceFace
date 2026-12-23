# test/

- Run your own files: `node scripts/test-kit/own-tree.mjs --own=<your files> -- node --test test/<name>.test.mjs`. Other agents' dirty files
  are served at HEAD, so a red is yours. Only module loads are redirected: a test that reads source with `fs` sees the working tree.
- A test that was already red isn't yours to fix; name it and move on.
- Compare scene objects with `assert.ok(mesh.parent === expected, 'wrong parent')` or by id. Passing a connected Three.js scene to an
  assertion formatter ran Windows out of memory.
- Use seeded state and simulation time, not wall-clock sleeps. Take payloads from what the live producer sends.
- `*.expected.json` goldens are recorded by the batch verifier, never edited by hand to make a change pass.
- Tests of player behaviour, saves and ownership are worth having. A test that pins a document's wording, a queue's shape or a process step
  can be deleted, and a test that pins a rule you were asked to change gets rewritten.
