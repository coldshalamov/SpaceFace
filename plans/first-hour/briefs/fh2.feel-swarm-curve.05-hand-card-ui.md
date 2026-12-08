# fh2-feel-swarm-curve-05: Cards that show rank pips, the change, and what combines

- **Player gets:** The hand of three reads at a glance: name, rank pips, one line of what the next rank does, and how it combines with what you already hold.
- **Feel / skill / environment:** Feel: loud, short, punk-stencilled card faces in the existing deckplate language. Skill: the "combines with" line teaches combos. Environment: n/a; on a phone the same three cards stack so every control is one thumb.
- **Design call:**
  - Card face: icon, name, pips (filled = held, outline = next, locked = beyond the cap), delta line ("2 -> 3 bounces"), one composes line from the table, rare frame for legendaries. Pips lay out for cap 3 and cap 5 (a pip-layout test at cap 5, so job 26 changes no screen).
  - Keys 1/2/3, pad stick + A, tap, mouse; the focus walker honours the scope; default focus on slot A; the re-roll chip shows its scrap price. The break holds until picked.
  - Absorbs the screens half of the hand job: delete the "Pick level-ups at once" toggle in settings.js and the pilotPickAtOnceOn reads in pilotCards.js.
  - Phone, 375 wide: three cards stack, each keeps pips and the composes line (two lines max, no clipping).
- **Build:**
1. pilotCards.js reads the table for pips and lines; pilotCardArt.js gets primitive icons (reuse existing wraps).
2. pilotCardsCss.js: rare frame.
3. settings.js and pilotCards.js: delete the old toggle and reads.
4. uiBenchCatalog.mjs: add ids pilot-cards-ranked (ranks 2) and pilot-cards-legendary beside the existing pilot-cards, pilot-cards-short, pilot-cards-two, pilot-cards-capstone.
5. Shoot pilot-cards, pilot-cards-ranked and pilot-cards-legendary at 1536x864 and 1280x720, ONE phone shot (--phone) of pilot-cards-ranked; open the PNGs; then --walk every control (keys, pad, tap).
- **Files:** src/ui/pilotCards.js, src/ui/pilotCardsCss.js, src/ui/pilotCardArt.js, src/ui/screens/settings.js, scripts/lib/uiBenchCatalog.mjs, test/pilot-cards-pips.test.mjs. **Lane:** screens
- **Deletes:** The old one-line card text, the node-name-only face, the Pick level-ups at once toggle.
- **Done means on:** Every Swarm break shows the hand. No flag; wired into the ordinary route.
- **Check:** node scripts/ui-bench.mjs --shot=pilot-cards-ranked then --walk; open the PNGs; node --test test/pilot-cards-pips.test.mjs
- **Budget:** 90 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-04
- **Wave:** 2
