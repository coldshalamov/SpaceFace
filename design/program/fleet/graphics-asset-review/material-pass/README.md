# Material and texture pass

This is the current texture-review work list requested by the owner. It complements the existing
per-model journals and `coverage-status.json`: an older model pass does not by itself establish that
the current material mix has been reviewed.

- `packages.jsonl` lists each runtime render package, its current byte hash, and its material map
  slots. A map count is a screening aid, not a verdict: lights, glass, small trim and intentionally
  smooth surfaces may be correct without an image texture.
- `missingBaseColorUv` identifies package primitives whose base-color map references a UV set that
  the primitive does not supply. This is a specific diagnostic, not a substitute for a visual pass;
  investigate the runtime material path and source before changing the asset. For the three Ceres
  packages currently flagged, these primitives are explicitly non-render collision helpers; see
  their package events. The screen includes helpers and does not imply a visible defect.
- `visual-files.jsonl` inventories visual files under `assets/`, including authoring and third-party
  references. `source-or-runtime-unresolved` means their relationship to the shipped game is not yet
  established; it is not a claim that they are unused. The separate model ledger groups source,
  release, LOD and package identities where known.
- A `package-input` row names the release GLB used to build a runtime render package. Its
  `renderPackage` points to the actual payload. Appearance evidence belongs to that payload or
  to an explicit review event on the input itself.
- `events/<package-key>.json` records an actual package inspection, its exact package hash, views,
  changes, performance observations and remaining gaps. `pending` means no current material-pass
  event; `stale` means the package bytes changed since its event. `needs follow-up` records work
  still required. An isolated preview is not ordinary player-route acceptance.

`scripts/fleet/capture-material-pass.mjs` hashes the render payload served to each preview and
records it alongside the frame path. The recorder imports frames when their source hash matches
the current package. Refreshing the file indexes leaves existing review decisions in place.

Refresh both inventories with `node scripts/fleet/refresh-material-inventory.mjs` after asset
changes. The event files are not rewritten by a refresh. Review procedural presentation, lighting,
effects and other visual systems through the existing model/system records as well; this file list
does not claim to discover every procedural visual. Do not delete or change a source merely because
its runtime linkage is unresolved.

[file-events.jsonl](file-events.jsonl) holds earlier reviews, one row per asset path.
Refresh reads this once and gives later individual reviews precedence.

Individual non-package files can be reviewed by adding a JSON event in `file-events/`, named as the SHA-256 of the UTF-8 repository-relative path. Include `path`, `sha256` of the file bytes, `status`, the views inspected, changes, and remaining work. Refresh marks the event stale if the file changes. Package render files inherit their package review unless they have their own file event.

`systems/` records procedural environments that are not render packages, including their source hash, inspected route and unresolved work. A source hash change requires rechecking that system before carrying its review forward.

`systems/neutral-basecolor-screen.json` records a targeted screen of package image names for the known `spaceface_neutral_baseColor` placeholder, with package byte hashes and material roles. It does not detect solid-color images with other names or determine whether a surface needs detail; visual review remains necessary.
