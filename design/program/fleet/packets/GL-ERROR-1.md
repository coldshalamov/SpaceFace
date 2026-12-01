# GL-ERROR-1 — a draw call the GPU refuses: "Two textures of different types use the same sampler location"

Seat: DeepSeek (OpenCode Go, max reasoning). Ledger 26 row 38 family (things not drawn right).

## Why
The playable check on 74e9c4b828 (the pushed master, 2026-11-30 21:38) logged:
`GL_INVALID_OPERATION: glDrawArrays: Two textures of different types use the same sampler location.`

When WebGL raises this, it DROPS that draw call. Something is not drawn, or is drawn wrong, on that frame. Typically a
`sampler2D` and a `samplerCube`/`sampler2DArray`/`sampler3D` in one program end up bound to the same texture unit,
because a uniform was never assigned its own unit. A custom shader or `onBeforeCompile` patch that declares a sampler
but never sets it leaves it on unit 0. ZCode's frame review (`.devshots/director/marathon/FRAME-QA-1.REPORT.md`) found
objects that look untextured or vanish; this may be one cause.

## Do
1. **Reproduce and catch the program.** Run `node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs`
   and/or a Swarm capture. Wrap `gl.drawArrays`/`drawElements` in a page hook (`--page-hook` on
   `scripts/probe-owner-baseline.mjs`) that calls `gl.getError()` after draws while a flag is on. On
   `INVALID_OPERATION`, record the current program's shader names/defines (three.js `renderer.info.programs`, or the
   bound program's `name`) and which samplers it declares.
2. **Find and fix the cause.** Find the material/shader that declares the colliding samplers (search custom
   `ShaderMaterial`s, `onBeforeCompile` patches, post-processing passes and the deep-sky/backdrop passes). Give every
   sampler its own unit, or remove the unused declaration.
3. **Add a guard** (dev builds only, measurement): count GL errors per frame and report them in the probe, so this
   class of error cannot hide again.

## Files
- the owning shader/material;
- the probe (report-only);
- tests where a rule can be pinned.

In `src/render/renderer.js`, small Edit-tool hunks only; commit promptly. Keep out of the hazard, physics/Foundry,
LOAD-2, TEXTURE-LATE-1 and VISUAL-DEFECTS-1 work: read their commits and build on them.

## Check (all required)
- **The error is gone**, with before/after logs from the same capture.
- **Sim and playable.** `npm run check:sim` unchanged. Playable 18/18 (through the lock; WAIT when queued).
- **Commits** by exact paths; receipt with the cause.
