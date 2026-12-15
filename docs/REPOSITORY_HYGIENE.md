# Repository Hygiene Register

A list of cleanup candidates with the facts that keep each one in the tree. Nothing here parks,
holds or queues work: when a row's reason no longer holds, anyone may resolve it in the same job.
Remove rows when resolved; completed cleanup belongs in Git history rather than an accumulating
ledger.

## When a cleanup is safe

A cleanup is safe only when it has no current diff, maintained consumer, runtime or authoring role,
accepted-evidence role, or unresolved provenance. Absence from the default runtime or
`npm run check` is not enough by itself.

## Deferred decisions

| Candidate | Why it is not an automatic deletion | Safe next decision |
|---|---|---|
| `mcps/` | Tool-schema output is currently modified and gaining untracked connector data in the shared tree. | Identify the generating tool and decide whether this is source, cache, or externalized state after activity stops. |
| `skills/` | Vendored generic skills have license/provenance records and may still serve an external harness. | Confirm whether any maintained workflow consumes them; then keep the complete vendor package or remove it as one unit. |
| `.campaign/` and copied workspaces | Ignored controller state may contain an active campaign as well as stale snapshot instructions. | Let the active controller owner expire/archive campaigns; never promote copied `AGENTS.md` files to authority. |
| `.devshots/` captures and runnable copies | These are the largest local storage consumer. Named route baselines, the director's audit desk (`.devshots/director/fable/`), and graphics review receipts still have owners. | Keep the compact verdict and required capture. Reuse [saved comparisons](./VALIDATION_WORKFLOW.md#player-truth-route-check). Recover unique local work before retiring any copied tree. |
| `.dev/pr-expansion/work/` | The 2026-11-14 PR intake work relied on original numbered staging directories; unique local work may still sit there. | Recover unique local work before pruning staging payloads. |
| `.git/objects/` | Pack files include current history and locally retained objects. A fetch can have in-progress packs. | Keep the shared object store while work is active. Treat any eventual history rewrite as a separate coordinated migration. |
| `src/ui/station/` helpers and station panels | The monolithic `src/ui/screens/stationHub.js` is gone; the station shell owns the body and helpers live under `src/ui/station/`. | Retire any remaining checks or references that still name the removed module. |
| Source-only feature candidates (handling/mass/module panels, Ship's Ledger UI) | Some are retained or admitted product outcomes with focused checks; Ship's Ledger (`src/systems/shipLedger.js`) exists but player reachability was never proven. | Decide integrate-versus-retire per outcome against `build_map.md`; remove source, checks, and plan claim together if retired. |
| `src/core/flightDynamics.js` | Older authored flight-profile and bank-pose helpers still imported by `src/systems/aiPorts.js` and some systems/tests; the live flight owner is `src/systems/flightV3.js` with `src/core/flight/`, so editing this file does not change the live player flight step. Retention is a support-policy decision. | Migrate the remaining callers to `src/core/flight/`, or keep and test it as a support helper. |
| Root `.blend` sources and clay renders | The apparent root/asset-tree `.blend` pairs have different hashes; unreferenced media may still carry unique provenance. | Review with the asset owner and manifests before moving to source/evidence storage or deleting. |
| Check namespace/topology | Hundreds of focused commands are not reached by the default aggregate, but many are legitimate narrow contracts. | Catalog checks as release gate, focused contract, manual probe, or historical; deduplicate aggregates without deleting behavior by name alone. |
| `check-sector-palettes.mjs` | Schema validation is functional, while exact class matching and core-relative luminance may constrain intentional sector mood. | Keep schema/type checks; have render/design owners decide whether class/luminance rules become diagnostics or player-facing evidence. |
| `design/program/vm-drop/` | The remote-VM delivery inbox: imported and unimported perf jobs are mixed with no per-folder imported flag. | One verification pass (recipe per folder: `git am --ignore-space-change <folder>/patches/*.patch` against master), then archive the imported folders; see `build_map.md` chunk M. |
| Root handoff/history docs | `MASSLINE_PHYSICS_HANDOFF.md` is a self-bannered historical note still read by one script; `needed-assets.md` self-describes as the active coverage inventory header. | Reclassify or move only when every maintained link and useful intent has a stronger canonical owner. |
