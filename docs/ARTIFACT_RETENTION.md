# Repository Artifact Retention

This file separates durable product knowledge from generated evidence and local process debris.
It prevents agents from treating every text file as design authority or deleting evidence merely
because it is large or machine-generated.

## Retention classes

| Path | Class | Keep in Git? | Use for decisions? | Rule |
|---|---|---:|---:|---|
| `src/`, `styles/`, `electron/`, `scripts/`, `tools/`, `test/` | implementation | yes | yes | Product and verification source. |
| `design/program/` | INFERENCE board + program banks | yes | yes, within each bank | Status lives on [`design/overhaul/12_PIPELINE.md`](../design/overhaul/12_PIPELINE.md); this folder holds the chore boards and the open program banks (see its `README.md`). |
| `design/**` active suites | specification | yes | yes, within scope | Resolve ownership through [`design/AGENTS.md`](../design/AGENTS.md) and `docs/POLICY_MANIFEST.md`. |
| `docs/EVENT_ROUTING.md`, `docs/SYSTEM_REGISTRY.md` | generated navigation | yes | yes, after regeneration | Rebuild with `npm run build:indexes`; do not hand-maintain counts. |
| `docs/worldbuilding/sheets/` | discovery index | yes | no, by itself | Locate prose and runtime records; prose owns voice, runtime code owns implementation truth. |
| `assets/**/evidence/`, `.devshots/` | acceptance evidence | selective | yes, when hash-bound/current | Preserve accepted evidence; `.devshots/` is local by default and should be promoted deliberately. |
| `.campaign/` | active controller state | no by default | yes, for the active campaign | Local/ignored. |
| `terminals/`, `agent-tools/` | local transcripts | no | no | Ignored. Preserve a durable conclusion in a maintained document; use Git history for old tracked snapshots. |
| `advisor-artifacts/`, `scratch/`, `.tmp/` | local diagnostics | no | no | Ignored. Promote only a named, reproducible result required by an acceptance record. |
| root `/.tmp*`, `/.grok-scratch/`, build outputs | local scratch | no | no | Disposable and ignored. Never cite as durable proof. |
| `skills/` | vendored generic guidance | yes while intentionally vendored | no | Not SpaceFace policy; root and nested `AGENTS.md` files win. |
| git history | archived plans, packets, handoffs, reviews | n/a | no, unless revived explicitly | The tree keeps no archive folders; retrieve a retired document by commit. |

## Promotion rule

Generated output becomes durable when a maintained document or acceptance record names it,
records why it matters, and provides enough provenance to reproduce or validate it.
Report the exact route, source identity, result, and the smallest retained capture or trace.

Use the shared checkout for game work. A test that needs historical source should read the exact Git
revision or use an existing source overlay. When temporary staging is required, reuse the harness's
owned stage, keep its lifetime tied to the run, and remove its rebuildable working files after the
result is recorded. Keep one dependency install. Preserve current evidence, source changes and
active controller stages until their owner has recorded a recovery path.

## Cleanup rule

- Routine transcripts, tool dumps, and regenerable diagnostics do not belong in Git. A dedicated
  cleanup may remove previously tracked residue when the path has no current work or maintained
  consumer; Git history remains the archaeology surface.
- Do not treat file size, age, or agent authorship alone as a deletion reason for product source,
  authored media, accepted evidence, or maintained specifications.
- Remove or archive a document only after its useful intent is represented by a stronger authority.
- Prefer a short status banner and a canonical pointer when old content remains valuable for context.
- A transcript is never a substitute for a live check, player-route capture, or inspected code.

## Large files

GitHub's normal file limit is not an asset-quality budget. Release assets should remain high quality,
but generated intermediates, dense authoring sources, and duplicate candidates should live in the
documented asset-source/evidence pipeline rather than being committed accidentally. Follow
`assets/AGENTS.md` and the asset provenance manifests before moving or deleting any asset.
