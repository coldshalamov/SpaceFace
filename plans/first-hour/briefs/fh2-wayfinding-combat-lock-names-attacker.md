# Combat lock on you names your attacker in words

`fh2-wayfinding-combat-lock-names-attacker` · Risk 2 · 60 minutes · Player value 4/5

Make one existing surface answer a question at the moment it matters. Use the shared layout kit, live bindings and existing selection history. Replace redundant text. Do not add a second HUD, stale timer or navigation stack.

## Build

When a combat lock holds on the player, add the ship name, or Unknown attacker, in words beside the lock read. Choice helps pilots choose return fire, evade, or dock without decoding colour alone. If source is lost, remove name with lock.

**Files:** `src/ui/threatHalo.js`, `src/ui/hudCombatLock.js`, `src/ui/hudAttention.js`, `test/wayfinding-combat-lock-names-attacker.test.mjs` **Lane:** screens

**Depends on:** None

## Done in play

Let an enemy lock you in flight and confirm lock read names that ship until lock breaks or source dies.

Use the live view model and bound actions in own-tree. Check text and focus at 1280×720 in the existing UI bench. Keep mouse, keyboard, pad and touch routes.
