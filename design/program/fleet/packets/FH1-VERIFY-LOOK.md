# FH1-VERIFY-LOOK — the desktop screen-look claims checked against the code at HEAD, each with an exact fix

Seat: ember.

Changes: no code. A scout shot every first-hour screen at 1920x1080 and wrote finding rows. Before the screens builder spends its next wave on them, you check each desktop claim against the code at HEAD and write the exact fix, so the builder only builds true problems.

Input: `.devshots/codex/deep-review/sweep-0107/rows/look-screens.json` (each row: title, playerSees, cls, evidence, fix). In scope: every row whose title does NOT contain "Phone", rows 10, 14, 16, 18, 20, 21, 24, 25, 27, 28, 32, 33 (0-based index in the file). Out of scope (decided, do not judge): 11 (Swarm door backdrop art), 19 (Pause ring dial stays), 26, 29, 30 (Hub, Shipyard and People reworks), 34 (Pilot Tree).

For every in-scope row:
1. Find the code that draws what the row describes (`git grep` the visible words or the class names; start under src/ui/ and styles/). Read it at HEAD (`git show HEAD:<path>`).
2. Verdict: `true` (the player meets it today on the default desktop route), `false` (the code does not do that; say what it does), `stale` (a commit fixed it; name it from `git log --oneline -15 -- <path>`), or `unsure` (say exactly what one screenshot would settle it).
3. For a true row, write the smallest correct fix as an exact change: file, function or CSS selector, old value, new value. Words follow these rulings: the tool is "the Line" and "rope" is the only verb; "Dock", never berth; credits are always "N cr" in lower case; sentence case; no engine words (sector, rebuild, cook, warm) in player text. Never propose a new screen, a new panel or a redesign; only fixes inside the existing layout.
4. Say whether the fix touches a phone rule (anything under `data-sf-mobile`, max-height 520px or mobileScreenLayouts.js): those belong to another seat, so mark them `phone: true`.

Write `.devshots/codex/deep-review/sweep-0107/verified/look-rows.json`: an array of `{ index, title, verdict, evidence, fix, files, phone }`. Write it as you go so a cut session keeps its work.

Number: rows checked out of 12; verdict counts.
Budget: 45 minutes.

Files: only the one JSON file above. Do not edit code.

## Machine rule
This laptop's SSD link drops under heavy disk I/O and blue-screens the machine. No test sweeps, builds, screenshots or game boots. Search with `git grep` (never `grep -r` from the repo root; never `git log -S`, `-G` or `--all`).

## Rules
- Read-only in the repo: never edit, checkout, restore, reset, stash, add or commit anything.

## Report
Lead with done or not done. Then the verdict counts, the true rows in one line each (worst first), and the file path.
