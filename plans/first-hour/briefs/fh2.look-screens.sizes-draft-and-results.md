# fh2-look-screens-sizes-draft-and-results: The level-up hand and the Swarm door are clean at every show size

- **Player gets:** Three cards and the Swarm door fit with no clipped word, and on a phone each card is one thumb.
- **Feel / skill / environment:** Feel: the moment you pick a power is clean. Skill: the combine line is readable. Environment: none.
- **Design call:** Phone layout: three cards stacked, each at least 56 px tall with 44 px tap targets, vertical scroll if the stack does not fit; desktop keeps the row of three. Card contents (pips, combine line, held-ranks strip) are final after `fh2-feel-swarm-curve-05` and `-31`. File ownership: this job takes `pilotCards.js`, `pilotCardsCss.js`, the draft screen and the door layout; the Run Over layout belongs to `run-over-best-moment`, `stencil-run-over-station-names` and `sizes-run-over` and is not edited here. Run the shoot command once and number the printed findings. Fix at most the first eight by severity (overlap, clipped text, offscreen control, then everything else), in the owning module; list the rest in the report as numbered lines. Do not edit `scripts/lib/uiBenchCatalog.mjs`; a finding the catalogue itself causes is reported, not fixed. 
- **Build:**
1. Shoot `pilot-cards,pilot-cards-short,pilot-cards-two,pilot-cards-capstone,crucible-door,crucible-draft` at the four sizes and `--phone`.
2. Apply the phone layout; fix the capped findings; `--walk` each.
3. Sidecars: regenerate with `node scripts/lib/buildUiCssSidecars.mjs` and list the changed `styles/*.generated.css` in the report.
- **Files:** `src/ui/pilotCards.js`, `src/ui/pilotCardsCss.js`, `src/ui/screens/crucibleDraft.js`, `src/ui/orrery/crucible-doorLayouts.js`. **Lane:** screens
- **Deletes:** None.
- **Done means on:** Every Swarm break and door.
- **Check:** The shoot command above, first eight findings cleared.
- **Budget:** 50 minutes. **Seat:** lane
- **Depends on:** fh2-feel-swarm-curve-05, fh2-feel-swarm-curve-31
- **Wave:** 3
