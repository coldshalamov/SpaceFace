# src/render/vfx/

Cue recipes beside `src/render/vfx.js`, the particle pool. This folder is the named picture and the
world-cue admit. System page: `docs/systems/rendering.md`.

- No `entity.data` writes. `snapshotEntity` hashes that object, so a glint or rupture latch there
  changes the replay and the wreck save. Use `state.presentation` or `state.render`.
- `effectsCause` and `worldCueRecipes` do not apply impulses.
- `Math.random` is allowed in cosmetic spawns inside `src/render/vfx.js`, not in these pure recipes.
- A recipe that needs a latch across save emits a bus fact the sim already owns.
- There is one particle pool (`src/render/vfx.js`); `src/render/forceLanguage/` shares its slots.
- `src/render/vfx/runtime/` owns the shared closed-volume event carrier and its branch-light shader
  (`src/render/vfx/runtime/eventGeometry.js`, `src/render/vfx/runtime/eventMaterial.glsl.js`) plus
  the pure deployed-field picture compiler (`src/render/vfx/runtime/forceRecipe.js`).
  `ExplosionRupture`, the transient sprite buckets and `SweptSurfaceBatch` consume these; keep the
  geometry closed and substantial, the contours designed (no hash-noise final art), and the per-event
  triangle/parcel budget bounded. Focused test: `test/vfx-modern-runtime.test.mjs`.
