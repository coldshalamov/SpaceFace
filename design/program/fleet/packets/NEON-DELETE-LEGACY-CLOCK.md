# Delete the worker's legacy stop-and-wait clock

Neon. Read AGENTS.md first; its rules are mandatory (shared checkout: edit only the files this job needs, never run tree-wide git reset/restore/checkout/stash/clean, never git rm or restore paths you did not edit, never push, commit only by exact paths with `git add -- <paths> && git commit -m "..." -- <paths>` and check `git diff --cached --stat` first). NO game boots, probes, captures or play scripts in this job: verify with focused `node --test`, `node --check`, `npm run -s test:fast` and `npm run -s check:sim` (must report deterministic true with the hash unchanged). Write your receipt (what changed, the numbers, commit hashes) to the fleet run folder.

The simulation worker still carries the pre-2026-11-21 stop-and-wait clock, which caused the 3-8 s freeze. It survives as a dev A/B branch: `legacyStopAndWait` / `laneLegacy` in src/core/simLaneMain.js (~4951), and `localClock.legacy`, `LEGACY_STALE_ACK_MS`, `needsRebuildOnSend` and the legacy branches at src/core/wholeSimBrowserWorker.js ~884-2040 (grep `legacy`).
Delete the legacy mode entirely:
- the init flag, the localStorage `sf.laneLegacy` switch, every `if (localClock.legacy)` branch (keep the non-legacy side), the dilation multiply used only by legacy, and the constants;
- any test or probe that only exercised legacy mode, and any doc line that tells people to flip it.
The non-legacy behaviour must be byte-for-byte unchanged.
Changes: src/core/wholeSimBrowserWorker.js, src/core/simLaneMain.js, plus the tests and docs that referenced legacy mode.
Number: `grep -rn "legacyStopAndWait\|LEGACY_STALE_ACK_MS\|localClock.legacy\|laneLegacy" src` goes from 10+ hits to 0. check:sim hash unchanged, and the worker tests (`grep -l wholeSimBrowserWorker test`) pass.
Budget: 2 hours.
