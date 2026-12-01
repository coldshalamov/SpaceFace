# CX-074: The High preset earns its name on a discrete GPU: the same game, richer, never different

Chunk: H/A · Wave 5 · Owners: `src/render/adaptiveQuality.js` (the presets), the renderer, and CX-001's measurements

## Why
The owner's laptop runs Low. Web players with discrete GPUs get Medium or High (chosen once at boot). High must be
visibly richer while keeping every gameplay read identical, and it must hold 60 fps (or the display rate) on a mid
discrete GPU.

## The lead's call: what High adds
- shadows from every key light, with a second cascade;
- volumetric shafts (CX-050) at full resolution;
- higher particle density for debris only;
- screen-space reflections on wet decks (the braziers frame);
- an MSAA or TAA choice.

**High never changes gameplay information:** no extra telegraphs, no different colours, no different camera.

## Build
1. Define High as a delta from Medium in one preset table. Each feature is individually measured for cost.
2. **A test rig:** if no discrete GPU is available, measure on the laptop at a low resolution as a proxy, and document
   the expected cost. The lead verifies on real hardware later.
3. **A side-by-side filmstrip,** Low vs High: the lead must see "richer", never "different information".

## Targets
| Target | Measure |
|---|---|
| Swarm round 20 on High holds p95 ≤ 16.7 ms on a mid discrete GPU (documented device) or the proxy | the probe |
| Telegraphs, HUD and colours are identical between presets (a pixel-diff of the UI layer is 0) | a frame diff |

## Don'ts
- Never switch presets during play (owner rule).
