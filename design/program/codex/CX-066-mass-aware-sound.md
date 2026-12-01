# CX-066: Mass-aware sound. Heavy things thud, light things ping, the Line creaks, and every power has a signature

Chunk: K · Wave 5 · Owners: the audio engine, the SFX assets, and AUDIO-AUDIT-1's sound table

## The idea
The game is about mass (law 1). Sound should tell you mass before you see it:
- a 40-tonne rock hitting a hull is a low, long thud;
- a Wasp clipping a can is a short, high clank;
- the Line creaks with tension and twangs on release (CX-010);
- a tumbling ship hums with its spin (CX-013).

## Build
1. **Impact synthesis from physics:**
   - every collision event carries the impulse and both masses;
   - the SFX player picks a sample family by material pair (metal-metal, metal-rock, rock-rock, ice);
   - it sets pitch from the reduced mass (heavier is lower, about -12 semitones from 1 to 100 tonnes, log scale);
   - it sets gain from the impulse, capped per AUDIO-AUDIT-1's loudness table.
2. **The Line:** a creak loop whose pitch and gain follow tension; a twang on release whose gain follows the release
   speed; a snap on break.
3. **Power signatures** (5), one recognisable sound each, matched to its look (CX-052):
   - Pull: an inward suck rising in pitch;
   - Shove: three fronts as three thumps;
   - Pin: a bolt's whine and a stake's clank;
   - Bomb: a blink tick that accelerates, then a blast;
   - Plow: an electric grind under arcs.
4. **Voice caps and variation:** AUDIO-AUDIT-1's caps, with ±4% pitch variance on repeats.

## Targets
| Target | Measure |
|---|---|
| In an offline test, impact pitch decreases monotonically with reduced mass across 6 scripted pairs | the test |
| Power signatures are distinguishable: the spectral centroids of the 5 differ pairwise by ≥ 15% | the test |
| In a busy 30-Wasp second, ≤ 24 simultaneous voices | the voice-count test |

## Don'ts
- No new copyrighted samples. Use the existing library or synthesise.
