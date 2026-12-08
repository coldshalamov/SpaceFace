# fh2-feel-frame-15-rope-prompt-in-sigil: The circle is the rope prompt: F glyph, dashed rim past reach

- **Player gets:** The selected body carries its own rope hint: a small stencilled F on the circle when you can rope it, a dashed rim when it is out of reach, with no separate diamond or pill.
- **Feel / skill / environment:** Feel: one mark, one target (dossier 01 decision 8B). Skill: new players see what F will do; masters ignore it. Environment: reach is shown in the world where it applies.
- **Design call:** Advisor call 1, "Camera and cursor (dossier 01)": "Rope targets the selection; no diamond or pill while locked." Call: the sigil shows (a) a stencilled F glyph at its 6 o'clock edge when the Line can latch the selection; (b) the rim turns dashed (10 dashes) when the selection is past reach, while the existing TOO FAR - FLY CLOSER word stays in the screens text. It reads the Line acquisition verdict already in state (masslineAcquisition) and never invents a new refusal. The verb word on the glyph is F only; the word Rope lives in text (job 18).
- **Build:**
  1. Add the F glyph and dashed-rim terms to the sigil shader and a verdict uniform set once per frame in selectionSigil.js.
  2. Read the masslineAcquisition reach verdict through a small pure helper exported read-only from src/ui/line/model.js (no new state).
  3. Still check both states.
- **Files:** src/render/selectionSigil.js, src/render/targetReticle.js, test/selection-circle-follows-frame.test.mjs, test/selection-sigil-reach.test.mjs. **Lane:** render.
- **Deletes:** Nothing here; job 18 deletes the diamond and pill.
- **Done means on:** Every lock, in range or out.
- **Check:** node scripts/capture-selection-sigil.mjs stills in and out of reach; node --test test/selection-circle-follows-frame.test.mjs, test/selection-sigil-reach.test.mjs through own-tree. Replays must not move.
- **Budget:** 60 minutes. **Seat:** render lane.
- **Depends on:** fh2-feel-frame-14-hard-lead-glyph
- **Wave:** 2
