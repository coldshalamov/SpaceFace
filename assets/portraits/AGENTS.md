# assets/portraits/ agent notes

Live station-bar/contact portraits, not flight-HUD framing. Station surfaces are described in
`docs/systems/stations.md`.

## Sources of truth

- Registry and keys: `src/data/portraits.js`.
- Station-local pool (procedural bar contacts, not authored cast): `src/data/localPortraits.js`, files and
  provenance under `assets/portraits/locals/`, briefs in `tools/art/local_portrait_briefs.py` (owner ruling
  2026-10-03: generated faces replace the canvas doodle). It is a pool of distinct individuals per role, not a
  role mask: each face is one authored person, a local gets exactly one by station and bar slot, and the registry
  above refuses any role-to-photo mapping. A role's pool grows by adding its files and raising its count.
- Loader/fallback: `src/ui/portraitArt.js`.
- Player-facing consumer: `src/ui/station/screens/bar.js` and related comms/station surfaces.
- Bundle/reachability: bundle configuration plus `check:asset-reachability`.
- Character-first direction: `assets/concept/people/CANONICAL_PORTRAIT_DIRECTION.md`.
- Recurring/depth-contact direction: `assets/concept/people/DEPTH_CONTACT_PORTRAIT_DIRECTION.md`.
- Cross-graphics craft router and imagegen handoff: `docs/visual-assets/README.md` and
  `docs/visual-assets/AGENT_PROMPTS.md` § F.

The registry and directory together are the portrait inventory; this page keeps none.

## Rules

- Canonical/contact-role keys stay stable and have a deliberate fallback.
- New/replaced art carries origin/provenance, crop/resolution, coherent character identity, and reads
  in a station/comms context.
- Every recurring portrait is a specific biography recorded by a plausible specific capture
  device. Criminal styling, tattoos, scars, implants, polish, compression damage, and framing appear
  only when that person's life and source camera justify them; no reusable genre face.
- Identity, role, age, expression, and capture-source contrast survive the real 64px and 38px
  presentation without relying on a label; the full-size source is judged beside them.
- Helmet/visor pilot sheets are reference material and do not become flight-HUD framing. This does
  not prohibit portraits on station, bar, codex, or appropriate communication surfaces.
- A file on disk alone is not wired: register and bundle the asset.
