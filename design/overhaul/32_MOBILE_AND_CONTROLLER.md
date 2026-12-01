# 32 — Mobile and controller

The phone is a first-class door onto the same fight, not a shrunken desktop. This page is the plan
of record for the phone; the controller section is a stub owned by CONTROLLER-1.

## The lead's phone decisions (2026-12-01, implement as written)

- **Landscape only for play.** In portrait, one plain card: "Turn your phone sideways to fly",
  with a ship silhouette. Never a stretched game.
- **Twin-stick touch.**
  - The left thumb is a floating move stick. It appears where the thumb lands in the left 40%.
  - The right thumb aims and fires: drag anywhere in the right 60% to aim; it fires while held.
  - The Line is a large button just above the right thumb's rest point, with the same grammar:
    tap latch, tap throw, hold reel.
  - The five powers sit in an arc above the Line, in the order Pull, Shove, Pin, Bomb, Plow.
  - Boost is a button above the left stick.
  - Pause is top right.
- **A phone preset chosen once at boot** (owner rule: no runtime quality switching):
  render scale 0.7; a fixed 30 fps cadence; bloom on (the cheap chain); particles reduced;
  shadows off.
- **Text and layout:** text at least 14 CSS px; safe-area insets respected; no control needs hover.

## Audit (2026-12-01, `ui-bench --phone`, 844x390 and 390x844)

Shots: `.devshots/mobile-1/audit/844x390/` and `.../390x844/` (title, mainMenu, mobile-flight,
pilot-cards, game-over, station). Findings from the bench's own reachability report plus the
pictures:

| Screen | 844x390 finding | Cause | Disposition |
|---|---|---|---|
| Title / Swarm door | Every title verb is below the fold and clipped by a non-scrollable ancestor; **Swarm is unreachable**. New Game measured `62,290–467,504`. | The phone title is a flex column; the landscape two-column rule in the sidecar never applied because `display:flex!important` outranked it. | Fixed: `mobileScreenLayouts` owns a landscape grid (wordmark left, verbs right, foot below) at `max-height:520px`. |
| Flight HUD | Two large `M · Chart` / `Survey` keys float over the open field at mid-right; not thumb-reachable. | The chart footer beside the scope is desktop chrome. | Fixed: hidden on the phone deck (Chart stays in More → Navigation). |
| Flight HUD | The compact radar + its caption occupy the top-right column; they are exactly where a five-power arc above the Line must sit. Radar labels render at ~9 effective px. | The old deck put the keys bottom-right and the radar above them. | Moved the phone radar to the bottom-right; the deck sits inboard of it. Radar label legibility is phase 5. |
| Flight HUD | The old Gun/Line cluster and the tall edge handle leave no room for a power row; boost is only a push past the ring. | Pre-twin-stick layout. | Replaced by the arc, the Line above the gun thumb, and the Boost key. |
| Run Over (Swarm results) | The plate and fatal-blow card read, but the Again/Hangar/Menu foot is below the fold; the right card's Shield/Armor/Hull labels sit under the impact art. | The desktop plate is taller than 390; the impact stage overlays its own stat row. | Phase 5: one-column phone plate with the primary verb fixed on glass; lift the stat row above the art. |
| Station | Tabs are large and reachable and the body scrolls under a fixed tab rail; the Back key still prints an `Esc` keycap. | A keyboard legend survived the phone screen rules. | Keycaps now hidden on every phone screen; tile/tab reachability rechecked. |
| Pilot cards (level-up) | "PICK ONE" was clipped at the top; card bodies clipped at the bottom. | The horizontal three-card row needed ~600px; the phone stack rule only ran under 760px width. | Fixed: three compact cards in one landscape row, Take on glass. |
| Any screen in portrait | The game is a 390-wide desktop composition. | No portrait contract. | Fixed: the portrait card covers every screen under a 600px short side. |

## Phases

**0 — audit.** Done: the table above, with the shot paths.

**1 — the portrait card.** A full-screen plain card with the sentence and a ship silhouette, shown
whenever the phone deck is mounted on a screen whose short side is ≤600 CSS px and the orientation
is portrait. Safe-area padded; no control behind it receives the touch. Done.

**2 — the twin-stick deck.** Done:
- left 40% / right 60% zone split (mirrored for the left-hand setting);
- the floating stick unchanged, with pinch-to-zoom on two left-zone contacts;
- the right side fires while held and drags to aim;
- the Line is a 92px ring above the gun thumb's rest seal;
- Pull, Shove, Pin, Bomb, Plow in a shallow arc above the Line, each ≥44px with 14px words;
- Boost is a tap latch above the left stick (the stick's past-the-ring boost still works);
- `More` opens the full control panel (Gear / Flight / Navigation banks), so no verb lost its door;
- Pause stays top right; Dock/Select is a contextual key above the radar.

**3 — the phone preset.** Done: `sd.phone` in `adaptiveQuality`, selected before the renderer
starts when the context is a coarse pointer on a ≤600px short side with no stored video profile;
persisted once through the save owner's profile write; selectable as **Hardware preset → Phone** in
Settings → Video. renderScale 0.7, pixelRatioCap 1, one bloom level (strength 0.32), particles low,
shadows off, 30 fps cap, no dynamic resolution, lighting at the integrated tier.

**4 — top layout defects.** Done: title doors, pilot-card stack, radar lane, chart-footer keys.

**5 — remaining phone work.**
- Radar captions: the compact dial's contact names and distance measure ~9 effective px. Either
  raise the compact SVG/canvas type or move names to the expanded scope and keep the mini dial to
  blips; judge on a 390-tall frame.
- Swarm Run Over / results on a phone: one-column plate, primary verb on the first screen.
- Station and map screens at 844x390 and 568x320: re-shoot and fix whichever tabs clip.
- A real-handset frame-rate check at the phone preset (30 fps cadence target), and a notched-device
  safe-area pass (iPhone 14-class insets).
- `touch: guide` copy and Settings rows should name the new grammar everywhere; the old "swipe the
  powers handle" sentences are gone from the deck but may survive in Help.

## Controller — stub (CONTROLLER-1)

OWNER: CONTROLLER-1. Nothing in this section is implemented or accepted here; it is the reserved
shape so the phone work does not decide pad behaviour by accident.

- The pad is the third door on the same ship: left stick flies, right stick aims, triggers fire and
  boost, face buttons carry the five powers, the Line and interaction.
- The prompt register must follow the last-used device (key words, pad glyphs, touch words) without
  a second HUD copy. `hudAdapter.js` already reads `state.input.promptDevice` for power tiles.
- `docs/CONTROLS.md` is owned by that work and is the bind sheet of record.
- Phone and pad share the same intent surface (`state.input.actions`, `state.input.axes`); neither
  may write physics directly.
