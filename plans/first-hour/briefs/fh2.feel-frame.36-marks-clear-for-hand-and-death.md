# fh2-feel-frame-36-marks-clear-for-hand-and-death: Cards and the Run Over screen never open over a circle and a gunsight

- **Player gets:** When the hand of 3 opens or you die, the red circle, pointer glyph and lead glyph fade out in 0.2 s and the shot holds still; at the next round start they return clean, with no lock carried over.
- **Feel / skill / environment:** Feel: clean transitions; the cards are the whole picture. Skill: none. Environment: the world pauses visually behind the cards.
- **Design call:** Call: the sigil, free pointer and lead glyph (one batch after 21) take a presentation-only hide flag from a single read: the hand-open flag that the hand-of-3 deal publishes (fh2-feel-swarm-curve-04) and the player-dead state; both fade over 0.2 s and are not a setting. The camera side is job 10's death and rest kinds; this job adds no camera code. A lock does not survive the hand: the sim already clears targetId on round change; the test pins it.
- **Build:**
  1. In src/render/targetReticle.js and src/render/selectionSigil.js multiply alpha by a shared fade scalar from one small function marksVisibility(state) in src/render/frameMarks.js (new, pure).
  2. Tests: hand open fades marks; death fades marks; round start restores them.
- **Files:** src/render/frameMarks.js (new), src/render/targetReticle.js, src/render/selectionSigil.js, test/frame-marks-visibility.test.mjs (new). **Lane:** render.
- **Deletes:** Nothing.
- **Done means on:** Every hand and every death on the ordinary route.
- **Check:** node --test test/frame-marks-visibility.test.mjs through own-tree. Render-only.
- **Budget:** 45 minutes. **Seat:** lane.
- **Depends on:** fh2-feel-frame-14-hard-lead-glyph, fh2-feel-frame-10-camera-request-queue, fh2-feel-swarm-curve-04
- **Wave:** 4
