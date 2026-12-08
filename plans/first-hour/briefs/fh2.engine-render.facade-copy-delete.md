# fh2-engine-render-facade-copy-delete: Bodies are copied once, not five times

- **Player gets:** A crowded fight spends far less main-thread time on bookkeeping, so frames stay even.
- **Feel / skill / environment:** Feel: even frames in fights. Skill: none. Environment: none.
- **Design call:**
- Dossier 07: the main thread copies each body about five times: facade, `presentationWorld`, `snapshotFence`, `syncEntityViews`, the scene walk. After the fence, delete `presentationWorld.js` (1,695 lines) and the facade pose conversion at `simLaneMain.js` 1196-1410.
- Per-entity Object3D sync survives only for the closed list (resident actors); everything else is drawn from the feed.
- Single-writer note: this job is the only writer of `src/core/simLaneMain.js` for the copy removal; the main-lane delete (wave 1) landed first.
- **Build:**
1. Delete `presentationWorld.js` after its last reader moves to `presented()`.
2. Delete the facade pose writer in `simLaneMain.js`.
3. Re-point `syncEntityViews` at the closed list only.
- **Files:** src/render/presentationWorld.js, src/core/simLaneMain.js, src/render/renderer.js, src/render/presentationQueries.js. **Lane:** render
- **Deletes:** presentationWorld.js, the second facade pose writer.
- **Done means on:** The only route.
- **Check:** `node --test test/presented-reader.test.mjs`; `npm run -s check:sim` exact.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-fence-delete
- **Wave:** 2
