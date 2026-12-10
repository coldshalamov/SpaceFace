# fh2-d-layout-kit-primitives: Screens are built from layout primitives that cannot overflow or overlap

- **Player gets:** No visible change yet; new and moved screens get stacks, rows, grids and panels that wrap, scroll or clamp instead of spilling.
- **Design call:** Four primitives in src/ui/kit/layout.js: Stack, Row, Grid and Panel. Each has min and max sizes by construction, wraps or scrolls on overflow, never uses fixed pixel positions for content, and reserves HUD insets from frameInsets. Text never truncates without an ellipsis and a full-text path (focus or hover). Sizing is by the rem scale from the UI-scale setting. Every primitive carries a data attribute the kit check reads. Styles live in styles/kit.css only.
- **Build:**
  1. layout.js with the four primitives and README table rows.
  2. kit.css rules; test that nested primitives at 1280x720 and at a 360-wide phone width never exceed their parent.
- **Files:** src/ui/kit/layout.js, src/ui/kit/index.js, styles/kit.css, src/ui/kit/README.md, test/kit-layout.test.mjs. **Lane:** screens.
- **Deletes:** Nothing; screens move over in later jobs.
- **Done-when:** The primitives exist on the ordinary kit route and are used by the next jobs. It lands switched on and wired into the ordinary route; no flag, no second path; the old path named under Deletes is gone in the same chain.
- **Check:** node --test test/kit-layout.test.mjs test/kit.test.mjs.
- **Risk tier:** Tier 2 (normal): focused tests through the live route, one still for anything visible; one fresh reviewer reads the diff; one fix round.
- **Budget:** 90 minutes.
- **Depends on:** none
