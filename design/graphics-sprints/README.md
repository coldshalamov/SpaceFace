<!-- LIFETIME: STABLE -->
<!-- Front door for this folder. Craft and acceptance belong to docs/visual-assets/. -->
# Graphics Program — Start Here

> **Manual sprint kit — explicit activation required.** The files in this folder coordinate named
> concurrent graphics threads only when a user/lead launches them. They are not automatic authority
> for ordinary asset, renderer, UI, or integration work. Thread boundaries prevent simultaneous
> writers; they do not prohibit a coherent task from crossing seams after ownership is coordinated.

This folder coordinates the player-facing visual overhaul. It is not a taste bible and it does not
authorize quality cuts, arbitrary asset budgets, or process metrics as substitutes for judgment.

## Authority and routing

1. Root `AGENTS.md` owns repository safety, live-system routing, performance policy, and ownership.
2. [`docs/visual-assets/`](../../docs/visual-assets/README.md), specifically
   `docs/visual-assets/VISUAL_ASSET_PRODUCTION_STANDARD.md`, owns **craft and acceptance** for
   player-facing graphics routing and authored 3D assets (states, G0–G7 gates, evidence shapes). A
   valid GLB is not accepted art. Substantive Tier A/B Blender form or surfacing also requires
   [`.grok/skills/spaceface-blender-material-truth/SKILL.md`](../../.grok/skills/spaceface-blender-material-truth/SKILL.md)
   and its material-truth preflight before modeling, not only after a plastic/clay/primitive defect
   is reported.
3. History and reference only; the plan is plans/first-hour/README.md. `build_map.md` and the old program queue do not dispatch work.
4. [`design/revamp/BP-08_VISUAL_ASSET_SPEC.md`](../revamp/BP-08_VISUAL_ASSET_SPEC.md) supplies missing
   asset inventory and faction/role silhouette intent.

The canonical G0–G7 craft and acceptance contract lives at
[`docs/visual-assets/`](../../docs/visual-assets/README.md)
(`VISUAL_ASSET_PRODUCTION_STANDARD.md`). Install source was PR #89
(`agent/visual-asset-production-standard` @ `09258529`).

Whole-program progress and remaining work live only in [`plans/first-hour/`](../../plans/first-hour/README.md). Do not infer current completion
from dated counts in this folder; verify the current manifest, runtime maps, checks, and player-route
captures.

The sprint kit this folder was built around — the orchestration example, the thread briefs A–C and E,
the quality ritual, the iteration protocol, the production ledger, the handoff template, the
integration gate and the goal prompts — is no longer in the tree; the pages are in git history.

## Quality doctrine

- Judge the actual game camera first: silhouette, scale, materials, lighting, motion, context, and identity.
- Preserve authoring/export/runtime contracts, provenance, appropriate LOD/HLOD, batching, instancing, and
  reachability checks.
- Use references and techniques as a vocabulary, not a universal recipe. Choose the methods that serve the
  asset's role and avoid samey procedural sci-fi surfaces.
- A useful loop is inspect → render → critique → make the largest justified improvement → render again.
  Repeat until the visible result and technical evidence are convincing. No fixed count grants
  acceptance or permits stopping with visible blockers.
- Performance work removes invisible work and improves algorithms. It must not lower visible quality,
  disable authored assets, or impose fixed triangle/texture ceilings. Measured exceptions and asset-specific
  constraints belong in the live manifest/export contract with rationale.
- Acceptance requires the relevant automated checks plus current player-route screenshots (wide/context and
  useful close/detail views) reviewed by an agent or person who did not merely author the change.

## Working documents

| Document | Role |
|---|---|
| [`docs/visual-assets/`](../../docs/visual-assets/README.md) | **Canonical** craft states, G0–G7 gates, acceptance (not this folder) |
| `LONG_TERM_GRAPHICS_OVERHAUL.md` | Durable architecture and evidence reference; its old build order and acceptance language is non-authoritative |
| `MODERN_PARITY_LOOP.md`, `MODERN_PARITY_REFERENCES.json`, `REFERENCE_VALIDITY.json` | Measurement harness and its references, not a new authority |
| `TOP50_WONDER_BUILD_PLAN.md` | Historical ranking and slice-exit research; no dispatch authority |
| `VISUAL_ASSET_CATALOG.md`, `VISUAL_ASSET_CATALOG.json` | Read-only 2026-08 census and production routing, with the hull-triage appendix; not program state or visual acceptance |
| `HULL_TRIAGE_2026-08-24.md` | Dated hull triage record (PQ-136.03) |
| `CAMERA_VISIBLE_BUBBLE.md` | The R1 visible gameplay bubble and its framing scale |
| `RESEARCH_work_signatures.md` | Craft findings on ambient NPC ships that read as doing a job |
| `THREAD_D_PRESENTATION_CODE.md` | The one lane brief still here (VFX, feel, maps); a manual sprint lane, active only while explicitly activated |
