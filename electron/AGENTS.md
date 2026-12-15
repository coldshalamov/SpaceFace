# electron/

Desktop shell only; it serves the same game route as the browser. Shell contract and launchers:
`docs/systems/platforms.md`.

- `electron/main.cjs` does not change gameplay, assets or reachability. Isolated evidence runs with
  `SPACEFACE_ELECTRON_TEST_MODE=isolated-evidence` and its own save store, never the player save
  directory.
- `electron/preload.cjs` is the bridge; Node reaches the page only through the existing API.
- Electron IPC and the browser loopback route use the same SFS host (`scripts/lib/saveFileHost.cjs`).
- `scripts/check-launch-policy.mjs` (`check:launch-policy`) is the contract. Shell concerns stay in
  this folder (`main.cjs`, `preload.cjs`, `windowState.cjs`, `autoUpdate.cjs`, `cacheSwitches.cjs`,
  `shipPreview.cjs`, `steamworks.cjs`, `workshopMods.cjs`).
