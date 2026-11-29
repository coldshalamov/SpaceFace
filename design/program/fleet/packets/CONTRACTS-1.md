# CONTRACTS-1 — the three contracts as code (doc 23 row R12; spec in doc 22)

Seat: strongest available. New files under src/contracts/ (or src/core/presentedWorld*.js) + tests + fixtures. No
behaviour change in this packet. Stage only your files; receipt.

- C1 Presented World Table: typed-array layout (id, generation, kind, archetype, x, z, heading, roll, vx, vz, scale,
  state flags, owner/faction, ageS), a builder that fills it once per rendered frame from today's fence/pose table +
  WorldFrame, and a read API. Adapter from today's data so consumers can migrate one at a time.
- C2 Fact stream: ordered, deduplicated facts per presented tick {type, tick, id, generation, payload}; adapter from
  today's bus events (kill dedupe rule: lifecycle + id + occupantGeneration + emit simTime).
- C3 Run content manifest: the archetypes, materials, textures, programs and effect definitions a run can show,
  derived from the wave plan / sector plan; a completeness check against the wave plan.
Tests: fixtures round-trip; builder cost <= 0.3 ms at 60 entities; manifest completeness for Swarm R1-R20.
