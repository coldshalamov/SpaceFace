## Summary

Deterministic Adventure simulation dormancy and reconstruction, built on the existing activity scheduler and world activity authority.

- [ ] S1: opt-in deterministic per-system work counters and baseline table
- [ ] S2: system scope contract and tests
- [ ] S3: dormancy, bounded reconstruction, and persisted progress
- [ ] S4: convert up to six eligible systems in measured work order
- [ ] S5: exact equivalence and save/reload coverage for every conversion
- [ ] S6: matched counters and full acceptance suite

## What the player feels

Pending implementation and verification.

## S1 counter table (before)

Pending the 7200-tick Adventure route, any existing multi-sector route, busy/empty sector measurements, and Swarm baseline.

## Scope decisions

Pending code audit. Undeclared systems remain global. The existing scheduler remains the only scheduler.

## Conversions (each: closed-form or catch-up, U, equivalence result)

Pending baseline selection. Catch-up U is 10% of each system's S1 median per-tick work in its busiest sector.

## S6 counters (after)

Pending matched measurements. Targets: at least 40% less busy Adventure work; no tick exceeds U; Swarm work unchanged.

## Tests and commands run (with output summaries)

Pending. Required: npm ci; check:sim on master and branch; check:sim:long; Swarm causality; source import/syntax checks; all new dormancy tests and existing activity, scheduler, save, and dormant tests.

## check:sim (master vs branch)

Baseline master: 7e6ff3e57efc596f02a633e0ce0fc6079825c501. Baseline hash pending.
Golden changes require the owner's stated timing-change and equivalence conditions.

## Not converted

Pending candidate audit and test results.

## Not verified (real frame pacing: no GPU)

Real frame pacing is unverified. Shared VM wall-clock timings are not performance evidence.

## Follow-ups

Pending results.
