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
- **Lead amendment (12-09, verified at HEAD — overrides signals/batch/dep lines above):**
  1. **Seat: deepseek 3D route** (`opencode run -m opencode/deepseek-v4.1-flash-free`, iterate against stills: draft hand open + death states show no sigil/pointer/lead glyph, round start clean return).
  2. **Real signals (no curve-04 flag exists):** hand-open = `state.run.phase==='draft'` (`runSession.js:218`, pilotCards.js:665); death = player dead / run ended (`player.alive===false`, runSession.js:417). `marksVisibility(state)` stays the pure predicate on those; the 0.2s fade needs a stateful scalar advanced by dt (wallDt pattern targetReticle.js:376,383) owned in frameMarks.js — pure predicate + fade state together, not predicate alone.
  3. **Draw sites today (no verbMarks batch — job 21 unbuilt, premise dropped):** sigil in selectionSigil.js, lead glyph + pointer call in targetReticle.js (:563 calls pointer.draw in freePointer.js) — add `src/render/freePointer.js` to Files, fade via its existing ptrA path. Sigil particles use uGain (:331,528) but setSubject resets it to 1.0 every call (:821) and ink-pool shader ignores uGain — needs a NEW persistent fade uniform honoured by BOTH sigil shaders, not uGain multiplication.
  4. **Dependencies:** drop frame-10 (camera request queue unbuilt; this job adds no camera code — consistent). Frame-14 glyph exists at HEAD. Curve-04 delta unbuilt but base hand/draft phase exists — do not wait for it.
  5. **Lock-carry claim softened:** sim clears targetId on entity recycle with hostile hand-off to a new lock (coreSystem.js:124-136); round-change clearing is unverified — your test pins actual round-start behaviour (marks return clean, whatever lock state sim holds) rather than asserting the brief's claim.
- **Budget:** 45 minutes. **Seat:** deepseek (amended).
- **Depends on:** fh2-feel-frame-14-hard-lead-glyph, fh2-feel-frame-10-camera-request-queue, fh2-feel-swarm-curve-04
- **Wave:** 4
