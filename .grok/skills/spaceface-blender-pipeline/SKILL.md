---
name: spaceface-blender-pipeline
description: >
  SpaceFace Blender export/repair pipeline. Use only for explicit Blender/source-asset work.
---

# SpaceFace Blender Pipeline

## Scope

This skill is an authoring workflow, not repository-wide policy. Invoking it does not activate a
historical graphics campaign, reserve files, or stop the agent from completing the required
integration.

The target is professional game art that works in the actual SpaceFace camera and runtime. Quality is
judged from form, role readability, material response, construction logic, motion where appropriate,
coherence with adjacent assets, and current player-route evidence. Named Blender techniques, pass
counts, deficiency counts, triangle counts, and self-scores have no acceptance weight by themselves.

## Canonical craft and acceptance authority

Read `docs/visual-assets/README.md` and
`docs/visual-assets/VISUAL_ASSET_PRODUCTION_STANDARD.md` first for substantive authored-asset work.
The standard contains the state machine, tiers/severity, form/construction/UV/bake/material/LOD/VFX
outcomes, G0-G7 gates, defect-driven technique selection, evidence rules, and agent execution loop.

Use `docs/visual-assets/SPACEFACE_MIGRATION.md` for the repository audit and migration sequence,
`docs/visual-assets/AGENT_PROMPTS.md` for reusable task prompts, and
`docs/visual-assets/TEMPLATES.md` for brief/profile/review/acceptance record shapes.

The current design/program plan owns scope and order. Exact manifests/runtime maps own identity and
reachability. The visual-asset standard owns craft and acceptance semantics.

## Read only what the task needs

1. Root and nearest `AGENTS.md`, including `assets/AGENTS.md` and `assets/ships/AGENTS.md`.
2. Current asset-specific manifest/classification record and any live lock.
3. `tools/blender/spaceface_export.py` and the relevant release/check command.
4. `design/spec3/SPEC3-F9-asset-pipeline.md` for the live asset contract.
5. The task's brief, concept, role, faction, and normal-route references.
6. The constitution, acceptance gates, execution protocol, and only the craft documents relevant to
   the earliest failed gate.
7. `.grok/skills/spaceface-blender-material-truth/SKILL.md` for every Blender/GLB form or
   surfacing authoring task. Every changed camera-visible zone needs a concrete fiction/material
   disposition; Tier A/B work completes the full preflight and component bill, while Tier C/D may
   group a repeated manufactured family but may not inherit a DCC default. Load other focused pass
   skills only when they materially help:
   - `../spaceface-blender-blockout/SKILL.md`  -  form and construction;
   - `../spaceface-blender-hardsurface/SKILL.md`  -  materials and surface response;
   - `../spaceface-blender-surface-pass/SKILL.md`  -  articulation, sockets, and final life.

Do not infer current routing or readiness from old queue prose. Verify the exact asset ID against the
live manifest, runtime map, exporter, candidate hash, and fresh normal-route capture.

## Production state law

Use only these states:

`blockout` -> `design_candidate` -> `production_model` -> `bake_candidate` ->
`surfaced_candidate` -> `integration_candidate` -> `accepted`.

`blocked` and `deprecated` are terminal classifications outside that progression. `done`, `finished`,
`production-ready`, and `shippable` are reserved for `accepted`.

A technical build/export check may prove `technicalContractOk`. It cannot set `accepted`. Tier A/B
assets require independent G7 review against the exact candidate hash.

## Outcome-driven workflow

1. **Inspect current truth.** Record source/release/runtime paths, exact IDs and hashes, collections,
   transforms, topology, UVs, materials/maps, metadata, sockets, LODs, exporter result, active locks,
   representative cost, and current in-game presentation. Preserve matched baseline views.
2. **Create the brief.** State tier, gameplay role, intended silhouette/identity, supported camera and
   projected-size envelope, interaction needs, family language, construction/material story, target
   scene, exclusions, and provisional cost hypothesis.
3. **Find the earliest failed gate.** Repair role/form before surfacing; production geometry before
   final UV/bakes; bake integrity before mesh-aware materials; material before LOD/performance;
   integration before acceptance.
4. **Choose methods deliberately.** Use the defect-driven technique section in
   `docs/visual-assets/VISUAL_ASSET_PRODUCTION_STANDARD.md`. Select only methods that repair an
   observed defect or provide required runtime behavior. Simpler methods
   are correct when they produce the stronger result; advanced methods are correct when their value
   survives export and is visible in context. For a primitive-stack failure, try a stepped
   cross-section loft for the continuous skin and inset/recess construction for meaningful bays
   before adding another layer of attached primitives.
5. **Author, export, compare.** Work in editable Blender source, export through the sanctioned path,
   render matched neutral/lit/adversarial views, run the actual player route, and keep/revise/revert
   based on evidence.
6. **Optimize without lowering the premise.** Prefer shared materials, instancing/batching, sensible
   topology, bakes, reuse, compression, and authored LOD/HLOD. Profile actual draw, memory, upload,
   transparency, scene, and frame impact. A generic triangle or texture ceiling is not measurement.
7. **Validate and integrate.** Prove the exact reviewed release hash is reachable with no fallback in
   required browser/Electron paths. Complete the required wiring.
8. **Request independent review.** Assemble the G7 packet after G0-G6 pass. Continue on rejection at
   the earliest implicated gate.

The loop has no arbitrary technique, pass, or iteration count. Continue while an applicable gate
fails or a P0/P1 defect remains. When work cannot proceed, record `blocked` with the exact dependency
and smallest action needed.

## Technique safeguards

Depending on the asset, useful methods can include modifier/boolean workflows, sculpted or modeled
high-poly sources, weighted normals, controlled bevels, direct game modeling, retopology,
UV/trim/decal workflows, baked normal/AO/curvature/ID/ORM, layered materials, Geometry Nodes for
genuine repeatable structure, texture painting, rigging, animation, sockets, shape keys, or
image-assisted masks. None is mandatory merely to demonstrate tool use.

For hard-surface spacecraft and places:

- build large continuous shells from a few authored manufacturing sections when that solves the
  observed tube/box read;
- cut real bays, trenches, apertures, and channels into the skin where depth has structural meaning;
- zone fine detail against clean primary plate instead of filling every face;
- inspect transforms before beveling and apply mesh scale only when pivots, parents, sockets,
  collision, dimensions, and shared datablocks remain correct;
- derive proof cameras from evaluated visible bounds and inspect unexpected render slowness for an
  inside-geometry camera before lowering quality;
- use a hard key, weak complementary fill, and restrained rim for material diagnostics, while keeping
  beauty-lighting choices separate from evidence;
- inspect the connected Blender version/RNA for compositor, animation, socket, and operator APIs
  instead of copying version-specific snippets blindly.

Do not assume procedural Blender nodes survive glTF. Bake or translate their approved, mesh-aware
result into SpaceFace's portable PBR and KTX2 path. Do not copy unit scale, output folders, runtime
loader claims, draw-merge recipes, or renderer settings from another game without verifying the live
SpaceFace exporter, manifest, runtime loader, and performance evidence.

Do not present these as final work:

- primitive stacking with one uniform bevel language;
- floating bars as a universal panel-cut substitute;
- automatic UVs without stretch/density/padding review;
- flat normal maps or generic tile noise as object-specific surfacing;
- fixed-ratio decimation without authored transition review;
- extra subdivision/triangles that do not improve silhouette, shading, deformation, or close form;
- Blender-only beauty renders without exact runtime proof.

## Non-negotiable safeguards

- `assets/ships/release.__lock/` is the release asset build's own mutex: a second build refuses to
  start while the pid in its `owner.json` runs, and the build stages into `release.__building/`. The
  Helios hub Blender builders hold a per-folder `authoring.__lock` for the length of a run. What each
  release folder means and how to clear a stale one is in `docs/COMMON_BUGS.md`, "Release build
  folders"; `tools/AGENTS.md` covers a stale `authoring.__lock`. Never remove a lock while its
  build process is running, and never write a lock in another process's name.
- Preserve provenance and licenses for external/generated inputs.
- When a selected component-reference repair needs image generation but the assigned worker lacks
  it, use the Codex terminal handoff in `docs/visual-assets/AGENT_PROMPTS.md` § E. Never silently
  skip the step, substitute text-only ideation, or broaden it into whole-asset concept drift.
- Do not hand-edit generated release assets or weaken exporter/check assertions to ship a candidate.
- Never use destructive Git commands against the shared working tree.
- Do not replace detailed authored visuals with primitives or lower runtime quality to hide a
  performance problem.
- Image generation may support concepts, trim sheets, decals, or masks; it does not prove a valid 3D
  asset or replace asset-specific bakes and runtime validation.

## Acceptance evidence

Use the tier-appropriate G0-G7 packet in
`docs/visual-assets/VISUAL_ASSET_PRODUCTION_STANDARD.md`, including:

- exact source/export/release identity and exporter/validator result;
- representative fully framed form, bake, material, and useful detail views;
- a current normal-route in-game view at the real gameplay camera;
- relevant asset/reachability/visual-stability checks;
- LOD transition evidence;
- measured representative-scene performance when cost changed;
- an independent review for consequential player-facing assets.

A checklist or transcript cannot override a visibly weak, unreachable, invalid, unreviewed, or
needlessly costly result.
