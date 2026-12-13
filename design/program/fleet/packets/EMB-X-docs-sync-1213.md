# EMB-X-docs-sync-1213 · The system pages say what the game does after today's changes

Budget: 60 minutes
Changes: docs/systems/massline.md, docs/systems/input.md, docs/systems/swarm-arenas.md, docs/systems/swarm.md, docs/systems/flight.md,
docs/systems/camera.md (only these pages; edit only the paragraphs today's changes made wrong)
Number: no sentence in these six pages contradicts the facts listed below

## Facts that changed on 12-13 (read the commits named for detail; the code is the truth, not older docs)

1. F only attaches and detaches the line, with a small push when it lets go. There is no throw on F and no hold-F reel (owner
   ruling 12-13; design/overhaul/00_RULINGS.md; commits 766443bdeb1 and the [fix:rope-ruling] / masslineThrow cleanup commits).
2. The mouse aims the guns and never steers the hull; A/D turn the ship, W/S thrust (owner ruling 12-11, 00_RULINGS.md).
3. The flight HUD's m/s speed dial is gone; its seat holds the Line Ratchet (04d26486d55, d7b84deb808, 346078bde7d, 1dc7682764e).
   The radar dial is retired; one flight minimap serves every device (f6f38a6ddb3).
4. Swarm's four retired rooms (Cinder Sluice, Storm Lattice, Asteroid Mill, the Hive) left the code (7f9e528e3b0).
5. Continue restores a towed rock as its own shards; a broken boulder stays broken (ce7757b3d56, b1a84d5ff9a).
6. The title is two doors: Swarm, and Adventure (which offers Continue when a save exists) (b660fca0e56, 2aee8169285).

## Build

1. For each page, `git grep -n` it for the old facts (speed dial, throw on F, hold F to reel, mouse steering, the four rooms,
   radar) and fix only those sentences, in the page's own plain style. Keep each page's structure.
2. Commit by path: `git commit -m "<msg> [emb:docs-sync-1213]" -- <the pages>`.

## Do not touch

Any file outside docs/systems/. Do not add new pages, plans or history sections.
