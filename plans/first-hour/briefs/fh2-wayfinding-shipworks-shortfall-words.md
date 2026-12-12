# Shipworks cards show credit shortfall on unaffordable modules

`fh2-wayfinding-shipworks-shortfall-words` · Risk 2 · 60 minutes · Player value 4/5

Make one existing surface answer a question at the moment it matters. Use the shared layout kit, live bindings and existing selection history. Replace redundant text. Do not add a second HUD, stale timer or navigation stack.

## Build

Show the missing credits from the current service quote in the Rig focus strip, in place of a generic disabled reason. Requote on a balance or standing change. Keep physical fit refusals separate.

**Files:** `src/ui/station/screens/shipworks.js`, `src/ui/station/serviceQuotes.js`, `src/ui/screens/rig.js`, `test/wayfinding-shipworks-shortfall-words.test.mjs` **Lane:** screens

**Depends on:** fh2-d-rig-screen

## Done in play

Open Shipworks with too few credits for a module and confirm its card shows shortfall and disabled Install state.

Use the live view model and bound actions in own-tree. Check text and focus at 1280×720 in the existing UI bench. Keep mouse, keyboard, pad and touch routes.
