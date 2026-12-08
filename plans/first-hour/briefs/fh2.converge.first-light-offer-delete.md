# fh2-converge-first-light-offer-delete: The never-shown First Light prompt is deleted

- **Player gets:** Nothing visible: the prompt was never shown. The Access preset button in Settings stays. The game honours the Motion setting alone (see the reduced-motion jobs), not a hidden OS prompt.
- **Feel / skill / environment:** n/a (backend).
- **Design call:** Converge packet D-U3. Delete `_maybeOfferFirstLight` (`src/ui/screens/mainMenu.js:~1273-1335`), its callers (`:1231`, `:1259`), `FIRST_LIGHT_OFFER` (`:62`), and `accessibility.js:461-575` offer logic. KEEP `applyFirstLightPreset` and `FIRST_LIGHT_PRESET` (Settings > Access button). Rename `_confirmFirstLight` to `_confirm` (the New Game confirm reuses it).
- **Build:** 1. Grep each name. 2. Delete as listed; rename the confirm. 3. Rewrite tests that exercised the offer.
- **Files:** `src/ui/screens/mainMenu.js`, `src/ui/accessibility.js`, `test/player-truth-first-light.test.mjs`. **Lane:** screens
- **Deletes:** The offer path (~175 lines).
- **Done means on:** Title menu and Settings > Access work as before.
- **Check:** `node scripts/ui-bench.mjs --shot=title` and Settings > Access; `--walk` the title.
- **Budget:** 35 minutes. **Seat:** deepseek
- **Depends on:** none
- **Wave:** 2
