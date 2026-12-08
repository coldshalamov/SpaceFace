# fh2-look-bodies-hitch-mark-never-hidden: No paint choice and no deed ever hides the lettering on the Hitch

- **Player gets:** The hand-cut DIE LAUGHING lettering on the Hitch stays on the aft port armour at the berth, in Shipworks, in the hangar and on the title wreck, whatever decal the yard or the player has put on the hull. This is the close-view fix; the fix a player sees at play zoom is the next job (hitch-bold-mark).
- **Feel / skill / environment:** Feel: the ship has a name painted on it that the yard cannot buy off. Skill: deeds and earned tags add to the hull; none of them erases who the ship is. Environment: the mark rides the Forge geometry, so it is lit by the same sodium and neon light as the plates around it.
- **Design call:**
  - Advisor call 2 (look): "No decal ever hides it." Dossier 02 regression 1: the lettering ships in kestrel.glb as node LOD0_Armor_ivory and is hidden by suppressKestrelPersonalMark unless the palette says borrowed_time or an owned decal. The glb is unchanged; this is a runtime gate only.
  - Rewrite the BODY of `kestrelWearsPersonalMark(palette)` (src/render/partsLibrary.js:16995) to `return palette?.ownedDecal === true`, deleting the borrowed_time-or-owned-decal branch. Faction-owned Kestrels (ownedDecal false) still hide it. `suppressKestrelPersonalMark` stays the only gate.
  - All six call sites are verified, none left on the old rule: partsLibrary.js ~17025, ~17212, ~17298 already pass the entity palette (no change); uiStage.js ~460 and ~462 build `{ decalId, ownedDecal: true }` from the override or owned decal (becomes a plain `true`, simplify); uiStage.js ~940 and ~961 pass `{ decalId: 'none' }` and must pass the real hull palette with ownedDecal instead.
  - No sim or save change: appearance.decalId keeps being rewritten by the history:decal handler in ships.js and is left alone; no golden moves. The deed tag gets its own panel in fh2-look-bodies-hitch-ghost-and-deed-panel.
  - Wave 0 only while the whole patch stays under about 30 changed lines and `git diff -- src/render/partsLibrary.js src/render/uiStage.js` shows no other agent's hunk inside these functions. If it does not, the lead folds this job into hitch-bold-mark (wave 1) and this brief's steps move there unchanged.
- **Build:**
1. Run `git diff -- src/render/partsLibrary.js src/render/uiStage.js` and `git show HEAD:src/render/partsLibrary.js` around line 16995; keep any uncommitted hunk in that function that is a superset and make the one-line rule above the only rule.
2. Fix uiStage.js ~460/462 and ~940/961 as listed; delete the `{ decalId: 'none' }` overrides.
3. Rewrite test/kestrel-hero-marking.test.mjs: an owned hull with each of none, borrowed_time, concord, frontier, industrial, probate shows LOD0_Armor_ivory; a faction-owned Kestrel with concord hides it; the old "paint pick drops the mark" assertion is replaced and its message names this ruling.
- **Files:** src/render/partsLibrary.js, src/render/uiStage.js, test/kestrel-hero-marking.test.mjs. **Lane:** render
- **Deletes:** The "paint other than borrowed_time drops the stencil" branch of kestrelWearsPersonalMark and the berth-path `{ decalId: 'none' }` overrides in uiStage.js.
- **Done means on:** Always on. The starter Hitch at the berth, in Shipworks and in the hangar shows the lettering; no switch.
- **Check:** node --test test/kestrel-hero-marking.test.mjs test/hull-stencil-decals.test.mjs through node scripts/test-kit/own-tree.mjs --own=<files>; node scripts/ui-bench.mjs --shot=<the Shipworks id from scripts/lib/uiBenchCatalog.mjs> with a non-default decal, open the PNG and find the lettering.
- **Budget:** 35 minutes. **Seat:** lane
- **Depends on:** nothing
- **Wave:** 0
