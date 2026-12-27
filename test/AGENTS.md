# Focused tests

[Focused runs](../AGENTS.md) isolate module loads from unrelated tracked edits.
Direct file reads still see the working tree.

Consider seeded scenarios with real events and simulation time. For connected Three.js
objects, comparing IDs avoids printing a whole scene on failure and exhausting memory.
Replay fixtures come from their recorder.
