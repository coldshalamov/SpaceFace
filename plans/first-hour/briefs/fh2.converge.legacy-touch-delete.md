# fh2-converge-legacy-touch-delete: Phones get the one deck; the old dual-stick module is deleted

- **Player gets:** No visible change: phones already get the phone deck. The older dual-stick touch module under it is gone, so one touch path decides every press.
- **Feel / skill / environment:** Feel: one set of touch rules, no double handling. Input stays reachable by touch (AGENTS.md).
- **Design call:** Converge packet D-U5 / built-but-off #21. Delete `src/systems/legacyTouch.js` (675), the `touch.js` facade and the `bridge.js` legacy tick (`:49-56`, `:261`, `:312`). Take one phone shot first (`ui-bench --phone`) to confirm the deck draws.
- **Build:** 1. Grep importers of `legacyTouch`, `touch.js` facade. 2. Delete; point any survivor at the deck. 3. Rewrite `pro-08-touch-overlay-config` and update `check-input-modalities`.
- **Files:** `src/systems/legacyTouch.js`, `src/systems/touch.js`, the `bridge.js` that holds the legacy tick (locate with `Grep legacyTouch` before editing), `scripts/check-input-modalities.mjs`, `test/pro-08-touch-overlay-config.test.mjs`, `test/d102-touch-null-geometry.test.mjs`. **Lane:** screens
- **Deletes:** The old dual-stick module (~730 lines).
- **Done means on:** On a phone viewport the deck is the only touch control.
- **Check:** `node scripts/ui-bench.mjs --shot=<flight hud id> --phone` (open the PNG); node scripts/check-input-modalities.mjs; node --test on the rewritten test.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-feel-frame-25-touch-tap-select
- **Wave:** 2
