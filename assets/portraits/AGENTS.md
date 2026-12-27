# Station portraits

Recurring contacts have stable keys in `src/data/portraits.js`. `src/ui/portraitArt.js`
handles fallback. For [portrait direction](../concept/people/CANONICAL_PORTRAIT_DIRECTION.md),
consider how recognizable each face is beside the others at 64px and 38px.

`src/data/localPortraits.js` picks locals by station and bar slot from a pool per role.
To grow a pool, add photos under `locals/` and raise its count.
