# Retire the overheat countdown

`fh2-wayfinding-weapon-overheat-seconds-wording` is covered by **PLAY-INSTRUMENTS** under [R5](../../../design/overhaul/00_RULINGS.md).

Remove the player overheat readout and obsolete countdown copy. A genuinely disabled mount identifies only that mount. A cooling power still shows its own remaining time. A loaded old gun cannot produce a stale heat warning.

**Files:** `src/ui/weaponClips.js`, `src/ui/views/flightInstruments.js`, `test/wayfinding-weapon-overheat-seconds-wording.test.mjs` **Lane:** screens
