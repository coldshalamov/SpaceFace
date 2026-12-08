# fh2-content-first-hour-build-name: Your build gets a name you can say out loud

- **Player gets:** The hand header and Run Over call your build by name ("Hail of Knives"), and the share code carries it.
- **Feel / skill / environment:** Feel: identity. Skill: the name shows what you committed to. Environment: none.
- **Design call:** Families come from the `fh2-feel-swarm-curve-01-primitive-table` (the dependency): gun = +1 Shot, Rapid Fire, Pierce, Bounce, Flame, Knockback; body = Plating, Shield; mind = Strong Mind, Wide Mind; rope = Long Reel. Take the top two families by total rank (ties: gun, rope, mind, body). The rows, in the brief so the builder never invents: gun+rope "Reel and Rattle", gun+mind "Hail of Knives", gun+body "Iron Rain", rope+mind "Long Thought", rope+body "Anchor Man", mind+body "Calm Hull". One-family fallbacks: gun "Gunline", rope "Reeler", mind "Mindful", body "Bulwark". Ten rows total (6 pairs, 4 singles) plus the bare case; an empty build is "Bare Hull". Names are data in `runModifiers.js`.
- **Build:** 1. Name table and picker in `runModifiers.js`. 2. `runShareCode.js` gains an optional trailing name field; old codes must still decode. 3. Tests, including a decode of a pre-change code.
- **Files:** `src/data/runModifiers.js`, `src/core/runShareCode.js`, `test/swarm-build-name.test.mjs`. **Lane:** sim
- **Deletes:** none. The hand-header line goes to `fh2-feel-swarm-curve-05-hand-card-ui`; the Run Over line goes to `fh2-content-first-hour-run-over-build-and-again`.
- **Done means on:** the name reads from state on the ordinary route.
- **Check:** `node --test test/swarm-build-name.test.mjs`; the old-code decode test.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-01
- **Wave:** 2
