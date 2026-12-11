# fh2-engine-boot-save-input-43-load-card-required-ship-meshes: The loading card holds until the ships in your opening actually have their bodies

- **Player gets:** You never launch into a fight where a ship is a blank placeholder; the card finishes only when every ship the opening needs is drawn.
- **Feel / skill / environment:** Feel: the first frame is the real picture. Skill: none. Environment: none.
- **Design call:**
- The boot dossier recorded Electron New Game reaching flight with four required ships meshless. The boot ledger (`fh2-engine-render-boot-stage-ledger`) names stages; nothing ties the card to this pop-in.
- Design call: add one load step `requiredShipMeshes` to the opening handles in `src/core/loadSession.js` (the seven `OPENING_ADMISSION_HANDLES` become eight). It completes when every hull id in the opening set has a built mesh in the render table (the set comes from the archetype load step, `fh2-engine-render-archetype-load-step`). The ledger records it as stage `required-meshes` with kind decode, and the card says Building ships. The veil lifts only after it. A required hull that fails to build shows the existing Retry pane rather than a placeholder.
- **Build:**
1. Add the handle and its completion predicate against the archetype table.
2. Ledger stage and card label; Retry pane on failure.
3. Test with a fake table: three of four hulls built keeps the card up; the fourth releases it; a failed hull raises Retry.
- **Files:** src/core/loadSession.js, src/render/pipelineReadiness.js, test/load-card-required-meshes.test.mjs (new). **Lane:** render
- **Deletes:** Any placeholder-mesh draw path the flight scene used for required ships.
- **Done means on:** Every launch, both doors.
- **Check:** `node --test test/load-card-required-meshes.test.mjs test/boot-stage-ledger.test.mjs`.
- **Budget:** 75 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-09-programs-one-compile-gate, fh2-engine-render-archetype-load-step
- **Wave:** 3

## Changed approach (12-11 04:20)

Terra stopped (4.3 min, no code): the archetype load step this gate reads is not live on the default launch (BODIES_LEAN_DEFAULT is false in src/render/instanceLayer/leanBodies.js, so sectorArchetypeBank skips the bodies step and the loader reports only aggregate counts). Prerequisite before retrying: make the archetype load step expose the required opening hull ids and per-hull built/failed state on both default doors, with the bodies step running by default. Then wire requiredShipMeshes. Files then also include src/render/sectorArchetypeBank.js and the renderer owner of the placeholder path.

## Changed approach (12-11: one body path)
The lean archetype registry was removed because it did not cover both doors or all bodies. Build this gate against the live per-entity visual factory and renderer binding: derive the required opening hull identities from the actual opening roster for each door, track each required entity through its authored mesh admission to a drawable bound root, and complete the handle only after every required hull is ready. Route failed required hull admissions to Retry. Do not use the removed bodies step or its aggregate counts. Include the renderer and its live admission owner in the implementation files, and test through the real opening producer and binding path.
