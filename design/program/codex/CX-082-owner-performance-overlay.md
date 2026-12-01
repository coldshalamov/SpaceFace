# CX-082: An owner performance overlay. One key shows what the frame is spending, in plain words

Chunk: M/A · Wave 2 · Owners: the existing perf instrumentation (memory `perf-instrumentation-tier1`), the renderer
counters, and the F2 list ("an owner performance overlay")

## Why
The owner judges smoothness by playing. When something stutters, he needs to see why in one glance, without devtools.

## Build
1. **`Ctrl+Shift+P`** toggles a small overlay in a corner (the HUD finish, CX-055). It shows:
   - fps and the 1% low;
   - frame time split: sim, render, GPU (when the timer query exists);
   - draws and programs;
   - entities and bodies;
   - textures late (CX-004) and presented-hidden episodes;
   - memory (JS heap, GPU estimate);
   - a 120-frame frame-time sparkline.
2. **Plain words:** a one-line diagnosis when a hitch happens (> 50 ms), taken from the largest component, e.g.
   `Hitch 84 ms: shader compile (Plow rim)` or `Hitch 61 ms: GC`.
3. **Zero cost when off.** When on, ≤ 0.2 ms per frame.
4. **Off by default** and absent in the show snapshot unless the owner enables it.

## Targets
| Target | Measure |
|---|---|
| The overlay costs ≤ 0.2 ms per frame on, and 0 off (no listeners or work) | the probe |
| Hitch diagnoses name the right cause in 5 scripted hitch types (compile, GC, texture upload, layout, sim spike) | tests |

## Don'ts
- No developer jargon in the diagnosis line beyond the cause's plain name.
