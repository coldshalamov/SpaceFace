# Foundation build rules (every FND-* packet; read once, in full)

You are building the SpaceFace foundation. The owner (a non-coder) has ruled that the repo is converged into a professional
engine and codebase BEFORE any new powers, levels or ships: "agents get confused, bugs keep appearing or not going away",
"no wiggle room for anything broken or inefficient". Judge your work the way a veteran engine lead with many shipped titles
would: one obvious system per concern, the replaced code deleted in the same change, nothing behind a switch, nothing
half-wired, no second path, nothing an agent next month cannot read and reason about.

Plans of record for this phase (read the section your packet names, not all of them):
- `.devshots/foundation/FND-ASTRA-1-runtime-foundation.md` (runtime: time, transport, simulation, drawing, loading)
- `.devshots/foundation/FND-ASTRA-2-code-foundation.md` (code: gate, sessions, saves, transitions, input, structure, docs)
- `.devshots/foundation/FACTS-1214.md` (measured state; owner rulings that bind)
The packet's design call is decided. If the code shows it is wrong, build the better design that meets the same goal and say
why in the receipt. Never remove a player-facing feature; never weaken a check to go green.

**Delegation (owner 12-14).** You are the senior builder at high reasoning. Hand grunt sub-work to cheaper agents instead of
doing it yourself: mechanical caller migrations across many files, read-only sweeps ("list every caller of X"), rewriting a
batch of tests to a rule you wrote, deleting a list of dead files. Write a sub-packet
`design/program/fleet/packets/<YOUR-PACKET-ID>-sub-<n>.md` (headers on single lines: `Budget: <minutes>`, `Changes: <exact
files>`, `Number: <the check>`; then the exact instruction), run it with
`node scripts/fleet/run.mjs <YOUR-PACKET-ID>-sub-<n> deepseek --timeout-min=40` or `deepseek2` (two free OpenCode Go accounts: alternate them, odd sub-packets on deepseek, even on deepseek2) (DeepSeek V4.1 Flash, new 12-14 checkpoint: the
stronger of the two, with looser rate limits; give it anything that needs judgement: caller migrations with edge cases, test
rewrites, read-only reasoning sweeps) or `... ember11 --timeout-min=40` / `ember11b` (alternate the same way) (Ember 1.1: the grunt worker for purely mechanical edits
over exact files: renames, deletions, import rewrites; never 3D, shader or look work). Split sub-work about evenly between the two, and read its RECEIPT.md under
`.devshots/fleet/runs/`. At most two subagents at once; never give a subagent a file you are editing at the same time. Review
every subagent diff before it lands; you own the result. Sub-packets you write are working files: never commit them.

**Landing.** Tests through `node scripts/test-kit/own-tree.mjs --own=<your files> -- <cmd>` (`--test-concurrency=1`). Simulation
code: `npm run -s check:sim:quick` through own-tree; if replays can move, behaviour-lock record+check in
`.devshots/lock/<packet>` and name the moved replays in the receipt (the lead re-records). A full game boot only through
`node scripts/fleet/game-lock.mjs run -- <cmd>` and only if the packet says so. Commit by exact path
(`git commit -m "<msg> [FND:<id>]" -- <paths>`; in a file someone else has dirty use
`bash scripts/fleet/own-commit.sh begin|commit --as=<id>`). Do not push. Never git reset/restore/checkout --/stash/clean/merge/
rebase. Update the owning `docs/systems/*.md` page in the same commit when a contract changes.
