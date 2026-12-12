# Partial trade receipt offers one tap to retry the remainder

`fh2-wayfinding-partial-fill-repeat-remainder` · Risk 2 · 60 minutes · Player value 4/5

Make one existing surface answer a question at the moment it matters. Use the shared layout kit, live bindings and existing selection history. Replace redundant text. Do not add a second HUD, stale timer or navigation stack.

## Build

On a partial-fill receipt, add a Repeat remainder verb that restores the unfilled quantity from the confirmed intent into trade controls. Choice leaves settlement untouched and makes retry one tap. If the quote changed, require a requote and say so on the receipt.

**Files:** `src/ui/station/tradeReceipt.js`, `src/ui/views/marketPresentation.js`, `src/ui/station/screens/market.js`, `test/wayfinding-partial-fill-repeat-remainder.test.mjs` **Lane:** screens

**Depends on:** None

## Done in play

Sell ten units when only six settle, then tap Repeat remainder and confirm quantity returns the controls to four units.

Use the live view model and bound actions in own-tree. Check text and focus at 1280×720 in the existing UI bench. Keep mouse, keyboard, pad and touch routes.
