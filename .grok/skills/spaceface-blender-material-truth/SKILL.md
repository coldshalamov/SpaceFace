---
name: spaceface-blender-material-truth
description: >
  SpaceFace Blender/GLB technique for making a part read as fabricated hardware instead of plastic or stacked primitives.
---

# SpaceFace Blender material truth

Techniques that have fixed the toy/plastic look here. Use the ones that repair a defect you can see. New ships and places are built with the
Forge kit (`tools/blender/forge/FORGE.md`); this page helps with form and surface on any body, especially older non-Forge assets.

## Before you start

Consider jotting down, per visible part: what it is in the fiction, how it was made, its coating, how it is joined and serviced, and what it must
not look like. Geometry, material and wear then follow from that. Canon is in `docs/worldbuilding/README.md`.

For a remaster, keep the silhouette, dimensions, sockets, collision, pivots and forward axis unless the job changes them, and keep the parts that
already work. Judge at the live chase camera: 60° tilt, FOV 50°, D=144 and D=58 (`tools/blender/spaceface_chase_camera.py`). Seats and cabin
detail that don't read at D=58 aren't worth modelling.

## Form

- **Start from a manufactured section, not a primitive:** rolled case, hollow bell, folded hat section, plate shell, gusset, saddle, clevis,
  flange. A cylinder with rings and boxes attached still reads as a cylinder with rings and boxes attached.
- **Loft when a hull reads as one tube or box.** A few stepped sections give taper, shoulder, waist, wall thickness and mounting transitions. See
  `references/loft-recess-method.md`. Reject twists, pinching and shading waves.
- **Cut bays, trenches and apertures into the shell** with rims, wall thickness and interiors, rather than gluing boxes on.
- **Use a size hierarchy.** Large shapes carry identity, middle ones explain construction, small ones explain service. Leave clean plate between
  busy zones.
- **Look at the visible cross-section, not the object count or name.** A "recoil beam" that shows as a blank bar is a blank bar.
- **Throats, vents, bays and reflectors need depth:** cavity, inner wall, rim, mount. A bright disk on a surface isn't a thruster.
- If the clay view still reads as stacked primitives, fix form before surface.

## Shading and scale

- Don't `shade_smooth()` folded sheet, facets or plate edges; it turns them to soap. `shade_smooth_by_angle` works (28° on the Ashline pilot).
  Check under a hard grazing light.
- Inspect object and parent scale before tuning bevels. Apply non-uniform scale only if pivots, sockets, collision and shared data survive.

## Materials

- Paint is dielectric. Bare steel and nickel alloy are metallic. Refractory ceramic is dry and non-metallic. Glass isn't dark polished metal.
  Vary roughness from manufacture and wear, not generic noise.
- Match the surface pattern to the part. Plate seams belong on plate; machined steel wants directional marks; hot alloy wants heat flow. One recipe
  recoloured for every role is still one fake substance.
- Check that each material name resolves to its intended generator role. A named primer silently falling through to the generic hull profile has
  happened.
- Put wear where handling, heat, flow or repair explains it.
- Keep glows inside a fixture. The part should still explain itself with emission off.
- Procedural Blender nodes don't survive glTF; bake or translate the approved result.

## LODs

LOD0 keeps clamps, seams, lines and cavities. LOD1 keeps load paths, housings and material boundaries. LOD2 keeps the overall identity. Dropping all
construction at LOD1 brings the toy look back in normal play.

## Working in Blender

- Work in Material Preview or Rendered with the whole surfaced model visible. Clay, wireframe and channel views are for quick diagnosis.
- Keep source editable and repeatable. If the same defect survives a method, change the method.
- Frame diagnostic cameras from evaluated bounds. A sudden slow render often means the camera is inside geometry; a fast transparent-black one is a
  failed render.
- Check the connected version's API before using version-specific calls. Don't reset factory preferences: it disables the MCP add-on.
- An input's default value isn't what renders when a node is linked to it. Exporters can unhide collision helpers; hide them again before saving.

## Reference images

If a part is stuck, a generated study of that one component can help with construction. `scripts/request_imagegen_reference.mjs` runs one through
Codex for agents without image generation (usage: `docs/visual-assets/AGENT_PROMPTS.md` § E). Translate its logic into geometry; don't project its
pixels onto the asset or let it redesign the whole ship. Record the prompt and licence.

## Export

Use `tools/blender/spaceface_export.py` and the release path in `assets/ships/AGENTS.md`; the game loads the release copy, not the source. Check
sockets, collision, LODs and scale, then look at the exported GLB (not only the Blender scene) at chase distance. A `release.__lock` means a build is
running; `docs/COMMON_BUGS.md` "Release build folders" says how to clear a stale one.

Worked examples: `assets/ships/kestrel_borrowed_time_v4/MATERIAL_AND_SHAPE_AUDIT.md`, `tools/blender/build_m4_ashline_v2.py`.
