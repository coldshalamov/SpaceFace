# SpaceFace runtime-engine comparison capture interface

This is the bounded interface the lead-owned production wiring must satisfy when a real
renderer capture replaces the headless diagnostic camera. It is comparison-only; nothing in
production imports it.

## Tape root

Schema: `spaceface.engineComparison.v1` (`tape-schema.mjs` is the owning validator).

- `metadata`: seed, arena, startWave, quality, width, height, actor/contact/shot census,
  content id, input tape hash.
- `inputTape`: ordered production input commands with the authority tick at which each was
  submitted. The headless fixture uses the same DOM-command shapes as `bench-sim-fight.mjs`;
  that is a deterministic harness input tape, not a newly discovered universal replay format.
- `assets`: keyed by `visualKey`. GLB entries carry source and release paths/hashes, bounds,
  fit rule, palette and transform notes. Procedural entries carry their production recipe or
  captured triangle data. Missing/unsupported rows must stay absent and be reported; no
  placeholder substitution is allowed.
- `scene`: exact Foundry procedural box rows, authored prop placements, practical lights, and
  lighting/environment notes.
- `frames`: ordered authority frames. Every frame has epoch, commit, tick, simTime, camera,
  draw rows, attachment endpoint rows, and ordered cues.
- draw-row life identity is `(entityId, birthGeneration, birthTick)`. `birthGeneration` is the
  production `occupantGeneration`; `birthTick` is first authority tick observed by this capture
  because entities do not carry a durable birth tick. That provenance is explicit in the capture
  metadata/report.
- positions are canonical sim/world coordinates, not renderer floating-origin frame-local
  coordinates. The camera is therefore also canonical world coordinates.

## Camera seam the lead must wire for a visual capture

The Node harness has no renderer camera. Its fixture camera is the documented analytic default
(`zoom=144`, `tilt=60`, `fov=50`, target=player) and the tape says so in `capture.cameraSource`.
That is enough for harness validation but it is not final image-parity evidence.

For a lead visual capture, capture at the production presented-frame seam, after camera update
and before draw submission:

```js
sink.captureFrame({
  commit: state.tick,
  simTime: state.simTime,
  camera: {
    x, y, z,                 // canonical world camera position
    qx, qy, qz, qw,          // preferred; or targetX/targetY/targetZ
    fov,                     // actual perspective fov after settings/director changes
  },
  // Entity rows must use the same presented pose values the renderer publishes:
  // canonical position plus rot plus final cosmetic bank/pitch. Do not substitute raw
  // entity.rot when the presentation snapshot carries interpolation/bank/pitch.
});
```

If the presented pose is expressed frame-locally by the renderer, the sink must convert it back
to canonical world coordinates using the frame origin or write both the frame-local pose and the
exact frame origin into a contract extension. Do not silently mix the two.

## Receipt expectations

The Godot presenter writes `spaceface.engineComparison.report.v1` with asset errors, unsupported
passes, input events, frame timing, retained life count, and last-frame actor/shot census. A
census mismatch or missing GLB is a failure of the comparison run, not something to hide.

## Live loopback

`live-bridge.mjs` exposes `ws://127.0.0.1:8791/ws`. Godot sends `hello`, then `input` rows. The
bridge injects those inputs into the production `createSimHost` step and returns authoritative
frame packets. It does not integrate combat itself. `--driver=tape` replays the tape input
through live authority; `--driver=live` uses the Godot input round trip. Old-save mode accepts a
clean player-store directory containing `sf.save.<slot>.json` files and forwards it through the
ordinary lane-mediated `game:load` route with `__laneStorage`.
