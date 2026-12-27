# Asset tools

`scripts/build-sg04-release-assets.mjs` stages in `release.__building` while holding
`assets/ships/release.__lock`. Helios hub builders also lock beside their output.
If a build crashed, [recovery notes](../docs/COMMON_BUGS.md) cover stale locks
once the builder has stopped.

Asset IDs, sockets, transforms and provenance carry through export.
[Artifact retention](../docs/ARTIFACT_RETENTION.md) covers scratch output.
