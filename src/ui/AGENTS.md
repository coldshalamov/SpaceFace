# src/ui/ — Agent Notes

DOM/CSS overlay. Reads state and emits gameplay intents. Narrow direct-write exception:
UI/input-owned selection such as `state.player.targetId`. Input and platform references:
`docs/systems/input.md`, `docs/systems/platforms.md`.

**Style:** stencil, spray and riveted plate, never dark-SaaS cards.

Visual guidance: [`design/frontend/STATION_STANDARD.md`](../../design/frontend/STATION_STANDARD.md)
and the retained visual language in [`design/frontend/ORRERY.md`](../../design/frontend/ORRERY.md).
Their examples support design judgment; screen purpose, usable controls, accessibility and readable
content take priority over a prescribed shape or treatment. Numeric critic gates and blanket bans on
borders, tables or familiar controls are retired.

Shared tokens live in `src/ui/deckplate/tokens.js` and `src/ui/orrery/tokens.js`; shared
`.dp-*` / `.k-*` / `.orr-*` components live with their canonical owners, not stacked competing
overrides. The 12px machine floor is enforced by `scripts/check-type-floor.mjs`; it is a minimum, not
a recommended size for every label. Station head, Market and Bar use
`src/ui/orrery/stationStandard.js`.

Screen composition and responsive placement live in the per-screen layout modules under
`src/ui/orrery/` (and `src/ui/deckplate/screens.js` for legacy Deckplate placements). On narrow
viewports, content reflows or wraps before type compresses. Readable glyph width, meaningful units
and reachable controls stay; text does not shrink below the 12px floor to force a desktop composition
into a smaller frame.

## Standing rules

- **Clean non-diegetic HUD.** No visor/cockpit/helmet framing, screen-edge arcs, or pilot portraits.
- Panel treatment comes from the system (`dp-plate`, `dp-glass`, `dp-mfd`): the material fits the
  job, never a new one. Measure compositor cost; no `backdrop-filter` in flight.
- Match the surface to the decision (HUD, card, modal, full screen); avoid duplicate simultaneous
  copy.
- **Flight transient routing (HUD_FLIGHT_ATTENTION):** a timed decision with verbs goes to the
  prompt deck; a fact/result goes to a receipt line (`src/ui/toasts.js` / `admitReceipt`); continuous
  state goes to a HUD instrument; an alarm goes to `src/ui/alerts.js`; a moment goes to its own
  presenter. No hand-styled one-off card.
- Combat and economy feedback stay configurable and legible.
- Motion follows purpose and `motionReduce`/`flashReduce` in `src/ui/accessibility.js`.
- Player-facing strings pass `check:player-facing-labels`.

## Non-obvious owners

- `uiRoot.js` / `screenManager.js` — mount and one-visible-screen switching.
- `promptDeck.js` — the ONE flight decision surface (ladder, z 20, Digit1-9, gamepad, lifecycle).
  The encounter / lawful-inspection / parley / signal / recovery / customs modules are thin
  adapters that normalize their bus events into `offerDecision` specs; they own no DOM, no keys,
  no placement. Receipts never go on the deck. Styling: `styles/prompt-deck.css` on the glass
  tokens (no backdrop-filter — flight floor §7).
- `hud.js` — always-mounted flight HUD. Attention pass: `design/HUD_FLIGHT_ATTENTION.md`.
- `input.js` here is UI input; `src/systems/input.js` owns the sim contract
  (`docs/systems/input.md`).
- `asteroid/` is live Asteroid Works (`src/ui/screens/drill.js` is a helper, not the shell). Context:
  `design/program/ASTEROID_WORKS_PLAYFIELD.md`.

DOM layering (ARCHITECTURE §1.2): canvas z0 < vignette z5 < hud+receipts z10–11 < prompt-deck z20
< modal-backdrop z90 < screens z100 < alerts z1100. `#ui-root` is `pointer-events:none`;
interactive children opt in.

## Seeing the UI and diagnostics

The iteration reference is [`docs/UI_VISUAL_ITERATION.md`](../../docs/UI_VISUAL_ITERATION.md).
`scripts/ui-bench.mjs` is an offline harness: it mounts the real screen module with a real
`GameState` over a frozen still and does not boot the game. Options include `--shot=pause`,
`--shot=station-market --walk`, and `--list`. Synthetic state shows composition, type, spacing,
hover, and what a control asks for; it is not live-route behavior. `scripts/ui-look.mjs --only=<id>`
boots the game for a screen the bench cannot mount. A control that does nothing visible is a defect.
Layout measurement for a check is `npm run check:ui:layout` (a browser run).

Shipped player diagnostics live in `src/ui/diagnosticsReport.js` and
`src/ui/startupReportControl.js`; offline harnesses under `src/testing/`, `scripts/ui-bench.mjs` and
`scripts/ui-look.mjs` are not shipped.

## Verification

`check:ui-a11y`, `check:wcag-contrast`, `check:ui:perf`, `check:player-facing-labels`,
`check:ui-identity`, and `node scripts/check-ui-screen-imports.mjs`. Help/Settings owns the bind
sheet; there is no separate windshield key list.
