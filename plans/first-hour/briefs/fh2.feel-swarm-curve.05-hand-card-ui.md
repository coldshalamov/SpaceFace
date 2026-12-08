# fh2-feel-swarm-curve-05: Cards show the combine line, the rare frame and the old toggle leaves (DELTA on the landed ranked draft)

- **Player gets:** The hand of three reads at a glance: name, rank pips, one line of what the next rank does, and how it combines with what you already hold.
- **Feel / skill / environment:** Feel: loud, short, punk-stencilled card faces in the existing deckplate language. Skill: the "combines with" line teaches combos. Environment: n/a; on a phone the same three cards stack so every control is one thumb.
- **Already landed (b5d7be239e3):** src/ui/pilotCards.js prints the pip row (filled held, outline next, face.rank {held, max}), and the one line for the NEXT rank from SWARM_RANK_STEPS; src/ui/pilotCardArt.js has icons for the eight ranked cards; test/swarm-ranked-cards.test.mjs asserts the face.
- **Design call (kept):** card face = icon, name, pips, delta line, one composes line, rare frame for legendaries. Keys 1/2/3, pad stick + A, tap, mouse; focus walker honours the scope; default focus on slot 1; the re-roll chip shows its scrap price. Phone, 375 wide: three cards stack, each keeps pips and the composes line (two lines max, no clipping). Pips lay out for cap 3 and cap 5 (test at cap 5 so job 26 changes no screen). The cap for +1 Shot is its own smaller number (SWARM_RANK_SHOT_MAX), so pips read max from the card, never a global 3.
- **Still missing (this job builds only this):**
  1. The composes line from job 01's meta rows (the partner you hold that this card pairs with).
  2. Rare frame in pilotCardsCss.js for legendaries (job 12 deals them).
  3. Delete the "Pick level-ups at once" toggle in src/ui/screens/settings.js (about lines 595 and 1128) and the pilotPickAtOnceOn reads in pilotCards.js (about lines 664 and 799). Job 04 deletes the sim side and the profile key.
  4. uiBenchCatalog.mjs: add pilot-cards-ranked (a ranked hand, ranks 2) and pilot-cards-legendary beside pilot-cards, pilot-cards-short, pilot-cards-two, pilot-cards-capstone. (The file may carry other agents' edits: add only your rows.)
  5. Shoot pilot-cards, pilot-cards-ranked and pilot-cards-legendary at 1536x864 and 1280x720 and one --phone shot of pilot-cards-ranked; open the PNGs; then --walk every control (keys, pad, tap).
- **Files:** src/ui/pilotCards.js, src/ui/pilotCardsCss.js, src/ui/screens/settings.js, scripts/lib/uiBenchCatalog.mjs, test/pilot-cards-pips.test.mjs. **Lane:** screens
- **Deletes:** The Pick level-ups at once toggle and its reads.
- **Done means on:** Every Swarm break shows the hand with its combine line. No flag.
- **Check:** node scripts/ui-bench.mjs --shot=pilot-cards-ranked then --walk; open the PNGs; node --test test/pilot-cards-pips.test.mjs
- **Budget:** 60 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-01
- **Wave:** 2
