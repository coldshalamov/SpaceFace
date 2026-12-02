# CX-159: The crowd and the house lights. The Pit feels like a show through light in the room, never through HUD

**Director's note · 2026-12-02:** the house lights are a dial on CX-181’s stored light (layer A). Do not build a second light rig for them.

Chunk: C/H · Wave 5 (after CX-026, CX-068, CX-105) · Owners: the arena sets, Kiln's booth (CX-068), the moment recogniser
(CX-105), and CX-118's lights

## The creative call (the protocol)
1. **Contextualize.** Swarm is "Kiln's Pit, where the Reach watches its debts get paid" (CX-108). Today the arena feels
   empty of an audience. A crowd usually means HUD cheers or sprite people, both cheap.
2. **Diverge.**
   - (A) cheering audio;
   - (B) spectator windows along the walls;
   - (C) floodlights that track you;
   - (D) a scoreboard screen in the arena;
   - (E) camera flashes from the stands.
3. **Cross-pollinate.**
   - B+E: dark gallery windows that burst into camera flashes when you do something extraordinary.
   - C+D: the house lights dim and a single follow-spot finds you when a boss enters.
4. **Amplify.** **The room applauds in light.** A signature moment (CX-105) triggers a ripple of flashes along the
   galleries, travelling from the nearest window outward. The bigger the moment (by its metrics), the longer the ripple.
   It is the only applause, and the player feels it without reading anything.
5. **Anchor.** Wrestling and boxing arenas: the crowd is darkness and camera flashes. And Rocket League's goal
   explosions: the arena reacts to you.

## Build
1. **Galleries:** a band of dark glass windows high on each arena's walls, from kit parts, with silhouettes as one dark
   instanced plane per window. A dim warm interior light per window, at 10%.
2. **Flash ripples:**
   - on `moment:recognized`, windows flash white (2 frames, a small light-pool burst, CX-052's pool) in a ripple from
     the window nearest the moment;
   - the ripple's length is 5 windows (a small moment) to the whole arena (a boss by the room, CX-105 #20);
   - honour reduce-motion: a single soft brighten instead.
3. **Boss entrance:** the house lights dim 40% over 1 s, a follow-spot (one shadowed spot) finds the boss for 2 s, then
   the lights return. It coincides with the boss arrival line (COPY).
4. **Run Over:** the gallery lights fade to 0 over 2 s while the summary appears.
5. **Kiln's booth** (CX-068) is the brightest window. Her silhouette leans forward on big moments (a 2-frame pose
   swap).
6. **Sound:** a distant muffled crowd swell (an existing ambience sample, ≤ -24 LUFS) with the ripple. No cheering
   words.

## Targets
| Target | Measure |
|---|---|
| The ripple triggers on each CX-105 moment within 1 frame | a test |
| The galleries' cost is ≤ 0.3 ms GPU at Low | the GPU timer |
| A filmstrip of a signature moment with the ripple | the frames |

## Don'ts
- No sprite people, no HUD cheers, no text, and no full-screen flash (the flashes are in the windows only).
