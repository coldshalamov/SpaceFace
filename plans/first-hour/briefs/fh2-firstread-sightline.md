# Give the throw a clear sightline under The Pack

`fh2-firstread-sightline` · Risk 2 · 60 minutes · Player value 5/5

## Build

At 1280×720 the chapter panel occupies x396–884 and y114–199. Three real projectiles project near y188–202. The panel also touches the rope prompt. Fix the chapter layout in swarmJuiceHud, where slamChapter and slamSub are drawn. Keep chapter, stars and the one cast question in one short top strip, using the existing round slot while the question speaks. Let the live count remain readable. Reserve this strip through hudAvoidRects and release it when the card clears. Keep the pressure, answer and Kiln channels in their existing priority order. No extra timer.

**Files:** `src/ui/swarmJuiceHud.js`, `src/ui/hudAvoidRects.js`, `src/ui/survivalHud.js`, `test/firstread-sightline.test.mjs` **Lane:** screens

**Depends on:** None

## Done in play

From the real round-start event, see the Wasps' lane, the six warm rocks, the target prompt and the ship at once. Try longer translated copy and a controller hint. Wrap within the reserved area or move the less urgent chapter decoration. Keep every action legible. After the strip leaves, the usual round counter owns the space again.

**Bench** · Give the throw a clear sightline under The Pack · `node --test test/firstread-sightline.test.mjs`
