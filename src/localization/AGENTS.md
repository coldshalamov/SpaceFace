# src/localization/

Copy and layout; not simulated state.

- `src/localization/catalogs/en-US.generated.json` is the inventory; `scripts/extract-localization.mjs --write`
  is its only writer. Hand edits are overwritten.
- Placeholders `{name}` survive translation; `hasPlaceholderParity` is the check.
- Phrase and glossary replacement matches whole tokens, not substrings: `Load` does not rewrite
  `Loading` or `payload`.
- `src/localization/glossary/` holds the per-locale reviewed term glossaries (the AL-SHOW-5 sign-off
  artifact, `*.js` files); `pipeline.js` reassembles the four files into the machine pass's
  whole-token table.
- `firstHourOverlay.js` is the reviewed first-hour overlay (AL-SHOW-5): the row-409 capture
  inventory plus boot plate copy, whole-string lookups only, never substituted mid-string.
- A non-English string is reviewed only from `PHRASES`, barks, `STORE_COPY`, or `FIRST_HOUR_OVERLAY`.
  Machine fill stays under the preview label until coverage reaches `LOCALE_REVIEWED_GATE`.
- Pseudo-locale `qps-ploc` is for growth tests, not a shipped language.
