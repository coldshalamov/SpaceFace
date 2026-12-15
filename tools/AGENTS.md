# tools/ agent notes

This tree contains authoring, export, inspection, and production-controller utilities. Tool output is
not runtime truth until it is promoted through the owning manifest/build/integration path.

- `tools/art/` and `tools/blender/` preserve asset IDs, provenance, semantic materials, sockets,
  transforms, reproducibility, and validation metadata.
- `tools/production/` implements an optional explicitly activated campaign workflow. Its packet and
  submission semantics do not constrain ordinary feature implementation.
- A tool never passes by lowering visual quality, deleting validation, or wiring an unaccepted
  candidate directly into runtime.
- External assets require documented origin, license, hashes, and adaptation role.
- Export and promotion go through the release asset build (`scripts/build-sg04-release-assets.mjs`).
  It holds a build mutex folder (release.__lock) under `assets/ships/` while a build runs and stages
  into a staging folder (release.__building); what each folder means and how to clear a stale one is
  in `docs/COMMON_BUGS.md` §3 "Release build folders".
- The Helios hub Blender builders (`tools/blender/build_m4_helios_hub_v10.py` and its v2–v9
  siblings under `tools/blender/`) write an authoring lock folder beside their own output under
  `assets/ships/` for the length of a run and remove it on exit; a lock left by a crashed run can be
  removed once no Blender build is running.
- Generated/scratch outputs stay outside tracked source unless the artifact-retention policy admits
  them. See `docs/ARTIFACT_RETENTION.md`.
