# Saves

`saveSystem.js` handles save events. `pageSaveHost.js` owns the browser writer and
`saveClient.js` connects the active simulation. Receipts match both connection serial and
request ID. The page checks scope before forwarding bytes. Quit drains pending writes.

## Compatibility

`src/data/saveVersion.js` defines `CURRENT_VERSION`. Each version adds a repeatable
migration in `migrations/`, registration in `migrations.js` and a fixture in
`test/fixtures/save-migrations/`. `npm run check:save-schema` checks the generated schema.

Restore checks format, version and checksum before migration and a single apply.
The checksum covers canonical `data`, excluding the thumbnail. Backup restore shares
the same `saveVersionWindow.js` limits. Retired content returns `older_version`.
A superseded restore should leave the current game and its messages alone.
Old saves normalize to `rapier-dynamic` and `sg06-tactical`, dropping `flightBackend`
and `runtimeProfile`.

Profiles hold settings, achievements, Crucible history and racing. Swarm owns its checkpoint.
Ironman locks on playtime or a stamped latch. The [platform guide](../../docs/systems/platforms.md)
covers file storage and hosted IndexedDB.
