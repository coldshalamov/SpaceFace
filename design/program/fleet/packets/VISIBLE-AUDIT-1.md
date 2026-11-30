# VISIBLE-AUDIT-1 — why are near, solid things not drawn? (READ-ONLY investigation)

Seat: Ember (muse). READ-ONLY: change no tracked file, commit nothing, do not start the game. Write findings to your
receipt only, with file:line evidence.

## Why
The owner's top complaint after hitches: **objects that should be on screen are invisible or pop in late.** The
pinned gate (`npm run check:backend`, round-6 Swarm fight, 21 ships) measures it. Latest two captures
(`.devshots/perf/check-backend-20261130-075253/` and `.devshots/perf/check-backend-20261130-075906/`, files
`summary.txt`, `report.json`, `raw.ndjson`) report per fight:
- `censusMax.solidUndrawn600` 13–16 — solid bodies within 600 world units of the player that were not drawn;
- `residency.visibleUnreadyDraws` ~280–300 and `refusedDraws` ~300, by reason `compile` ~217, `submit` ~81 — draws
  the residency gate refused because the program was not compiled / the submit was not proven;
- `bodies.late` 2 (stowaway Wasps, `pl61Stowaway`), "1 never drew real".

## Do
1. Find where each of those numbers is computed (scripts/check-backend*.mjs and the in-game probes it reads; grep
   `solidUndrawn600`, `refusedDraws`, `visibleUnready`, `refusedByReason`). State exactly what each counts.
2. Trace the refusal path in the renderer: which function refuses a draw for `compile` and for `submit`, what makes a
   draw "ready", who is supposed to make it ready before the object is on screen, and why that does not happen for
   these objects. Name the owners (functions/modules) and the order of events for one refused object, with file:line.
3. Classify the 13–16 undrawn solids: which entity kinds (ships, rocks, freight, wrecks, props) and why each kind is
   undrawn (not admitted yet, program not linked, culled by a radius, LOD stand-in, pooled chunk dormant, etc.).
   Use the capture data; if the data cannot tell, say what probe field would.
4. List every separate system that decides "may this object draw now" (residency gates, admission queues, opening
   gates, pool promotion, LOD swaps, spatial streaming radius). For each: file, what it owns, and whether it
   overlaps another. The owner suspects several competing systems where one would do.
5. Propose the smallest correct fix that makes "near and solid ⇒ drawn, every frame" true, ranked: (a) what a
   current A-list engine does for this (prepare everything a level can show before play — a run content manifest —
   and never refuse a draw at play time), (b) a shorter-term fix (e.g. widen the preparation radius, prewarm by
   roster + stowaways + drops), with the exact seams to change.

## Receipt
Per finding: file:line, what it shows, confidence. Then the ranked fix proposal. No finding without file:line.
