# LAND-REVIEW — finish work handed over by builders

Changes: identified edits from completed runs awaiting integration
Number: eligible work is landed locally or has a concrete reason it needs more work
Budget: 90 minutes

Use the latest task, receipt and diff for each finished run in `.devshots/fleet/runs/`.
A missing `EXIT.json` means the builder may still be working. Leave running, queued,
already landed and unrelated work alone. If ownership is unclear, flag it for the lead.
Age or a missing claim doesn't make an edit yours.

Consider what a player would experience and what the builder already checked.
For a concrete defect, fix it within the handoff and check the result. Wider testing
and game boots belong to the batch verifier. No additional model calls.

Commit ready work by owned paths on local `master`. Completed board outcomes use
`[FND:<id>]` and `node scripts/fleet/fnd-next.mjs --release=<id>`.
The integration queue handles pushes. Keep incomplete work intact and note the gap
in the runner's receipt.

