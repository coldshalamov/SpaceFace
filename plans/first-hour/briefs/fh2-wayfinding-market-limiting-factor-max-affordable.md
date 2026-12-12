# Market names why a trade quantity cannot fill

`fh2-wayfinding-market-limiting-factor-max-affordable` · Risk 2 · 60 minutes · Player value 4/5

Make one existing surface answer a question at the moment it matters. Use the shared layout kit, live bindings and existing selection history. Replace redundant text. Do not add a second HUD, stale timer or navigation stack.

## Build

When quantity exceeds credits, stock, or hold space, name the limiting factor beside Buy or Sell and offer the maximum affordable quantity as the quantity. Choice keeps the trade verb live instead of failing after confirmation. If the maximum is zero, disable the verb and state that.

**Files:** `src/ui/station/screens/market.js`, `src/ui/views/marketPresentation.js`, `src/ui/market/tradeLogic.js`, `test/wayfinding-market-limiting-factor-max-affordable.test.mjs` **Lane:** screens

**Depends on:** None

## Done in play

Try buying more units than your credits cover and confirm screen names credits and offers the affordable maximum.

Use the live view model and bound actions in own-tree. Check text and focus at 1280×720 in the existing UI bench. Keep mouse, keyboard, pad and touch routes.
