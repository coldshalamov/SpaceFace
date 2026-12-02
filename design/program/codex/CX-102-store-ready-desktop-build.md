# CX-102: A store-ready desktop build. Packaged, signed-ready, controller-native, with nothing a store would reject

Chunk: M · Wave 6 · Owners: `electron/**`, `build/steam/` and `build/store/` (existing folders: read what is there
first), CX-085 (the shell), CX-072 (controllers), CX-073 (saves) and CX-078 (achievements)

## Rule
**Make the build READY. Never publish, create store accounts, upload, or sign with real keys.** The owner owns every
account and every submission. Everything here is local and reversible.

## Build
1. **Packaging:** one command (`npm run package:desktop`) produces a Windows installer and a portable build of the
   Electron shell running the frozen web bundle (CX-085). Version from `package.json`. Include an icon, a name and
   file associations if any.
2. **A store checklist** in `build/store/CHECKLIST.md`, filled with evidence (each item PASS or FAIL with the
   file or frame):
   - the game runs offline;
   - there are no dev tools and no console;
   - it handles alt-tab, focus loss and minimise (CX-009);
   - full controller support with correct glyphs (CX-072);
   - remapping (CX-058);
   - text scaling;
   - pause on overlay;
   - save location under the user profile;
   - uninstall leaves no junk.
3. **Achievements mapping:** a table from CX-078's 30 achievements to store achievement IDs (placeholders), wired
   behind an adapter that does nothing without a store SDK.
4. **Cloud-save readiness:** saves in one folder, small and versioned (CX-073), so a store's cloud sync could take the
   folder as is.

## Targets
| Target | Measure |
|---|---|
| `package:desktop` produces an installer that installs, launches to the title in ≤ 10 s, and uninstalls cleanly on this laptop | a scripted install test |
| The checklist is 100% PASS with evidence | the checklist |

## Don'ts
- No store uploads, no account creation, no real signing keys, no network calls.
