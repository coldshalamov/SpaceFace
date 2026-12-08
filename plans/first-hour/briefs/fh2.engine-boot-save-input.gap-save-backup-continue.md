# fh2-gap-save-backup-continue: Saves keep the last good copy, and Continue says what is in the save

- **Player gets:** Continue shows round, build name, credits and time played; a corrupt save offers Restore the last good save; slots can be deleted or exported.
- **Feel / skill / environment:** Feel: your progress is safe. Skill: none. Environment: none.
- **Design call:** Backup-on-write rotation keeps `slot.bak` of the previous successful save; on load failure show the plate with Restore backup and Export broken file. A slot summary {round, build, credits, minutes} is stored in the slot header. Delete is hold-to-confirm.
- **Build:** 1. Rotation in the save store write. 2. Summary in header, with migration. 3. Continue and slot list UI with delete and export. 4. Test corrupt-then-restore.
- **Files:** `src/save/saveStoreGeneration.js`, `src/save/saveSlotIdentity.js`, `src/ui/screens/saveLoad.js`, `src/ui/screens/saveNotices.js`, `test/gap-save-backup-continue.test.mjs`. **Lane:** screens
- **Deletes:** The unrotated direct-overwrite write.
- **Done means on:** Every save write and the Continue screen.
- **Check:** `node --test test/gap-save-backup-continue.test.mjs`; `node scripts/ui-bench.mjs --shot=save-load`
- **Budget:** 80 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-42-save-newer-build-and-settings-shape
- **Wave:** 2
