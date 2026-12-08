# fh2-feel-frame-13-pointer-and-ring-contrast: The pointer and the gray ring read on any floor

- **Player gets:** The free pointer no longer vanishes in a light shaft or on the tan floor, and the gray object ring is as readable as the red one.
- **Feel / skill / environment:** Feel: crisp ink on any ground (the 0.15 s sweep and the leash stay as they are). Skill: you always know where your aim is. Environment: Foundry shafts and bright decking do not hide the instrument.
- **Design call:** Advisor call 1, "Camera and cursor (dossier 01)": "Pointer travel stays as it is; spend the effort on contrast for the pointer and the gray ring." Call, with no runtime adaptive quality: a fixed two-layer paint for every state, drawn in the same single draw: a dark under-stroke (rgb 8,10,16 at 0.78 alpha, 1.6x the particle size) beneath the bright core and arms, so contrast comes from outline not glow; the gray ring gets the same 2 px dark edge and its fill raised to 0.9 luminance against a dark inner stripe. Red and blue keep their hues. Nothing flips with background luminance.
- **Build:**
  1. In src/render/targetReticle.js add the under-stroke particle layer (same Points draw, extra particles in the same buffer; no new draw call).
  2. In src/render/selectionSigil.js give the object ring the dark edge and lifted gray.
  3. Stills: free pointer in a shaft and on the tan floor, the object ring on the tan floor, before and after pair; open them.
- **Files:** src/render/targetReticle.js, src/render/selectionSigil.js, test/reticle-runs-in-every-hold.test.mjs. **Lane:** render.
- **Deletes:** The faint single-layer gray ring and un-outlined pointer paint.
- **Done means on:** Free pointer and every lock.
- **Check:** node scripts/capture-selection-sigil.mjs and node scripts/engine/world-stills.mjs on the Foundry shaft; open the PNGs. Replays must not move.
- **Budget:** 60 minutes. **Seat:** render lane.
- **Depends on:** fh2-feel-frame-12-sigil-stencil-runes-under-hull
- **Wave:** 1
