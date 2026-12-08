# fh2-engine-boot-save-input-31-save-index-patch-on-write: Continue and Load open instantly after an autosave instead of re-reading every save

- **Player gets:** After you save or an autosave lands, the title Load list and Continue appear at once, even with a big, old save folder.
- **Feel / skill / environment:** Feel: instant menus. Skill: none. Environment: none.
- **Design call:**
- Waste 15 F2: every write bumps `saveStoreGeneration`, so the next list/Continue walks every `sf.save.*` key, reads each blob and runs a full-string hash over each (`saveSystem.js` 2782-2883). `deleteSlot` already patches the cache (3737-3749); the write path does not.
- Design call: in `_publishSaveResult` (near 2539) patch `_slotIndexCache` with the card `_updateIndex` already builds (`slotCardFromEnvelopeData`), advance the recovery card from `write.mirrorPatch`, and stamp `sig` to the new generation, exactly the `deleteSlot` pattern. The generation walk stays the authority for external writers (another tab, an import).
- This also settles the title Load race class: the card exists in the same tick as the write.
- **Build:**
1. Patch the cache on every key the write reports (primary, recovery copy, older autosave history).
2. Test: save then `listSlotsIndexCards()` with a `localStorage.getItem` spy reads zero blobs; an external write still triggers one rescan; the title Load enabled state matches the stored slots after a write in the same tick.
- **Files:** src/save/saveSystem.js, src/save/saveStoreGeneration.js, test/save-index-patch.test.mjs (new). **Lane:** sim
- **Deletes:** The full rescan after every successful write.
- **Done means on:** Every save.
- **Check:** `node --test test/save-index-patch.test.mjs` and the existing slot-index tests.
- **Budget:** 60 minutes. **Seat:** deepseek
- **Depends on:** none
- **Wave:** 2
