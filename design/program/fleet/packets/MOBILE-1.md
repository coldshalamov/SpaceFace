# MOBILE-1 — the game on a phone: audit, the plan, and the first slice

Seat: DeepSeek. People will open tonight's link on phones. Owner: "mobile ... deserve[s] some planning and deepseek
agents". Mostly lock-free.

## The lead's decisions (implement these; do not re-decide)
- **Landscape only for play.** In portrait, show one plain card: "Turn your phone sideways to fly", with a ship
  silhouette. Never a stretched game.
- **Twin-stick touch:**
  - The left thumb is a floating move stick. It appears where the thumb lands in the left 40% of the screen.
  - The right thumb aims and fires: drag anywhere in the right 60% to aim; it fires while held.
  - The Line is a large button just above the right thumb's rest point, with the same grammar: tap latch, tap throw,
    hold reel.
  - The five powers sit in an arc above the Line button, in the order Pull, Shove, Pin, Bomb, Plow.
  - Boost is a button above the left stick.
  - Pause is top right.
- **A phone preset chosen once at boot** (owner rule: no runtime quality switching):
  - render scale 0.7;
  - a fixed 30 fps cadence;
  - bloom on (the cheap chain);
  - particles reduced;
  - shadows off.
- **Text and layout:**
  - Text is at least 14 CSS px.
  - Respect safe-area insets (notches).
  - No control may need hover.

## Do
1. **Audit what exists.**
   - Read `src/systems/touch.js`, `legacyTouch.js`, `src/ui/phoneTellSeat.js`, the deckplate phone layouts, and any
     phone preset in the video settings.
   - Shoot phone shots with `node scripts/ui-bench.mjs` (no lock, seconds each) at 844x390 landscape and 390x844
     portrait: the title, the Swarm door, the flight HUD (Swarm and Adventure), the level-up cards, Run Over, the
     station.
   - Note every clipped, overlapping, unreadable or unreachable control, with its shot path.
2. **Write the plan** in `design/overhaul/32_MOBILE_AND_CONTROLLER.md`.
   - The phone section is built on the decisions above, in phases.
   - Leave a clearly headed stub section for controllers. CONTROLLER-1 owns the pad work and its own
     `docs/CONTROLS.md`.
3. **Land the first slice, in this order:**
   1. the portrait card;
   2. the twin-stick layout as specified;
   3. the phone preset chosen at boot: detected by a coarse pointer plus screen size, persisted, and changeable in
      Settings;
   4. the top layout defects from the audit.

   Desktop must stay untouched. Keep or extend the existing desktop input tests and bench shots.
4. **One lock turn.**
   - Run a touch-emulated mobile capture (a Playwright mobile device profile with touch) from the title to Swarm round 1.
   - Write the frames out. You cannot see them; the lead looks.

## Checks
- `npm run check:sim` (sha256 unchanged), `npm run check:src-syntax`, your focused tests, the bench shots.
- Receipt: `.devshots/director/marathon/MOBILE-1.RECEIPT.md`.

## Rules
- Shared checkout. Never stash, reset, amend or rebase.
- Never write the word "demo".
