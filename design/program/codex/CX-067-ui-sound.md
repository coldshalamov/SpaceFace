# CX-067: UI sound. Every press, hover, open and roll has a quiet, consistent sound family

Chunk: K/I · Wave 5 · Owners: the UI (deckplate), the audio engine, and AUDIO-AUDIT-1's UI loudness target
(about -20 LUFS)

## The lead's call
One family, "machined": soft mechanical clicks and slides, no beeps, no chimes, matching the HUD's new finish (bevels,
outdented keycaps).

| Event | Sound |
|---|---|
| hover or focus move | a very soft tick (≤ -30 LUFS short-term), rate-limited to 12/s |
| press | a key click with a depress body |
| confirm | the click plus a short mechanical latch |
| back | a lighter release |
| tab or slide | a short slide |
| number roll (credits, scrap) | a fine ratchet ticking with the roll, capped at 20 ticks |
| error or refusal | a dull double knock, never a buzzer |

## Build
1. A UI sound module bound to the deckplate's interaction events (one place, never per-screen code).
2. Assets from the existing library, or synthesised (filtered noise bursts plus short tonal clicks). Normalise to the
   UI target.
3. A separate UI slider (CX-058). Honour the OS's reduce-motion? No: sound is separate; honour the UI volume.

## Targets
| Target | Measure |
|---|---|
| 100% of interactive controls on the show-route screens emit their family's sound | the bench walk with audio-event logging |
| UI sounds stay within ±3 LU of target | the offline loudness test |

## Don'ts
- No chimes, no musical stingers in menus (stingers are CX-065's, for game events).
