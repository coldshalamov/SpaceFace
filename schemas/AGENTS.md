# schemas/

JSON Schema for combat documents (actions, attachments, profiles, traces, damage packets, statuses,
subsystems). Combat owner reference: `docs/systems/combat.md`.

- These describe payloads; they do not run the sim.
- A schema change that alters a serialized field touches the save or combat owner and its focused
  check. Widening a packet the kernel already hashes changes what it hashes.
