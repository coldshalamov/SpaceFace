# Chronicler

`src/systems/chronicler.js` records facts in `state.chronicler`.
New events need both `FACT_EVENTS` in `schema.js` and a handler in `normalize.js`.

Headlines with a `source` ID are echoes. Recording them again would duplicate history.
`configFor` stays byte-stable for old saves.
