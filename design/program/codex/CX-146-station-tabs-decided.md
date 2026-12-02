# CX-146: Station tabs, decided. What Jobs, Market, Shipyard and People show, row by row (a content contract; the layout stays as today)

Chunk: I/D · Wave 4 · Owners: the station screens (bench `station-dock`, `station-hub`, `station-trade-cleared`), and
CX-099/122/094/124. **Today's station screen** (generated art backdrop, a service bar, four tab cards, `Undock`) is the
template. These tabs fill it. No new tabs.

## The hub (the existing four cards)
- **Jobs:** `{n} open · best pays {pay} cr`.
- **Market:** `{good} up {pct}% · {n} good you carry sell here`.
- **Shipyard:** `Hull {state} · {h} hulls & {g} guns in stock`.
- **People:** `{resident} wants a word · {faction} rates you {standing}`.

Keep these strings as they are today where they exist.

## Jobs tab
- **A list of 6-14 rows.** Each row shows the kind glyph (CX-133), the brief (COPY.md §CX-099), the pay (tabular), the
  risk (`Routine` / `Risky` / `Dangerous`, from the danger level), and the distance.
- **Sort:** the first-hour "obvious job" pinned at the top for new players (the run sheet), then by pay.
- **Select:** a detail panel on the right shows the route on a small chart (CX-043), the cargo, and `Take job`
  (primary).

## Market tab
- **Rows:** the good, the buy price, the sell price, a trend arrow (▲▼ from market events, CX-037), and your hold amount.
  At most 12 rows visible, and goods you carry always on top.
- **Buy and sell** with a quantity stepper (keyboard ← →, pad D-pad, touch +/-). `Sell all {good}` is a secondary
  action.
- **Market Watch:** the event line (the existing `Iron Ore is up 129%…`) stays in the hub banner.

## Shipyard tab (CX-094)
The hull stand, the 3 numbers that matter, `Try`, and `Buy`. Guns sit on the hardpoints with the preview mount. Never a
stat table longer than 3 rows.

## People tab
- **One card per resident** (CX-124): the portrait (from the existing art, or the faction glyph if none), the name, the
  want line (exact), and the job it gives, with `Help` (primary).
- **Wingmen for hire** (CX-035): name, style, hull, wage per day, `Hire`.
- **Standing with the station's faction:** one line, `Concord rates you neutral` (the existing form).

## Targets
The bench shots of each tab pass at desktop and phone sizes, the walk reaches every control, and each tab's content
matches this contract (a DOM inventory test).
