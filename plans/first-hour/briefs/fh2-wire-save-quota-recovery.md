# fh2-wire-save-quota-recovery — eviction never spends a slot's last verified generation

**Tier 3, 60 min. Lead call (12-11).**

## Problem
`SaveSystem._evictForQuotaPressure` (src/save/saveSystem.js ~2022) frees space under a full browser store by deleting
every `sf.recovery.*` key except one "kept" key, and (autosave path) can drop the autosave primary. When another slot's
primary is already damaged (fails verification), that slot's recovery generation is its ONLY valid copy; eviction
deletes it. The player silently loses a slot. Predates tonight's run; found by the save-crash fuzz refutation.

## Design call (do not reopen)
1. Eviction never removes the last verified generation of any slot. A generation is "verified" when its envelope
   prepares OK (use the same prepare/verify helpers the file already uses, e.g. `_prepareEnvelopeForWriter`).
   For each slot: if its primary verifies, its recovery copy is expendable; if its primary does NOT verify (damaged,
   missing, or unreadable) and its recovery verifies, that recovery is protected and must be skipped. The same rule
   applies to the older-autosave generation and to the autosave primary under `includeAutosaveSlot`.
2. If space cannot be freed without breaking rule 1, the save FAILS: return `{ ok: false, reason: 'quota', ... }`
   (existing contract at the end of the ladder in `save()`; the autosave path at ~5665 must also fail rather than
   evict protected data), and everything already on disk is kept (the same-slot rollback restore code already there stays).
3. The player sees it: `src/ui/saveFeedback.js` already maps 'quota' to "Save storage is full; export a backup".
   Confirm the manual save, autosave, and quick-save callers actually surface that text through the live toast/receipt
   path on a quota result (find the live caller; fix a caller that drops the failure silently).
4. Do not add options, flags or a new module. Fix `_evictForQuotaPressure` (and `_compactPrimariesForQuotaPressure` if
   it also spends protected data) in place.

## Test (live path, old-save fixture)
`test/save-quota-recovery.test.mjs`: build a fake localStorage with a small byte quota (look at how
test/save-crash-injection.test.mjs and test/fb-save-write-bound-gzip.test.mjs do it). Seed slots from
test/fixtures/fb-save-v01.json style old saves via the real SaveSystem: slot A with a corrupted primary and a valid
recovery; slot B healthy. Fill the store, then save slot B through the real `save()`. Assert: (a) slot A's recovery is
still on disk and loads; (b) when it cannot fit, `save()` returns `{ok:false, reason:'quota'}` and nothing was deleted;
(c) when it can fit by spending only expendable copies, the save succeeds. Run the existing save tests that touch
quota (bounded-autosave, fb-save-write-bound-gzip, save-crash-injection, save-section-failure) and keep them green.

## Done when
The test above is green; the existing save tests are green; `git show --stat` lists only the job files.
