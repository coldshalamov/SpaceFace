# fh2-feel-frame-35-box-entry-release-beat: Slow time has a draw-in and a snap, so you feel it begin and pay off

- **Player gets:** Press right mouse: the box corners stencil in over 80 ms as the colour drains. Release: the box collapses 120 ms onto the bodies it caught as colour floods back and the throw leaves your hand.
- **Feel / skill / environment:** Feel: a breath in and a release, the payoff of a planned throw. Skill: the collapse shows exactly what was caught, so a bad box is learned from. Environment: caught bodies flash their brackets as they launch.
- **Design call:** The sibling jobs give the audio (fh2-feel-verbs-tk-cast-sound), the colour cut-out and the spray edges, but no visual entry or release beat. Call: entry: corner brackets scale from 1.6x to 1.0x and alpha 0 to 1 over 80 ms (ease-out). Release: brackets and edges lerp to the caught bodies' own brackets over 120 ms (ease-in), then the box vanishes; a body-bracket flash at 1.3x for 60 ms marks each caught body. Both are driven from the existing phase value state.player.telekinesis.phase (aim to release) and run on real time, since slow time stretches sim time.
- **Build:**
  1. In src/render/telekinesisVfx.js add the entry and release scalars to the box uniforms (no allocation).
  2. Tests: entry reaches 1.0 at 80 ms; release at 120 ms hides the box; zero caught bodies collapses to the pointer.
  3. Stills mid-entry and mid-release from node scripts/engine/world-stills.mjs, opened by eye.
- **Files:** src/render/telekinesisVfx.js, test/telekinesis-vfx.test.mjs. **Lane:** render.
- **Deletes:** The box's hard pop-on and pop-off.
- **Done means on:** Every telekinesis hold and release.
- **Check:** node --test test/telekinesis-vfx.test.mjs through own-tree; stills opened by eye. Render-only.
- **Budget:** 50 minutes. **Seat:** lane.
- **Depends on:** fh2-feel-verbs-tk-box-spray-edges
- **Wave:** 3
