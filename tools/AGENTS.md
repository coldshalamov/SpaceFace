# tools/

Authoring, export and inspection tools. Their output reaches the game only through the manifest and release build.

- Export and promotion go through `scripts/build-sg04-release-assets.mjs`. While it runs it holds `assets/ships/release.__lock` and stages into
  `release.__building`. `docs/COMMON_BUGS.md` §3 "Release build folders" says how to clear a stale one.
- The Helios hub Blender builders (`tools/blender/build_m4_helios_hub_v10.py` and its v2–v9 siblings) write an authoring lock folder beside
  their output under `assets/ships/` and remove it on exit. A lock left by a crashed run can be removed once no Blender build is running.
- Keep asset ids, sockets, transforms and provenance intact. Outside assets need an origin and a licence.
- `tools/production/` is an optional campaign controller; it says nothing about ordinary work.
- Scratch output stays out of tracked source (`docs/ARTIFACT_RETENTION.md`).
