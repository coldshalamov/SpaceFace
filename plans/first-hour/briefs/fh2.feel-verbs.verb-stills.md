# fh2-feel-verbs-verb-stills: Stills of the verbs themselves, so every look job can be opened and judged

- **Player gets:** Nothing directly. Every look in this plan (slow time, tumble, the box, the crystal burst, a screen full of bolts) can be shot in seconds from the real renderer and opened, instead of judged blind.
- **Feel / skill / environment:** Feel: the verbs get seen before they ship. Skill: n/a. Environment: n/a.
- **Design call:** `scripts/engine/world-stills.mjs` shoots the real renderer over a recorded behaviour-lock replay at a checkpoint tick; today's seven stills (`STILLS` table) hold no slow time, no tumbling hull, no box and no bolt storm, so no feel job had a frame to open. Add an optional `stage` to a still entry, applied by `scripts/engine/world-stills/host.mjs` AFTER `stepTo` and BEFORE `attach`, that writes presentation state only (never the sim, so the lock digests stay valid): `slowtime` (player aiming: `state.player.telekinesis.phase = 'aim'`, one box over the three nearest bodies, Tab target set, eased slow amount forced to 1), `tumble` (the nearest enemy's `presentation.tumble = { mode: 'tumbling' }` and one `combat:tumbled`), `herobeat` (a thrown-heavy kill staged in the Foundry: a `combat:collisionConsequence` plus `hero:beat` at the nearest hull), `shatter` (one `combat:shattered`), `bolts` (400 player bolts and 60 enemy bolts fed through the presentation projectile feed). Stills added on the existing replay `swarm-r12-tape` ticks 300 and 700 (Foundry crowd) and `boss-iron_maw` tick 800: ids `verb-slowtime-foundry`, `verb-tumble-foundry`, `verb-herobeat-foundry`, `verb-shatter-foundry`, `verb-bolts-r12`. They are new expected PNGs, recorded once (`record --only=...`), kept untracked like the others.
- **Build:**
  1. Add the `stage` hook and the five stage functions in `scripts/engine/world-stills/host.mjs` (presentation writes only).
  2. Add the five entries to `STILLS` in `scripts/engine/world-stills.mjs`.
  3. Test `test/world-stills-stages.test.mjs` (pure part): each stage function touches no `state.sim`-owned field, checked by deep-freezing the sim slice in a fake state.
  4. Run `node scripts/engine/world-stills.mjs show verb-slowtime-foundry` once to confirm each still renders, and open one PNG.
- **Files:** scripts/engine/world-stills.mjs, scripts/engine/world-stills/host.mjs, test/world-stills-stages.test.mjs (new). **Lane:** render
- **Deletes:** Nothing.
- **Done means on:** Every look job's Check can name a `verb-*` still and open it.
- **Check:** node --test test/world-stills-stages.test.mjs; one `show` run opened by eye (the lead boots no game)
- **Budget:** 60
- **Seat:** lane
- **Depends on:** none
- **Wave:** 1
