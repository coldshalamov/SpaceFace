# assets/

What is live is decided by manifests and runtime maps, not by a file being on disk.

| Asset | Read |
|---|---|
| Ships, stations, props, places | `assets/ships/AGENTS.md`, then `tools/blender/forge/FORGE.md` |
| Form and surfacing technique | `.grok/skills/spaceface-blender-material-truth/SKILL.md`, `docs/visual-assets/README.md` |
| Station-bar portraits | `assets/portraits/AGENTS.md` |
| How the renderer loads them | `src/render/AGENTS.md` |

| Question | Where the answer is |
|---|---|
| Accepted? | The exact entry in `assets/ships/parts/parts_manifest.json` |
| In the release? | The generated release manifest |
| Can the game select it? | The maps in `src/render/partsLibrary.js` |
| Reachable and bundled? | `check:asset-status`, `check:asset-reachability`; `check:assets:live` launches Chrome |

- A visible object doesn't prove the authored model loaded: a failed load falls back to simple geometry. Check the diagnostics.
- Generated release metadata is rebuilt, never hand-edited.
- There are no global triangle or texture quotas. Batching, LOD, compression and culling are the levers, not cruder models.
- `assets/concept/` is mood and reference only. The game loads nothing from it, and a `src/` path into it fails the reachability check.
- Outside assets need provenance and a licence.
