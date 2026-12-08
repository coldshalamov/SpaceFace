# Z-SHOW-FRAMES-LOOK-1 — judge the show build's first Swarm round from its frames

Seat: zcode. Judge and report only: no edits, no commit. No game boots. No bench runs.
Checklist row: plans/first-hour/README.md, show line (the 08:00 play uses the pin).

Changes: The pinned show build was booted once, and frames were saved every 15-30 s from Launch: .devshots/show-build/r2-15s.png, r2-30s.png, r2-60s.png, r2-90s.png, r2-120s.png, r2-150s.png and r2-180s.png. 15-60 s is the loading card; 90-180 s is Swarm round 1 in the Foundry. Open every frame and judge it as a first-time player:
- Loading card: do its words read as a game, or as developer stage names? Does it look alive while it waits?
- In flight:
  - Can you find your own ship instantly?
  - Do enemies read as threats at a glance?
  - Is the HUD calm, or does it crowd the fight?
  - Is any text illegible, clipped or overlapping?
  - Does the Foundry read as an enclosed factory hall with a floor?
  - Is there one obvious thing to do next?
For each finding, find the source with git grep (never grep -r from the root), so it names a file.

Number: A ranked list of at most 8 findings in RECEIPT.md, each with the frame, what the player sees, why it hurts, the likely file, and the smallest fix. Mark each one "before 08:00" (blocks the show) or "after".

Budget: 20 minutes.

## Files
None. Read only. RECEIPT.md in your run folder is the output.

## Do not touch
Every file. This packet edits nothing.
