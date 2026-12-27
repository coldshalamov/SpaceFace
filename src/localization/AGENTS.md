# Localization

`runtime.js` applies translated copy. `node scripts/extract-localization.mjs --write`
rebuilds `catalogs/en-US.generated.json`.

Glossaries match whole tokens so “Load” leaves “Loading” intact.
`firstHourOverlay.js` matches whole strings. `hasPlaceholderParity` checks substitutions like `{name}`.

Reviewed copy comes from `PHRASES`, barks, `STORE_COPY` and `FIRST_HOUR_OVERLAY`.
Machine translations stay in preview until `LOCALE_REVIEWED_GATE`.
For layout under text expansion, try `qps-ploc`.
