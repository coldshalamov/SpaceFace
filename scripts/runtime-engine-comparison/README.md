# Runtime engine comparison slice (Godot 4.6 Compatibility)

Comparison-only tooling for the bounded Foundry round-six slice in
`design/overhaul/10_ENGINE.md`. Nothing here is imported by production. The candidate consumes
the production Rapier authority as tape frames or as live loopback frames; it does not port or
reimplement combat physics.

## Files

- `tape-schema.mjs` — root tape schema `spaceface.engineComparison.v1` and validator.
- `visual-recipes.mjs` — production-selector-backed visual manifest resolver.
- `procedural-geometry.mjs` — exact deterministic triangle capture for the production
  displaced asteroid/optic-cell bodies used in this round.
- `capture-tape.mjs` — headless production-authority capture harness.
- `stage-project.mjs` — stages the Godot project plus only tape-referenced source GLBs under
  `.devshots/runtime-engine-comparison/project`.
- `validate-tape.mjs` — validates tape schema and source asset hashes.
- `check-project.mjs` — non-Godot structural checks for the staged project.
- `serve.mjs` — static Web server for isolated or non-isolated export testing.
- `websocket-server.mjs` / `live-bridge.mjs` — bounded live authority loopback.
- `godot/` — Godot 4.6 Compatibility project template, Web export preset, and GDScript tape/live
  presenter.
- `CAPTURE_INTERFACE.md` — the exact lead capture seam and camera/frame provenance contract.

## Commands

Run from the repository root.

Visual captures retain up to 1,200 frames and allow up to 1,200 warmup steps.
Input-only captures can record up to 7,200 steps. The replay command accepts reference input files up to 4 MiB.

```bat
node scripts/runtime-engine-comparison/capture-tape.mjs ^
  --steps=600 --warm=120 ^
  --out=.devshots/runtime-engine-comparison/foundry-round6-seed73311.tape.json

node scripts/runtime-engine-comparison/validate-tape.mjs ^
  .devshots/runtime-engine-comparison/foundry-round6-seed73311.tape.json

node scripts/runtime-engine-comparison/stage-project.mjs ^
  --tape=.devshots/runtime-engine-comparison/foundry-round6-seed73311.tape.json

node scripts/runtime-engine-comparison/check-project.mjs ^
  .devshots/runtime-engine-comparison/project
```

After the lead provisions a real Godot 4.6.3 binary and export templates (the `godot.exe` on
PATH is broken), export the single-threaded Web Compatibility build:

```bat
cd .devshots/runtime-engine-comparison/project
<godot-4.6.3> --headless --path . --export-release Web web/index.html
```

Native replay:

```bat
<godot-4.6.3> --path .devshots/runtime-engine-comparison/project --resolution 1920x1080
```

Web serving, both ordinary host modes:

```bat
node scripts/runtime-engine-comparison/serve.mjs --mode=isolated --port=8790
node scripts/runtime-engine-comparison/serve.mjs --mode=non-isolated --port=8792
```

Live loopback replay of the tape input through production authority:

```bat
node scripts/runtime-engine-comparison/live-bridge.mjs --driver=tape --port=8791 --max-seconds=30
<godot-4.6.3> --path .devshots/runtime-engine-comparison/project -- --mode=live --live-url=ws://127.0.0.1:8791/ws
```

Live player-input round trip initialized from an old-save player-store directory:

```bat
node scripts/runtime-engine-comparison/live-bridge.mjs --driver=live ^
  --save-store-dir=<clean-player-store> --save-slot=quick --port=8791
```

The store directory must contain files such as `sf.save.quick.json` whose file contents are the
exact localStorage envelope strings. Several probe artifacts use that layout; do not use a live
shared store directly.

## Known first-slice limits

- The Node harness cannot see the production renderer camera. Its tape camera is an analytic
  default chase camera and is labeled as such. `CAPTURE_INTERFACE.md` defines the exact camera
  seam the lead must wire for final visual parity capture.
- Compatibility cannot reproduce the Three.js custom geology/weapon/IBL/selective-bloom shader
  stack. The first slice carries exact geometry, authored GLBs, palette colors, positions,
  endpoints and ordered cues, and records those shader passes as mismatches.
- The small story debris prop `mascot N.44` is the first unsupported visible asset and is
  omitted rather than replaced by placeholder art. Any additional unsupported row is counted in
  `tape.validation.omissions`.
- Source GLBs are staged, not meshopt/KTX2 release GLBs. Hashes for both are in the manifest;
  using source art is a porting-cost/parity note until the lead proves the Godot importer against
  the exact release artifacts.
