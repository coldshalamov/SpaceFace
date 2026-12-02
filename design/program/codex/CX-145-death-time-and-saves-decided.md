# CX-145: Death, time and saves in Adventure, decided. The rules Codex must not invent (affects CX-034, CX-037, CX-041, CX-073, CX-099)

Chunk: E/F · Wave 3 · Owners: the Adventure death and respawn path, the world clock for in-game time, and the save
system

## Death in Adventure (the owner: "forcing your to respawn"; failure mutates, never a fail screen)
1. The hull is destroyed with the kill effect (CX-135). Fade to the station screen in 1.5 s, never a black "game
   over".
2. **Respawn:** docked at the last station you docked at, in your current hull, repaired.
3. **Cost:** an insurance fee of 5% of the hull's price (CX-122), shown once on the station screen as
   `Insurance: {fee} cr. The hull was replaced.` (COPY). If you cannot pay, the fee becomes debt on your ticket (CX-108),
   never a lockout.
4. **Cargo:** what you carried floats at the death site for 30 in-game minutes as towable bodies, marked on the chart
   (CX-133 wreck glyph).
5. **Active job:** it mutates per its kind (CX-099). It is never failed outright unless its timer ran out.
6. **Kept:** XP, Line Class, skills and catalogue unlocks are never lost.

## In-game time
- **1 in-game hour = 5 real minutes** of Adventure play.
- Time pauses while docked in menus and while paused. It runs in flight and while docked on the station screen
  (traders feel time).
- **What it drives:**
  - market events: 2-6 h, so 10-30 real minutes;
  - raid warnings: 2 h, so 10 minutes;
  - asteroid restoration: 1 block per 20 in-game minutes, so 100 s;
  - wingman wages per day: 24 h, so 2 real hours;
  - the death cargo window: 30 in-game minutes, so 2.5 real minutes.
- **The HUD** never shows a clock. The chart shows `Day {n}` small, in the corner.

## Saves
- **Autosave** on dock, undock, job complete, ticket payment, purchases over 5,000 cr, and every 5 real minutes in
  flight (in a calm second: no hostile within 1,000 WU).
- **3 manual slots** plus the autosave ring (the last 3, CX-009). `Continue` loads the newest.
- **Never save** during combat (hostiles within 1,000 WU), mid-dock, or in a raid.
- **The shape** is versioned, with migrations (CX-073).

## Targets
Tests for each rule:
- respawn at the last dock;
- the fee, and the fee as debt;
- cargo floating and expiring;
- the job mutating;
- the clock rates;
- autosave triggers, and no save in combat.

The route bot dies once on purpose and completes the job anyway.
