# Simulation schedule

`schedule.js` declares system order, clocks, modes, factories and aliases in
`SYSTEM_DECLARATIONS`. [Runtime](../runtime/AGENTS.md) binds them, keeping the schedule import-free.

`killcamTape.js` records poses on the table clock. `sector/embodiment.js` proposes
records with IDs matching `worldRecords.stableRecordId`. Systems handle spawning.
