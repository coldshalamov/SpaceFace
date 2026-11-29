# POPUP-POLISH-1 — popups, cards and small overlays reach the quality of the main screens

Seat: Gemini Neon (taste + implementation). Commit each popup when it looks right (stage exact paths /
only your own hunks, never `git add -A`; merge never rebase). RECEIPT.md lists the PNGs you opened.

## Why
The owner: "the popups seem to lag behind other screens in quality, many things get forgotten." A
photo pass (`.devshots/director/polish/popups/swarm-sheet.png`, `adventure-sheet.png`, stills in
`1920x1080/` and `1366x768/`) found these breakages, which the owner then handed to a short ZCode
burst that may have fixed some, all, or none — CHECK EACH ONE FRESH:
1. Receipt toast never visible (src/ui/toasts.js, styles/ui.css: `.sf-toast` opacity 0 until `--in`).
2. Cargo bag: empty grid, "Slots 0/12, Mass 0.0 t", yet "Worth ≈ 481 cr" with ore and fuel in the hold
   (src/ui/cargoBag.js).
3. Find palette sits on the Jobs headline ("Trans…") with no dimmer (src/ui/globalFind.js).
4. Capstone level-up hand: middle card's "Power bend…" line runs into the next card (src/ui/pilotCards.js).
5. Why-tooltip covers "Hold 0/12" at 1920x1080 and the route map at 1366x768 (src/ui/whyReveal.js).
6. Hail card covers the heat readout ("22%" shows as "2") (src/ui/contactHailPrompt.js, src/ui/commsRadial.js).
7. Level-up "Re-roll · 150 Scrap" and "Later" buttons use a condensed face unlike the rest of the card.

## Then raise the bar (taste)
The Swarm level-up hand is the popup a player sees most. Today it is clean but generic: three flat
dark rounded tiles with tiny icons — it reads as a SaaS dashboard, which the owner's law forbids ("no
dark-mode SaaS dashboards for menus"). Make it feel like a reward in a 2026 arcade release: card
presence and hierarchy (branch colour, tier, a strong icon or small illustration of the effect), a
short reveal motion that respects reduced-motion, the chosen card answering the press, plain words.
Keep it fast (no layout thrash per frame) and readable at 1280x720. Bring the confirm dialog shell,
the receipt toast and the speaker card into the same family. No rings, no glow blobs.

## Verify (CLAUDE.md frontend rule)
For every popup you touch: `node scripts/ui-bench.mjs --shot=<id>` (ids: pilot-cards, pilot-cards-short,
pilot-cards-two, pilot-cards-capstone, popup-receipt, popup-confirm, popup-confirm-danger, popup-cargo,
popup-find, popup-tooltip, comms-radial, hail-resident, flight-speaker, crucible-results), open the PNG
yourself, fix what you see; then `--walk` every control on the screens you changed. Read
docs/UI_VISUAL_ITERATION.md first. Shoot 1920x1080 and 1280x720. Put a before/after contact sheet path
at the top of the receipt.
