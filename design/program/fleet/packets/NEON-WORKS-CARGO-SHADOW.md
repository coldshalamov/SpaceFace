# Works cargo port sits in deep shadow; Mothlight LOD2 bowls

Gemini Neon. Read AGENTS.md first; its rules are mandatory (shared checkout: edit only the files this job needs, never run tree-wide git reset/restore/checkout/stash/clean, never push, commit only by exact paths with `git add -- <paths> && git commit -m "..." -- <paths>`). Every game boot is wrapped in `node scripts/fleet/game-lock.mjs run -- <command>`, and test windows must not steal focus. Judge visible work by opening the frame. Write your receipt (what changed, the before/after frames, commit hash) to the fleet run folder.

From the December graphics review (design/program/fleet/graphics-asset-review/material-pass/DECEMBER_02_REVIEW.md and events/works-cargo-port*.json, events/mothlight*.json):
1. The Works cargo port sits in deep shadow in its one-cell pocket, with broad crown streaks. The cradle already faces the camera and the exact package mounts. Light or place it so it reads on the ordinary Asteroid Works route, the way a current A-list game would light a key interactable (local light or emissive accents, not a global brightness hack). Before/after frame on the ordinary route.
2. If time remains: Mothlight LOD2 copper bowls look angular; a normal-only trial made it worse. Judge whether LOD2 needs more segments on the bowls (tools/blender/forge/ships/ source for mothlight) and rebuild only that LOD through the existing forge pipeline, then run node scripts/audit-render-package-freshness.mjs (must stay fresh 422).
Update the remaining fields in those records.
