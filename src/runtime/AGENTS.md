# Runtime bindings

`authoritativeSystemManifest.js` binds the [schedule](../sim/schedule.js) to profiles.
Browser, worker and headless flights use `production`.

`node scripts/generate-system-bindings.mjs` regenerates the page, worker, Node and
mode tables. `--check` compares them without writing.

For a missing system, consider its registered name or alias, then `boot` for construction,
`modes` for updates and `eventModes` for hot event filters. DOM-only prompts use `nodeSafe: false`.

`rosterRevision` tracks ordered membership, including reused IDs. Transforms and mesh
readiness can change each frame even when membership holds. `projectileDrawFrames.js`
reuses a pose only when a newer commit extends the retained path.
