# Desktop shell

Electron serves the browser game through `main.cjs`. `preload.cjs` limits Node access.
Both shells share `scripts/lib/saveFileHost.cjs`.

`SPACEFACE_ELECTRON_TEST_MODE=isolated-evidence` keeps test saves separate.
`npm run check:launch-policy` covers [launch behavior](../docs/systems/platforms.md).
