# fh2-engine-boot-save-input-33-save-crash-fuzz-gate: A power cut or full disk in the middle of saving never loses your last good save

- **Player gets:** If the game dies or storage fills while saving, Continue still offers your previous save.
- **Feel / skill / environment:** Feel: safe saves. Skill: none. Environment: none.
- **Design call:**
- Absorbs `audio-save.save-crash-injection`, `save-fuzz-gate` and `save-reg-fail-visible`. A fault-injecting `localStorage` stub throws at every step of `_writeSlot` (`saveSystem.js` near 2529-2776) and the autosave transaction (near 5350-5850): rotate, setItem, read-back, index write; after each fault `load` returns a valid slot (primary or recovery copy). Truncated-body and kill-during-write cases included. Fix whatever fails.
- The seeded envelope mutator (`scripts/fb-fuzz-save-envelope.mjs`) becomes a 500-case fixed-seed node test in the normal gate; the 50k mode stays behind an argument.
- A serializer that throws makes capture return `{ok:false, failedSections}`; the write aborts, the previous slot stays, and `save:failed` carries the section key and a text key (no English): today a slot quietly lacks that system.
- **Build:**
1. Fault-injecting storage stub and the per-step fault test; fix what fails.
2. 500-case fuzz test.
3. Capture failure result and the abort path.
- **Files:** src/save/saveSystem.js, src/save/registry.js, scripts/fb-fuzz-save-envelope.mjs, test/save-crash-injection.test.mjs (new), test/save-envelope-fuzz.test.mjs (new), test/save-section-failure.test.mjs (new). **Lane:** sim
- **Deletes:** The silent skip of a failing section.
- **Done means on:** Every save.
- **Check:** `node --test test/save-crash-injection.test.mjs test/save-envelope-fuzz.test.mjs test/save-section-failure.test.mjs`.
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-engine-boot-save-input-32-save-chain-fixture-ladder
- **Wave:** 2
