# fh2-gap-pad-menu-navigation: Menus work from the pad: focus ring, back button, and hold to confirm anything destructive

- **Player gets:** Every menu is walkable with a stick and A/B; delete and reset need a one-second hold with a visible fill.
- **Feel / skill / environment:** Feel: the couch works. Skill: none. Environment: none.
- **Design call:** Builds on the focus walker: B always goes back, focus ring is 3 px accent, destructive buttons use hold-to-confirm 1.0 s with a ring fill, glyphs follow the active device.
- **Build:** 1. Hold-to-confirm primitive in the UI kit. 2. Apply to delete, reset, quit run. 3. Back-button audit on every screen. 4. Walk test.
- **Files:** `src/ui/uiPrimitives.js`, `src/ui/screenManager.js`, `src/ui/titlePadPoller.js`, `src/ui/screens/saveLoad.js`, `test/gap-pad-menu-navigation.test.mjs`. **Lane:** screens
- **Deletes:** Per-screen confirm dialogs for destructive actions.
- **Done means on:** All menus.
- **Check:** `node --test test/gap-pad-menu-navigation.test.mjs`; `node scripts/ui-bench.mjs --walk`
- **Budget:** 70 minutes. **Seat:** lane
- **Depends on:** fh2-look-screens-glyphs-follow-device
- **Wave:** 2
