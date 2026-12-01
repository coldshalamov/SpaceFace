# CX-097: Lanes are fun to fly. Drafting, lane boost, and choosing your line through the field

Chunk: D · Wave 4 · Owners: travel lanes (`src/systems/travelLanes.js`), the flight model, and CX-031's road cast

## The lead's call
- **Lane boost:** inside a lane's beam, your top speed rises by 60%, and the lane's edges hum. Leaving the lane drops
  the boost over 1 s.
- **Drafting:** fly within 120 WU behind a hauler in the lane and gain +20% more. The hauler's crew may complain on
  radio (CX-061).
- **Shortcuts:** some lanes bend around fields. A skilled pilot cuts through the field (rocks, risk) to save time. The
  route bot's time and risk are measurable.
- **Lane breaks:** a pirate ambush can cut a lane (the beam flickers off in a section), forcing open flight. This is a
  physical event, set up by CX-031's cast.

## Build
1. Lane boost and drafting in the flight model (sim). Re-record the golden with a reason.
2. The look: lane beams as thin light rails with a travelling pulse (no rings), and a draft wake visible behind
   haulers.
3. Shortcut geometry on 2 first-hour lanes. Lane breaks as an encounter type.

## Targets
| Target | Measure |
|---|---|
| A lane leg with boost and draft takes ≤ 60% of its unboosted time | a sim test |
| A shortcut saves ≥ 25% for an expert bot and costs hull for a novice | the bot |
| `check:sim` re-recorded with the reason in the commit | the commit |

## Don'ts
- Never make lane travel long to pad play time.
