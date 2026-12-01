# CX-046: Line Class. Tonnes moved in either door raise one shared rank that unlocks Line techniques

Chunk: F · Wave 4 · Owners: grep `lineClass`, `tonnesMoved`; the Line systems; and the save

## The rule (01 §5)
"Line Class is shared. Tonnes moved in either door count."

## The lead's call
- Line Class runs from 1 to 10. The tonnes moved (towed, swung or thrown, mass × distance in WU-tonnes, normalised)
  needed for each class follow a doubling curve: class 2 at about 30 min of Rigger-style play, class 10 at about 40 h.
- **Each class unlocks a technique, not a stat:**

| Class | Technique |
|---|---|
| 2 | release flick (a tangent bonus on a precise release) |
| 3 | reel-in brake |
| 4 | the Magnet head offerable (CX-029) |
| 5 | swing-boost (pump the swing with timed thrust) |
| 6 | the Coupler offerable |
| 7 | the cable whip (a slack Line snaps like a whip and damages) |
| 8 | the Chain head |
| 9 | a second Line in Adventure |
| 10 | "the hummingbird's halo", a cosmetic orbit ribbon in your colour |

## Build
1. A tonnes-moved counter in the sim (deterministic, both doors), saved.
2. The techniques, each a small, tested Line behaviour gated by class.
3. **The UI:**
   - the class and its progress show on the Line's HUD element as a thin progress line;
   - a level-up is a crossfade line, `Line Class {n}: {technique}` (CX-056 style).

## Targets
| Target | Measure |
|---|---|
| The Rigger persona reaches class 2 in 25-40 min of play | the bot |
| Each technique has a passing test, and is unreachable below its class | `node --test` |

## Don'ts
- No class that only adds stats. The rope never refuses at any class (R12).
