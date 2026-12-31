# Camera

### CAM-01 How far away is it in Swarm?

**Decision.** Height above the play plane, by what is happening:

| Moment | Height |
|---|---|
| Rest | 160 |
| A living hostile within 260 | at least 200, and no more for a crowd |
| Something on the Rope | up to 240 |
| Three or more aboard | only as far as the ball needs: about 250 for three, 290 for eight, 300 at most |
| More than ten aboard | up to 330 |
| From letting go until 0.4 s after the burst | up to 300 |
| A whole boss fight | up to 300 |

At 200 you see 166 to each side, 112 up and 86 down. At 160: 133, 90 and 68. The simulation uses fixed distances and never reads the camera.

**Why.** Close enough to feel weight, open enough to see the next target.

**Check.** The four-fight strip at 320 pixels wide (row GATE-FRAME-AT-320).

**Now.** Close framing landed in `e5f11de254`. Verify the actual pilot and warning sizes at rest and in a pack on the next route pass.

**Picture.** Yes: P1

### CAM-02 How does it frame a swing?

**Decision.** Frame you and the ball as a pair for the whole lap. Size the view by Rope length plus the farthest wreck, never by where the ball is in its lap. Slide the frame down a little while something is on the Rope: about 15 at 240 and 20 at 300 (start), eased over 0.6 s. No breathing.

**Why.** The bottom of the picture is short. Without the slide the ball leaves it once a lap.

**Check.** Watch a 20-second swing at double speed. The frame drifts. It never pumps.

**Now.** The camera change landed in `e5f11de254`. Whole-lap readability with a growing haul still needs to be seen.

**Picture.** Yes: P2

### CAM-03 How does it frame a throw?

**Decision.** On F, drop the slide and hold the real pilot and the real lump in one picture until 0.4 s after the burst. No prediction, no lead, no chase. Open over 0.35 s, settle back over 1.2 s (start). Catching the lump or losing it ends the shot. The time limit counts simulation ticks, not seconds. Shards may leave the picture; the burst may not.

**Why.** A burst off the edge is the best moment in the game, wasted.

**Check.** Five throws: left, right, up, down, diagonal. None touches the edge.

**Now.** Built in `src/render/cameraFraming.js`, and awaiting the owner's flight with two other times than the decision: it opens over 0.24 s and settles back over 1.05 s.

**Picture.** Yes: P3

### CAM-04 What tilt and lens?

**Decision.** 74 degrees down, 50 degree lens, fixed heading. Judge it once on the first real ball of eight. If the ball reads flat, 68 degrees is the one alternative to try.

**Why.** A heap needs a little height to look like a heap.

**Check.** A still of eight aboard. Can you see that some sit on others?

**Now.** Built — `src/render/tabletopPolicy.js`.

**Picture.** Yes: P2

### CAM-05 Who may move it?

**Decision.** Only the player, or the table in CAM-01. Your own zoom and view always win. No flyby, no zoom on a boss's name, no orbit on a kill. A lock never steers it. It holds still for 1.2 s when you die.

**Why.** The ship stays in your hands in every frame.

**Check.** Turn the wheel mid-throw. It obeys.

**Now.** Partly — one owner of the frame is live (owner ruling R23). Row PLAY-BOSS-FRAME open.

**Picture.** No

### CAM-06 What is the view behind the ship for?

**Decision.** One wheel, one continuous move from map-high to over the shoulder: 45 back, 18 up, aimed 21 ahead, 450 ms, reversible. The game never switches for you. Above is for crowds and routes. Behind is for chases, threading and height. The Pit never needs it. Some Adventure jobs are plainly easier in it, and no text says so.

**Why.** Two ways to read one place, and the player picks.

**Check.** Hold a mark while aiming somewhere else, switch halfway under a beam and reverse the move. Keep both the pointer and selected ship. A change of projection can move the target on screen. It must never steal aim, turn the hull, release a tow or snap the ship to a lane. In Adventure follow [WORLD-09](world.md) for height.

**Now.** Partly — wheel to chase landed (CAM-WHEEL-TO-CHASE). Row PLAY-CHASE-SIGHT open.

**Picture.** Yes: P19

### CAM-07 What may stand in front of it?

**Decision.** Nothing. In a Swarm room no solid stands above 120 (start). The lens sits about 154 up at rest. Cranes and signs move to the walls. The house ball's chain fades above 100.

**Why.** A crane across the glass at the wrong second is a death the player did not earn.

**Check.** Fly the room's edge once at 160.

**Now.** Not built — row FX-HALL-UNDER-THE-LENS open.

**Picture.** No

### CAM-08 Does it shake?

**Decision.** Never. No shake, kick, punch or tilt on any beat. The struck thing moves. The picture does not. Delete the 0.18 hero kick and its slider.

**Why.** You aim with this picture.

**Check.** A wall sign stays readable through an eight-ship burst.

**Now.** Partly — shake and the hero kick are gone. The slider is still in Settings and scales the boost surge.

**Picture.** No

### CAM-09 How big is my ship on the glass?

**Decision.** Never under 4 % of the picture's width, 10 to 12 % at rest. If a hull falls under, draw the hull larger. Do not pull the camera in.

**Why.** You find yourself first or you die.

**Check.** Measure one frame at each row of CAM-01.

**Now.** Partly — the zoom table is in `src/render/tabletopPolicy.js`. True at 160 by arithmetic, not measured at 300 and 330.

**Picture.** Yes: P1
