# fh2-look-world-foundry-scorch-decals: Kills and heavy hits leave scorch sized by what died, with a half-moon at the wall

- **Player gets:** A Wasp leaves a small soot mark, a heavy a larger one, a billet or boss a big one; a hard hit on a wall leaves a half-moon at its base. The floor keeps the story of the fight.
- **Feel / skill / environment:** Feel: the room remembers. Skill: scorch trails show where you fought and where throws landed. Environment: the floor is a record, not a reset.
- **Design call:**
  - One decal system: the existing `floorMarks.js` ring (`FLOOR_MARK_CAPACITY = 512`, `FLOOR_MARK_KIND.scorch`, `ring.add(kind, x, z, size, angle, heat)`, fed today by `addScorch(x, z, blastRadius)` at about line 2373 and the dent path at about line 2442). No second ring and no new cap: the existing capacity and `FLOOR_MARK_RETIRE_FADE_S` govern. The file's rule stands: scorch is soot and never glows; heat belongs to `slagSplash`, `glowTrail` and `pressPrint`, so there is no emissive crack layer.
  - What scorch lacks, decided: (1) a size-by-mass table feeding `addScorch` from kill and heavy-impact events: Wasp class 6 WU, heavy 14 WU, billet or boss 28 WU (decal size, the `FLOOR_MARK_SCORCH_FILL` division stays); (2) a wall-base half-moon: an impact above 600 impulse within 14 WU of a wall adds a scorch at the wall with its angle facing the wall and size 0.7 of the table size; (3) long-term fade to 55 percent after 40 s through the existing age path, never to zero.
  - Presentation only: reads `combat:kill` and `physics:impact` presentation events already routed to the file's event hook (find the hook where `isFireRoomKill` is called and add the mass table there). Deterministic jitter from `deterministicAngle(x, z)`.
  - Chain after `fh2-feel-environment-totem-floor-read`, which edits the same file.
- **Build:**
  1. Add `scorchSizeForMass(class)` and the wall-base rule beside `addScorch` in `floorMarks.js`; call from the existing kill and impact hook.
  2. Add the 55 percent long-term fade in the scorch age branch.
  3. `test/foundry-scorch-marks.test.mjs` (new): sizes 6, 14, 28; wall half-moon only above 600 impulse near a wall; fixed stream gives identical marks; no marks outside the hall.
  4. Shoot `foundry-r12-t700`; open it.
- **Files:** `src/render/floorMarks.js`, `test/foundry-scorch-marks.test.mjs` (new). Read only: `src/render/contactShadowReceivers.js`. **Lane:** render
- **Deletes:** The single blast-radius-only size path in `addScorch` callers that the table replaces.
- **Done means on:** Every Foundry round. No flag.
- **Check:** Own-tree `node --test test/foundry-scorch-marks.test.mjs`; one still opened by eye.
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-feel-environment-totem-floor-read
- **Wave:** 2
