# fh2-feel-frame-11-throw-release-second-point: Throw a rock and the shot follows it into the enemy

- **Player gets:** In Swarm, release a rope or telekinesis throw and the frame becomes you and the flying body until it lands, so you watch the hit you authored.
- **Feel / skill / environment:** Feel: the payoff shot, earned by the player (a perfect release is a hero beat, R10). Skill: aiming the throw is rewarded with the best view of the result. Environment: the room is the weapon and the camera shows it working.
- **Design call:** Advisor call 1, "Camera and cursor (dossier 01)": "Swarm's throw release: the thrown body becomes the frame's second point until impact. This waits for the single camera owner." Call: on release the thrown body with the largest mass x speed (the lead body) is chosen at release and becomes the second point through the Line-tail slot (releaseTailS 0.45 extended). It ends at the first of: the first combat:damage event whose payload.impactorId equals the lead body's id (render subscribes through the existing presentation bus, bus.on('combat:damage', fn, { presentation: true }), the same feed uiRoot uses for hit ticks; src/combat/damage.js line ~775 sets impactorId from the collision presentation), its speed below 40 WU/s, or 1.6 s. If a lock exists the lock stays the second point (the throw is aimed at it by aimPoint) and nothing changes; with no lock the thrown body is the point. Min-hull ceiling from 02 applies. Adventure's existing zoom 0.06-0.14 plus recenter is replaced by this; Swarm gets the same.
- **Build:**
  1. Subscribe to the combat:damage presentation feed named above (the body id from the release record is the key; no sim edit needed). Read the throw release record already emitted for the rope/TK release (telekinesis:cast and the Line release) in presentation; pick the lead body.
  2. Add a throwTail subject to cameraFraming.js using the Line fit; end rules above, with the body id and an impact flag from the presented contact feed.
  3. Delete the Adventure-only release zoom at camera.js (the earned throw-release cue near line 452) and route Adventure through the same tail.
- **Files:** src/render/cameraFraming.js, src/render/camera.js, src/data/cameraFraming.js, test/cx-019-camera-framing.test.mjs. **Lane:** render.
- **Deletes:** The Adventure-only throw-release zoom branch.
- **Done means on:** Every Swarm and Adventure throw.
- **Check:** node --test test/cx-019-camera-framing.test.mjs through own-tree. Render-only, so no sim replay can move; no sim check needed. One clip by the lead at the next play.
- **Budget:** 80 minutes. **Seat:** render lane.
- **Depends on:** fh2-feel-frame-02-lock-two-point-fit, fh2-feel-frame-08-delete-chase-composition
- **Wave:** 3
