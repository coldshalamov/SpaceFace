# CX-073: Saves travel. Export, import, and the web and Electron builds sharing one format

Chunk: M · Wave 5 · Owners: the save system, CX-009's atomic writes, and the settings screen

## Why
Web players (local storage or IndexedDB) and Electron players (files) should be able to move a save, and a browser's
storage can be cleared. There are no accounts and no servers (owner permission needed for those).

## Build
1. **One save format:** versioned JSON, compressed, with a checksum. The web and Electron builds read and write the
   same bytes.
2. **Export:** Settings → `Export save` downloads a `.spaceface` file (a web download, or an Electron save dialog).
   **Import:** `Import save` validates the checksum and version, migrates, and shows `Imported: {pilot}, {hours} h`
   (copy per CX-056).
3. **Web persistence:** request persistent storage (`navigator.storage.persist()`) after the first save, and show a
   one-time hint if the browser refuses (`Your browser may clear this save. Export a copy from Settings.`).

## Targets
| Target | Measure |
|---|---|
| A save exported on Electron imports on the web and vice versa, with identical state | a round-trip test |
| A corrupted file is refused with a plain message, and the current save is untouched | a test |

## Don'ts
- No cloud sync, no accounts.
