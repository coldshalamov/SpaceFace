# CX-064: Side modes are finished or not reachable: the rover, Field Build, third-person and planets

Chunk: D/M · Wave 3 · Owners: memory `side-modes-lead-2026-11-21` (rover, build, Field Build, third-person, planets),
their entry points in the UI and input, and the bar §8.8 ("Nothing a player can reach is a stub")

## Build
1. **An inventory:** every side mode, how a player reaches it (key, menu, prompt), what works, and what is a stub.
   Record it in `.devshots/codex/side-modes.md` with frames.
2. **Decide per mode,** by these rules (the lead's):
   - **Rover:** finish it, because the mining minigame (CX-032) depends on it.
   - **Field Build:** finish it only if CX-033's asteroid works use it as their build UI. Otherwise hide it.
   - **Third-person:** hide it from players unless it is complete (camera, controls, HUD) and holds the frame budget.
   - **Planets:** atmosphere kills (CX-014) ship; landing ships only if a planet has a real place to be.
3. **Hiding** means: no key, no menu entry, no prompt reaches it. The code stays behind a dev flag. Prove it with a
   reachability test (the bench `--walk` plus a keymap audit).

## Targets
| Target | Measure |
|---|---|
| 0 reachable stubs: every reachable mode passes its own playable check | tests plus the bot |
| Hidden modes are unreachable: the keymap and menu audit | a test |

## Don'ts
- Never delete a side mode's code. Hide it behind the flag.
