# TUNE-2 — heavy hulls never out-accelerate the light starter

Seat: DeepSeek V4.1 Flash (cursor) or ZCode. Small data fix with a test. Commit when green (stage only
your own hunks). RECEIPT.md with RAW output.

After SWARM-TUNE-1 (see its receipt table in .devshots/fleet/runs/SWARM-TUNE-1.devin3.*/RECEIPT.md),
bastion (80 t, accel 138) and warden (150 t, accel 119) accelerate harder than kestrel (18 t, accel 115).
The owner's law: mass decides who moves; a heavy ship hauls. Bring bastion and warden accel below
kestrel's and in mass order (suggested: bastion ~92, warden ~70), keeping their turn values. Find
where these come from (src/core/flight/propulsionCatalog.js / src/systems/ships.js derived stats /
src/data/ships.js) and change the source value, not a test. Add to test/swarm-hull-drive-tuning.test.mjs
an assertion that no hull heavier than kestrel has higher accel than kestrel unless it is listed as a
deliberate exception with a reason (saucer is one). Run that test, test/ship-stats.test.mjs,
test/fb-heavy-hull-drives.test.mjs and `npm run check:sim`.
