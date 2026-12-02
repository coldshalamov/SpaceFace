# SWARM-15-LOOK-1 — fresh eyes on Swarm's first 15 minutes, as a developer in tonight's audience would see it

Seat: Gemini Neon (neon2). The owner plays Swarm first, live, this evening. The freeze is this afternoon. This is the
plan's J2 fresh-eyes pass, done early enough that what it finds can still be fixed.

## Do
1. **Play it through the lock**, in short turns: title (attract) → Swarm door (the three-ship ring) → rounds 1–5 in
   Madame Kiln's Foundry (the boss through the gate at round 5) → die or cash out → Again.
   - Use `scripts/probe-owner-baseline.mjs --capture=swarm --rounds=5 --max-min=10` and a soak for Again
     (`scripts/soak-runloop.mjs --route=swarm --runs=2`).
   - Try the Mule (`--hull=`) for one run: ram, tumble, pile-ups.
2. **Watch frame sequences, not stills.** Write down everything a sharp developer would notice in the first 15 minutes:
   - a stutter;
   - anything late or popping in;
   - a readability problem (HUD, toasts, labels);
   - a fight that is confusing or dull;
   - an effect that looks cheap;
   - the boss's entrance and death;
   - the Again path;
   - whether it is clear what to do.

   Rank them by how much they would hurt the show.
3. **Fix only what is small, safe and presentation-level**, with a focused test where possible: copy, a HUD placement, an
   effect's timing or scale, a toast. Keep out of:
   - the launch path (LOAD-3, Neon 1, is working there);
   - physics and the floor law;
   - SHIP-TRIAD data;
   - the hazard owner.

   Everything else goes in the report as a ranked list for the lead.
4. **Write** `.devshots/director/marathon/SWARM-15-LOOK-1.REPORT.md` AS YOU GO: the ranked list (frame paths, what is
   wrong, how bad 1–3, likely owner) and what you fixed (commits).

## Rules
- Shared checkout. Commit by exact paths; never stash, reset, amend or rebase.
- Playable 23/23 after any fix (`node scripts/fleet/game-lock.mjs run -- node scripts/check-game-playable.mjs`).
- Lock turns ≤ ~10 min. Never write the word "demo".


## Continuation (2026-12-01T11:43:38.459Z)
A previous attempt on this seat was cut by a usage limit before it wrote its receipt. Read `git log --oneline -15` and `git diff` for its committed and uncommitted work, keep what is correct, and finish the packet.
