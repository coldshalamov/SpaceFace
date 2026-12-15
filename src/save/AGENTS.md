# src/save/

The versioned envelope. Schema version lives only in `src/data/saveVersion.js`.

- `src/save/saveSystem.js` is the registered `save` system (calendar clock, last in the update order). New Game boot lives on the main/worker host (`src/core/newGameBoot.js`, `src/main.js`); `src/save/saveSystem.js` only listens to the new-game events (`game:new`, `game:newGame`).
- `src/main.js` owns one `src/save/pageSaveHost.js` writer. The simulation gets a private `src/save/saveClient.js` port at init. Superseded requests close individually. The page keeps accepted work until its receipt arrives, keyed by connection serial and request id. Node runs codecs directly.
- `src/save/saveWorkerEntry.js` owns the worker listeners. SFS handles use `createSaveFileStore` with the page transport relay. The page assigns scope and verifies it before forwarding encoded bytes to preload, HTTP or IndexedDB.
- `CURRENT_VERSION` lives only in `src/data/saveVersion.js`. Each bump adds one pure, re-runnable `{from,to,fn}` module `src/save/migrations/vN-1ToVN.js` (registered in `src/save/migrations.js`) and one fixture under `test/fixtures/save-migrations/`. `src/save/saveVersionWindow.js` holds the supported window (`OLDEST_SUPPORTED_SAVE_VERSION = 26` to `CURRENT_VERSION`); saves below it, or naming retired hulls/sectors/pilot nodes, are refused as `older_version` ("Older version, can't be continued") without half-loading, and Restore backup obeys the same rule. Retired pre-window steps and fixtures are deleted when the floor advances. `SAVE_SCHEMA.md`, `docs/EVENT_ROUTING.md`, and `docs/SYSTEM_REGISTRY.md` are generated (`npm run generate` writes them; `npm run check:save-schema` only checks).
- Restore order: format, version at most current, checksum, migrate, then one apply. A failed or superseded restore must not publish the loser's error. Normalize backends to `rapier-dynamic` and `sg06-tactical`, and strip any saved `flightBackend` (the legacy flight backend is deleted). A saved `runtimeProfile` is deleted.
- Checksum is FNV-1a of canonical JSON `data`. Thumbnails (`src/save/slotStill.js`) sit beside `data` and are not in the checksum.
- Browser and Electron share the SFS file host. Hosted web uses IndexedDB through the same handles. The page opens `src/save/store/playerProfile.js` before simulation init. Profile records own settings, achievements, Crucible history and racing. Swarm owns progress and its resume checkpoint. Only the current simulation receives a player port. Quit drains the port before teardown.
- Ironman locks once the run has playtime or the latch is stamped. A corrupt or wrong-version save must not crash boot.
- Save checks cover the schema (`npm run check:save-schema`), import safety (`npm run check:save-import-safety`), envelope fuzzing (`npm run check:save-fuzz`), and the player save store (`npm run check:player-save-store`).

See `docs/systems/world.md` for saves and `docs/systems/platforms.md` for the save worker and store.
