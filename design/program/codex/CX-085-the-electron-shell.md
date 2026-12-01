# CX-085: The Play SpaceFace shell. It launches like a real game: one click, full screen, the right icon, never a dev window

Chunk: M/I · Wave 3 · Owners: `electron/**`, `scripts/launch-player.mjs` (`--web-root=<dir>` serves a frozen build),
PLAYER-BUILD-1's receipt (2026-12-01: Electron chosen as the smoothest on the owner's laptop), and the desktop shortcut

## Build
1. **Launch:** a single-instance lock (a second launch focuses the running game). The window opens full screen on the
   primary display, with a 1-frame black → title (CX-054) and no white flash (the background colour is set before
   first paint).
2. **Identity:** the app name `SpaceFace`, its icon (from `assets/ui/` brand art), the taskbar entry, and the window
   title.
3. **No developer surfaces:**
   - devtools disabled in the show build (enabled with an env flag);
   - no menu bar;
   - no "Reload" accelerators;
   - Alt+F4 or the pause menu's Quit exits cleanly with a save (CX-009).
4. **Frozen builds:** the shell always runs a frozen snapshot (`build/show-<sha>`), never the live tree, when started
   from the desktop shortcut. The lead updates the shortcut when a snapshot is promoted.
5. **Crash handling:** a renderer crash relaunches the window and restores the last autosave (CX-009), with a line
   `SpaceFace restarted after a problem.`

## Targets
| Target | Measure |
|---|---|
| Shortcut → title ≤ 10 s cold (CX-002), with no white frame | a frame capture of the window |
| A second launch focuses the existing window | a test |
| No devtools or menu reachable in the show build | a keymap test |

## Don'ts
- Never point the desktop shortcut at the live working tree.
