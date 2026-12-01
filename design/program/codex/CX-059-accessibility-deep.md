# CX-059: Accessibility beyond settings: threat cues that don't rely on colour, captions with speakers, one-handed play

Chunk: I · Wave 5 · Owners: the threat telegraphs (CX-015), the radio (CX-061), the input layer, and CX-058's settings

## Build
1. **Colour-independent threats:** every threat cue has a shape or motion signature besides its hue (a red wedge also
   pulses; a charging Lancer also grows its spine glow). The test simulates deuteranopia, protanopia and tritanopia
   (colour-matrix filters on frames) and checks every cue is still distinguishable (a contrast or shape metric).
2. **Captions:** every radio line shows as a caption with its speaker name (the HUD feed), on by default, sized by
   CX-058's text size. Captions show for 2.5 s plus 60 ms per character.
3. **A one-handed scheme:** a preset binding set for mouse-only play (move toward the cursor with RMB held, the Line on
   a side button, powers on the wheel) and a keyboard-only preset (aim with keys, auto-fire toggle).
4. **Hold or toggle** for every held action (boost, reel, cold drift).

## Targets
| Target | Measure |
|---|---|
| Threat cues stay distinguishable under 3 CVD simulations | the frame test |
| 100% of radio lines captioned, with speaker names | the catalog test |
| A mouse-only bot (CX-007 on that preset) clears Swarm round 3 | the bot |

## Don'ts
- No feature that becomes unplayable at 150% text size (CX-055's bench at that size).
