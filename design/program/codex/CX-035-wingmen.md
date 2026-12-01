# CX-035: Wingmen you hire and command. They fly competently, use the Line, and obey one radial

Chunk: D/G · Wave 5 · Owners: the wingman radial (bench `wingman-radial`), the AI doctrines, and the People tab at
stations

## The lead's call
- Hire up to 2 wingmen at a station's People tab. They cost a daily wage, a CX-037 sink.
- Each wingman has a style (a CX-007 persona: Gunner, Bruiser or Rigger) and a hull.
- **Commands** on the radial (hold `Q` / D-pad down → More → Wing, or a direct key):
  - `Cover me`;
  - `Attack my target`;
  - `Grab that` (latch and bring the targeted body);
  - `Hold here`;
  - `Go home`.
- Wingmen are competent: they never crash into you, never steal your Line target, and retreat at 25% hull.
- They level with you: their style deepens every 5 jobs together.

## Build
1. **Wingman AI** on the existing doctrine system with the CX-007 persona logic, honouring commands.
2. **The radial** (exists in the UI): wire the five commands, with keyboard, controller and touch.
3. **`Grab that`:** the wingman uses its own Line on the target and brings it to you. A co-op throw: release on your
   command.
4. **Wages, injury** (a wingman at 0 hull ejects and is collected at the station; never permadeath) and saves.

## Targets
| Target | Measure |
|---|---|
| A wingman follows each command within 1 s, tested per command | the tests |
| 0 collisions with the player in 30 min of bot co-op | the bot |
| `Grab that` delivers the target within 300 WU of the player in ≥ 4 of 5 trials | a sim test |

## Don'ts
- No dialogue trees with wingmen. Radio lines per CX-061.
