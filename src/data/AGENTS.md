# src/data/

Data-driven definitions and stable content ids. Pure data: no runtime reads, randomness or side effects, and no gameplay control flow.

- Saves, missions, manifests and tests use the ids. Don't reuse an id for a different thing; if a saved meaning changes, add a migration.
- Reuse the shared schema and validation helpers rather than adding a parallel format.
- Values in old plans are history. Tune from the current data and how it plays.
- `src/data/PLACE_REGISTRATION.md` covers adding a map-visible place.
