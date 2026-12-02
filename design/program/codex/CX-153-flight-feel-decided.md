# CX-153: Flight feel, decided. Time to speed, turn, stop and boost per hull class, and what the assist does (guards CX-005/047)

Chunk: B · Wave 3 · Owners: the flight model (`src/systems/flightV3.js`), the control schemes (`helm-assist` is today's
default, per the 2026-12-01 capture config), and memory `velocity-vectoring-assist-2026-09-16` (read it: the assist
exists). The feel contract: memory `feel-contract-clamp-stack`.

**Measure each value headlessly** (a flight test rig with scripted inputs) on the Kestrel, then scale by the hull
handling (CX-117). The values are sim seconds at 60 Hz.

| Feel | Light (Kestrel 1.0) | Medium | Heavy | Why |
|---|---:|---:|---:|---|
| 0 → 90% of top speed | 0.9 s | 1.3 s | 2.0 s | light snaps; heavy rolls |
| Turn 180° (nose) | 0.45 s | 0.65 s | 1.0 s | aim is always faster than travel |
| Stop from top speed (brake, assist on) | 0.8 s | 1.2 s | 1.9 s | heavy carries momentum, the wrecking ball |
| Drift: velocity aligns to the nose after a hard turn (assist on) | 0.35 s | 0.5 s | 0.8 s | the assist helps, never removes momentum |
| Boost top speed | ×1.6 | ×1.5 | ×1.4 | — |
| Boost ramp | 0.25 s | 0.3 s | 0.4 s | — |

## Assist rules (the existing helm-assist; don't invent another scheme)
- The assist aligns velocity toward the nose and damps sideslip. It **never clamps given momentum** (the craft floors):
  a throw, a cannon kick or a tow imparts its full impulse, and the assist only steers the player's own thrust.
- While latched on the Line, the assist is off for the orbital axis, so the swing is pure physics (CX-010).
- Assist off (a Settings option, under Controls): pure Newtonian with the same thrust numbers.

## Targets
A flight rig test per row (±10% per class). The ten-second test (CX-007) does not drop. Input-to-visible response
within 1 frame (CX-005).
