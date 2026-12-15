# src/chronicler/

Evidence archive for `state.chronicler`. `src/systems/chronicler.js` is the only writer. System page:
`docs/systems/story.md`.

- Records facts only: no `faction:repDelta`, heat changes, or spawns.
- New producers are listed in `FACT_EVENTS` (`src/chronicler/schema.js`) and handled in
  `src/chronicler/normalize.js`, or they are ignored.
- A `news:headline` that carries a `source` id is an echo. It is not filed twice.
- `src/chronicler/voiceBridge.js` may offer comms. It does not mutate memory.
- `pruneMemory` enforces `MAX_RETAINED_FACTS`. `configFor` stays byte-canonical for old saves.
