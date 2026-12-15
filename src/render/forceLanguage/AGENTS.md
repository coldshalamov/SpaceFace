# Force-language VFX: animation contract

Lifecycle standard: `docs/visual-assets/VFX_LIFECYCLE_STANDARD.md`. Rendering overview:
`docs/systems/rendering.md`.

An existing powered tool visibly animates with **zero affected bodies**. `engaged` is contact, not
power. Every recipe has ignition/build, sustained shape/transport motion, and a distinct release; a
screenshot or a changing uniform does not show that.

Simulation state is read-only; reused producer values are snapshotted into retained slots. The true
footprint stays separate from the growing body; force boundaries remove immediately on release.
Respect pause, accessibility, floating origins, stable id reuse, and bounded residue admission. No
private animation loop; the point-light budget is fixed.

Checks: `npm run check:vfx-force-language`, `check:vfx-sleep`, `check:vfx-techniques`, and
`npm run capture:vfx-force-language -- --video` (Python Playwright + Chromium; ffmpeg for video).
