# PLAYTEST-ROOTS-ADVENTURE (read-only root-cause research)

The repo is SpaceFace, a top-down 2.5D physics space dogfighting game (browser + Electron; sim in a worker at fixed 60 Hz; three.js render; DOM UI). Read design/overhaul/01_THE_GAME.md first.

A cloud tester just played Adventure-and-phone on current master and posted worst-first findings with screenshots: .devshots/codex/deep-review/playtest/issue-1325.md (the issue body plus comments; also on GitHub as issue 1325). The file now holds the full issue body (Item 1: the main Adventure + phone report) and both comments. An earlier run saw only the comments and wrote .devshots/codex/deep-review/research/playtest-roots-1325.md: keep what it traced and ADD every finding it missed (all of Item 1 and every phone finding). For EVERY finding, trace the root cause in the code: the exact file:line where the wrong behaviour comes from, why the code does it (missing system, two systems fighting, wrong constant, a bolt-on, a race), and the professional fix (the one right system, what it replaces and deletes, which files). Mark each finding: first-hour or not; size (hours); and whether it is a symptom of a deeper structural problem shared with other findings (group those). Do not propose tuning loops or capture campaigns; propose the design call.

READ-ONLY: change no tracked file. Never grep -r from the repo root (use git grep); never git log -S. No game boots, browsers or captures.

Write .devshots/codex/deep-review/research/playtest-roots-1325.md and a short RECEIPT.md.

Changes: none (research only).
Number: one root cause with file:line and a fix for every finding in the issue.
Budget: 120 minutes.
