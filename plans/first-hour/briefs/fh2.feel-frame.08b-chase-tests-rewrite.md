# fh2-feel-frame-08b-chase-tests-rewrite: The camera tests assert what the player sees, not the deleted code

- **Player gets:** Nothing visible; the camera's behaviour stays pinned by tests that name the framing it now produces.
- **Feel / skill / environment:** Feel: protects the steady camera (R23). Skill: none. Environment: none.
- **Design call:** Part b of job 08. Seven tests reference the deleted composition. Each is rewritten to assert framing outputs through cameraFraming (focus, zoom, whether the player stays in the central 70%, whether a threat stays inside the safe frame). A case that pinned only the deleted code and no behaviour is deleted, with the new rule written in the test's message.
- **Build:**
  1. For each of the seven files, run it; for every failing or import-broken case decide: behaviour (rewrite to the framing API) or code pin (delete).
  2. Keep the dense-scene legibility cases: they now call the group fit from job 07.
  3. Run test/no-new-off-switches.test.mjs.
- **Files:** test/camera-focus-separation.test.mjs, test/dense-scene-camera-legibility.test.mjs, test/floating-origin-render.test.mjs, test/inf-006-014.test.mjs, test/pb-pic-b-attacker-context.test.mjs, test/pb-pic-d-damage-readability.test.mjs, test/small-medium-shots-composed-frame.test.mjs. **Lane:** render.
- **Deletes:** Test cases that pin deleted code only.
- **Done means on:** The tests run green on the ordinary route code.
- **Check:** node --test on the seven files plus test/cx-019-camera-framing.test.mjs through own-tree.
- **Budget:** 60 minutes. **Seat:** zcode.
- **Depends on:** fh2-feel-frame-08-delete-chase-composition
- **Wave:** 4
