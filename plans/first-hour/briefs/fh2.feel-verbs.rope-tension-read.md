# fh2-feel-verbs-rope-tension-read: The rope frays before it parts and names how well you let go

- **Player gets:** A rope near its limit frays into three strands a third of a second before it parts, and the release shows its grade word (RAZOR, CLEAN, GOOD, MESSY) once at the release point.
- **Feel / skill / environment:** Feel: a rope under load. Skill: a master reads the fray and releases at the peak (razor releases rate higher and punch harder). Environment: visible on bright Foundry floor and dark space alike.
- **Design call:** Catalog og.rope-as-diagram. What already exists and stays untouched (read in `masslinePresentation.js`): width swells with load (core and sheath half-widths, with a line-class multiplier), the emissive law `resolveMasslineCableRadiance` brightens core and sheath with load, the load colour ramps cool to warm in vfx.js, and a PARTING state exists. So width and hue are NOT rebuilt (an earlier version of this brief re-specified them and risked the rope's identity, a keep-list verb). This job adds only two things: (1) Fray: when the streamed `load` field (the sim's `tether.strainGlow` / working load already read by `resolveMasslineCableSegmentProfile`) is at or above 0.8, or the `parting` flag is set, draw three strand offsets using the existing `resolveMasslineWebStrandProfile` amplitude law; strands brighten the rope's own base hue and never change it. (2) The release grade word, shown once at the release point via the stencil word path of `impact-chain-table`, text from the existing release rating (`tether:releaseRated` classification). `masslineReleaseArc.js` is live (imported by vfx.js): nothing in it is deleted.
- **Build:**
  1. In `src/render/masslinePresentation.js` add the fray (a pure `resolveMasslineFray(load, parting)` returning strand count and offset) and apply it in the cable draw.
  2. Hook the grade word on `tether:releaseRated`.
  3. Test `test/massline-presentation-tension.test.mjs`: fray only at load 0.8 or parting; strand offsets deterministic; word text by rating.
- **Files:** src/render/masslinePresentation.js, src/render/vfx.js, test/massline-presentation-tension.test.mjs (new). **Lane:** render
- **Deletes:** Nothing.
- **Done means on:** Rope anything and load it to its limit in the first minute. Lands switched on, no flag.
- **Check:** node --test test/massline-presentation-tension.test.mjs; world-stills rope frame judged
- **Budget:** 45
- **Seat:** lane
- **Depends on:** fh2-feel-verbs-impact-chain-table
- **Wave:** 2
