# fh2-engine-render-pace-assist-look: Pace assist has a look and a sound

- **Player gets:** When the world eases down you see the screen edges cool slightly and hear the existing slow-time low-pass, so it reads as intent.
- **Feel / skill / environment:** Feel: deliberate. Skill: it clears as you thin the crowd. Environment: none.
- **Design call:**
- Render half of `pace-assist`: reuse the TK slow-time edge tint and audio low-pass at strength `0.5 * paceAssist`. No new effect, no new shader.
- **Build:**
1. Read `state.paceAssist` in the frame path and drive the existing slow-time tint and low-pass hooks.
2. Stills of a fight frame at paceAssist 0 and 1; open both.
- **Files:** src/render/camera.js, src/render/feel.js, test/pace-assist-look.test.mjs (new). **Lane:** render
- **Deletes:** None.
- **Done means on:** Always.
- **Check:** `node --test test/pace-assist-look.test.mjs`; two stills opened by eye.
- **Budget:** 45 minutes. **Seat:** lane
- **Depends on:** fh2-engine-render-pace-assist
- **Wave:** 3
