---
name: spaceface-blender-material-truth
description: Diagnose and improve SpaceFace Blender or GLB parts that look plastic, flat or assembled from primitives at gameplay distance.
---

# Fabricated hardware

Consider what the part carries, how it mounts and where a mechanic would reach it.
A winch may need a bearing and a cable path. A nozzle may need a throat deep
enough to read with the lamp off. Let the answer shape the repair.

For a remaster, the existing dimensions, sockets, collision, pivots and forward axis
usually have gameplay meaning. [Forge](../../../tools/blender/forge/FORGE.md) covers
new bodies and shared finishes.

## If the shape feels wrong

A clay view separates shape from shading. If the housing still looks like a box,
try a shoulder, a mounting flange or an opening with a visible inner wall.
[Loft and recess examples](references/loft-recess-method.md) include Blender code.
Quiet plate around a busy service bay helps the detail survive at play size.

## If the surface feels wrong

- Rounded sheet edges can come from smoothing across a fold. Consider
  `shade_smooth_by_angle` under grazing light. The [Ashline builder](../../../tools/blender/build_m4_ashline_v2.py)
  is one example. Parent scale also affects bevel widths.
- Paint and ceramic are dielectric. Exposed metal reflects differently.
  A seam, a tool mark or heat staining should follow the material and its use.
  Generic noise can turn armour into leather at chase distance.
- A custom finish can silently resolve to the default hull material. Check the
  generator's role mapping and linked node inputs. Blender procedural nodes need
  baking or translation to survive glTF.

## Comparing the result

The [chase camera](../../../tools/blender/spaceface_chase_camera.py) uses a 60° tilt,
50° field of view and distances of 144 and 58. A useful comparison is the exported
model at the same angle, light and zoom. At LOD1 the supports and housings still
explain the construction. At LOD2 the silhouette carries it.

[Release notes](../../../assets/ships/AGENTS.md) explain which copy the game loads.
For an authorized component study, [the reference helper](scripts/request_imagegen_reference.mjs)
starts a separate Codex run. [Usage and attribution](../../../docs/visual-assets/AGENT_PROMPTS.md)
cover the source crop and provenance.
