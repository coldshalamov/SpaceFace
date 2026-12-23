# assets/portraits/

Portraits for the station bar and contacts. Not used in the flight HUD.

- Registry and keys: `src/data/portraits.js`. Loader and fallback: `src/ui/portraitArt.js`. Main consumer:
  `src/ui/station/screens/bar.js`. A file on disk is not wired until it is registered and bundled (`check:asset-reachability`).
- Station locals: `src/data/localPortraits.js`, files in `assets/portraits/locals/`, briefs in `tools/art/local_portrait_briefs.py`
  (owner ruling 2026-10-03: generated faces replace the canvas doodle). It is a pool of distinct people per role; each local gets one by
  station and bar slot, and the main registry refuses role-to-photo mapping. Grow a pool by adding files and raising its count.
- Keep contact keys stable, with a deliberate fallback, and record where new art came from.
- Each recurring face is a particular person caught by a plausible camera, not a genre mask. Judge it at 64px and 38px, next to the others.
- Direction: `assets/concept/people/CANONICAL_PORTRAIT_DIRECTION.md`, `assets/concept/people/DEPTH_CONTACT_PORTRAIT_DIRECTION.md`.
