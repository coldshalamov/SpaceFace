<!-- FENCED REFERENCE: not canon -->
> **Fenced reference.** Per [RECONCILIATION_STATUS_2026-07-27.md](RECONCILIATION_STATUS_2026-07-27.md) this recovery-branch draft is retained for provenance only; committed canon and [design/overhaul/00_RULINGS.md](../../design/overhaul/00_RULINGS.md) outrank it.

# Station Sheet — Gate 3

```yaml
id: station_gate_3
name: Gate 3
type: Concord customs checkpoint (gate station)
sector: Tethys Junction (settled 2026-11-27 by the build: `src/data/gateThree.js` `sectorId: 'sector_tethys_junction')
faction: faction_scn
the_tell: |
  Seventeen years of REG 44-C second fines, one per line, same hand. The
  only break in the column is the waiver Dree files in B6 — the first entry
  in seventeen years with no fine attached.
what_it_is: |
  A customs gate. Scanner housing, processing booth, the booth where Hale
  initials legally required entries and does not look in the hold. Gate 3
  is one of the four forwarding stations on Vale's comms relay — the popup
  at B3 routes through it. Gate 3 is where the REF/REG distinction is
  enforced daily: REG 44-C for customs (Hale's fines, the seals, the
  Logistics License), REF 44-C for everything else (the case files, the
  authorizations, the things that pass through without inspection because
  the code says they're not cargo).
what_the_player_does_here: |
  Passes through customs. Gets fined (REG 44-C, second fine, standard). If
  the player opens station records, sees the administrator field and the
  unbroken fine column. In B6, if Dree is on shift, gets waved through —
  the waiver, the anomaly, the one mercy in the game that costs the person
  who gives it.
what_it_hides: |
  The fine column's seventeen-year unbroken run is the gate's real product.
  Every fine was correct. Every fine was legally required. The column
  balances. The column has balanced every cycle since Hale started. The
  column is the procedure, and the procedure is correct, and the procedure
  is why the air is gone, because the procedure does not look in the hold.
graffiti:
  - "THE LOG REMEMBERS WHAT THE EYE SKIPPED."
  - "HALE INITIALED BOTH. GATE 3. YEAR 7. THE SECOND ENTRY IS FILED UNDER REG 44-C. GO LOOK."
canon_refs:
  - ../CREATIVE-DIRECTION.md  # §4 Hale, Dree; R2 REF/REG
  - ../story/CONTEMPORARY-HISTORY.md  # §5
  - characters/hale.md
  - characters/dree.md
  - ../production/ART-PROMPTS.md  # §5 places
appears_in_chapters: [B3, B4, B6]
```

## Notes

- Gate 3 is where the REF/REG distinction (R2) is visible to the player who reads columns. The
  two codes sit next to each other on the same apparatus. The game never explains them.
- Hale has never failed to initial a legally required entry. That is his virtue and that is the
  machine. The two things are the same thing.
- Dree's waiver is the only irregularity in seventeen years of correct filings. The irregularity
  is the mercy. The mercy costs Dree her promotion track. The cost is filed as JUDGMENT: DEFERRED.
