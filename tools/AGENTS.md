# tools/ agent notes

This tree contains authoring, export, inspection, and production-controller utilities. Tool output is
not runtime truth until it is promoted through the owning manifest/build/integration path.

- `tools/art/` and `tools/blender/` must preserve asset IDs, provenance, semantic materials, sockets,
  transforms, reproducibility, and validation metadata.
- `tools/production/` implements an optional explicitly activated campaign workflow. Its packet and
  submission semantics do not constrain ordinary feature implementation.
- Do not make a tool pass by lowering visual quality, deleting validation, or wiring an unaccepted
  candidate directly into runtime.
- External assets require documented origin, license, hashes, and adaptation role.
- Export and promotion go through the release asset build (`scripts/build-sg04-release-assets.mjs`).
  It holds `assets/ships/release.__lock/` (its own mutex: a second build refuses to start while the
  owner pid in `owner.json` runs) and stages into `release.__building/`; what each folder means and
  how to clear a stale one is in `docs/COMMON_BUGS.md` §3 "Release build folders".
- Keep generated/scratch outputs outside tracked source unless the artifact-retention policy admits
  them. See `docs/ARTIFACT_RETENTION.md`.
