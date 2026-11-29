# ADV-ROUTE-1 — the Adventure opening teaches cleanly from the first beat to the first undock

Seat: Devin SWE-2.1. Investigate by driving the real route, then fix what blocks or confuses a new
player. Commit fixes alone (stage only your own hunks). RECEIPT.md with what a player sees at each beat
(frame paths) and RAW checks. Game boots ONLY via `node scripts/fleet/game-lock.mjs run -- <command>`.

In the 2026-11-28 baseline (.devshots/director/polish/baseline/adventure-opening/, README "Could not
measure"), the probe pilot roped a payload at 10 s but never completed beat one "Latch the loose rock"
(the rock was ~343 m away; an "ALREADY HELD" label floated over it), so the waypoint never advanced and
no dock was reached. Drive the taught route with CORRECT inputs (use or extend
scripts/probe-owner-baseline.mjs --capture=adventure; the Line is RMB / F: tap latch, tap throw, hold
reel): latch the loose rock, the next beats, fly to the berth, dock, take the obvious first job, undock.
For each beat record: what the objective text says, whether the target is on screen or clearly pointed
to, how long a competent player needs, and anything that blocks or misleads (a target that is already
held by something else, a payload grabbed instead of the rock, a waypoint that does not advance, jargon).
Fix the blockers in the smallest correct way (onboarding beat logic, target placement, labels). The
owner's ruling R16: calm harbour opening, the player chooses the first fight. Re-drive the route after the
fixes and report time per beat before/after. Run touched tests and `npm run check:sim` (the recorded
flight is the 47-A Adventure scenario: if it moves because of an intended opening change, re-record and say so).
