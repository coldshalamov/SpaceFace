# REVIEW-NIGHT-1 — review every performance landing since 2026-11-29 12:00 (READ-ONLY)

Seat: DeepSeek (OpenCode, max reasoning). READ-ONLY: change no tracked file, commit nothing. Write findings with
file:line evidence to your receipt only.

## Why
Since 2026-11-29 noon about 40 commits landed on master from several agents (Claude, Devin, Gemini) under time
pressure. Three regressions were found late by hand: a shader merge that broke New Game (eae3a7f74a, reverted), a
cleanup that broke New Game (a120f5ed53, reverted), and Continue drawing no player ship (fixed in 52a1d0e2af). The
regression gate only exercises the Swarm round-6 seam. Doc 24 F0.1: "nothing unverified is built on."

## Do
1. `git log --since="2026-11-29 12:00" --format="%h %s" master` — every commit touching src/ (skip docs/packets).
2. For each, read the diff against AGENTS.md's engineering facts and doc 23's rules (design/overhaul/23_BACKEND_PROGRAM.md
   "Rules" and "Failure modes"): determinism (sim uses state.rng/state.simTime; check:sim golden), one owner per state,
   saves keep loading, no runtime adaptation to frame time, no per-frame allocation in hot paths, no work for unchanged
   things, nothing a player sees left half-wired, tests that pin behaviour rather than wording.
3. Hunt specifically for: invalidations a cache misses (bind memo b9ca932925, spawn reconcile gate, census changes,
   POPIN-4 stock reserve and wave-stock hold 0d04a12ec9, LOAD-TIME-1 321660ddc6 overlap), races between the loading
   veil and admission (relevant to the intermittent "no-selected-color-draw" New Game failure), Adventure/Continue
   paths a Swarm-only change might affect, shader/vendor patches (MEMORY-3 c3aa217a49…9c8819966d: attribute counts,
   program aliasing), resource leaks on run end / Again / sector change, and the sim-side Swarm wave-stock hold
   (src/systems/survivalRun.js: can a missing release stall a round for 120 s?).
4. Rank findings: (a) bug a player will hit, (b) latent bug, (c) cleanup. For (a)/(b) give the exact scenario.

## Receipt
Per finding: severity, commit, file:line, the scenario, a suggested fix (one or two lines). Say which commits you
read fully and which you skimmed. No findings without file:line.
