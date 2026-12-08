# fh2-look-bodies-foundry-body-contact-shadow: Rocks, wrecks and pods cast the Foundry's contact shadow, not just hulls

- **Player gets:** Everything you can throw sits on the Foundry deck with a soft ink shadow that tightens as it falls and rests, so you can judge height and landing spot; rocks, wrecks and cargo pods now have one like hulls do.
- **Feel / skill / environment:** Feel: weight. Skill: judge where a thrown mass will land. Environment: Foundry only (owner ruling: contact shadows in the Foundry only).
- **Design call:**
  - Advisor call 2: "Contact shadows in the Foundry only." A pooled system already exists and is NOT replaced or duplicated: `createContactShadowPool` / `syncContactShadowPool` (renderer.js ~6507-6740, one instanced mesh `ContactShadow_Pool`, one draw call) fed by `selectContactShadowsOnReceivers` (src/render/contactShadowReceivers.js), with the arena floor case at the bottom (FLOOR-GRAVITY-1; `floorShadowRadius` already shrinks ink with height). It lights up for ships once the floor law is ON (fh2-feel-environment-floor-law-always-on), because `arenaFloorShadowY` is non-null only then.
  - The gap: the caster filter admits only `entity.type === 'ship'` or bodies marked `mesh.userData.freeAttitude` (contactShadowReceivers.js ~137 and renderer.js ~6692). Rocks, wrecks and pods fail it. Fix: when `floorY !== null`, admit asteroid, wreck and cargo-pod body types too (git grep the exact type strings in src/sim and src/render/visualFactory.js; do not guess), with the free-body footprint rule `max(4, radius * 1.15)` and the existing height falloff.
  - Cap: at most 96 shadow records per frame, hulls first, then the nearest bodies; the pool's existing deferred growth handles capacity. Frame cost stays one draw call; the check reads `frameDiagnostics.contactShadows` (renderer.js ~31687) in a headless count test, not a boot.
  - No new module and no new shadow technique. Nothing is added to non-Foundry arenas.
- **Build:**
1. contactShadowReceivers.js: widen the caster test as above, behind the existing `floorY !== null` condition.
2. renderer.js sync loop: widen the matching `entity.type` filter (own hunk only; check `git diff -- src/render/renderer.js` first).
3. Extend test/contact-shadow-receivers.test.mjs (find the file with git grep -l selectContactShadowsOnReceivers test): with floorY set, a rock, a wreck and a pod each yield a record and radius shrinks with height; with floorY null none do; record count caps at 96.
4. Open world-stills foundry-r1-t900.
- **Files:** src/render/contactShadowReceivers.js, src/render/renderer.js, the contact-shadow test file named by the grep. **Lane:** render
- **Deletes:** Nothing; this replaces the earlier plan of a second shadow module (foundryBodyShadows.js is never created).
- **Done means on:** Always on in the Foundry once the floor law is on.
- **Check:** node --test on the contact-shadow test through own-tree; world-stills foundry-r1-t900 opened.
- **Budget:** 55 minutes. **Seat:** lane
- **Depends on:** fh2-feel-environment-floor-law-always-on
- **Wave:** 2
