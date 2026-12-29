# SpaceFace motion review

## What the player should be able to read

A player should be able to tell when the ship is braking, a port has picked them up, a creature is about to attack or a character has noticed them. Try this with the sound down and the labels hidden. Judge at the normal camera distance first. Use the close camera to check the joints.

This review uses three 2025 releases as references. The comparisons are qualitative. There is no shared benchmark for animation quality across these games.

| Reference | Test for SpaceFace | Current assessment |
| --- | --- | --- |
| [No Man’s Sky, Voyagers](https://www.nomanssky.com/voyagers-update/) gives ship equipment legible states with cockpit displays and working accessways. | Turn, reverse thrust and approach a berth. Can you follow the sequence from the helm to the machinery to the port? | Strongest in close views of Hitch, Shiv, Hornet and equipped ports. Hitch’s iris and dish are small in ordinary overhead flight. Many other hulls still rely on whole-body reactions. |
| [Monster Hunter Wilds, Capcom’s ecosystem overview](https://blog.playstation.com/?p=392343) shows herds and packs moving and interacting. | Watch an animal before it attacks. Does its movement suggest its anatomy and intent? Can you see a group respond? | Eel waves, worm flexion, feeding jaws and Swarm windup are distinct. Species still share much of the behavior vocabulary. Group choreography and long encounters are the larger gap. |
| [Assassin’s Creed Shadows, Ubisoft’s parkour overview](https://www.ubisoft.com/en-gb/game/assassins-creed/news/4TA6gKaTvtOC1mOjZIxCZd/assassins-creed-shadows-parkour-system-overview) connects authored actions and physics through transitions. | Reverse a control in mid-motion. Check for jumps, sliding contact points or lag in the pointer. | The new servos retain velocity on reversal. Paws, shutters, jaws and wings have timed follow-through. Multi-actor contact and human performances remain limited. |

## What the assets actually contain

Run `node scripts/audit-motion-coverage.mjs` from the root. Add `--json` to see the individual package keys, absent bindings and empty pivots. This reads the shipped GLB hierarchy and exercises the flight hardware fitter on empty hinges. It cannot prove visibility, runtime admission or screen size. Packages include variants and distances.

* Of 445 indexed packages, 165 link to a motion bank. Among the 136 entries classified as ship, 68 bind only hull_core and eight have no bank. Procedural motion, thrusters, damage and turret controllers can still move these ships.
* Of 485 pivots found in linked packages, 66 had no mesh under them in the file. Thirteen packages had no mesh on any pivot. Runtime fitting supplies geometry on 12 of those packages. Mothlight’s distant LOD2 has empty pivots while its close model carries the working parts. Avoid adding several tiny independent draws to a distant silhouette without showing a readable gain.
* Run `node scripts/judge-motion-banks.mjs --top=12` for curve quality. This review measured 105 banks and 406 clips. Fifty banks control only one pivot. Nine clips were flagged, with six abrupt changes and four angular speed warnings overlapping on one clip. There were zero loop or settling warnings. Review Mule impacts at contact and yard tug tension at release before smoothing them. A deliberate impact should still hit hard.

## Changes and evidence

**Ships.** Flight trim sits on the existing authored channels. Steering deflects the ship’s control surfaces, the sensor countersteers and the engine iris narrows with throttle. Authored operations retain control when playing. Hornet’s port collar follows the damaged gun. Turrets ramp into traversal and can track entity zero. The fallback fan integrates speed. Engine self-test and damage offsets no longer accumulate once per rendered frame. A stationary reboot previously reached about 0.185 radians at 30 Hz and hit the 0.29 stop at 60 and 120 Hz. The corrected sweep stays under 0.10 and agrees within 0.0005 radians at matching times.

**Places.** Nearby equipped berths share two instanced draws for four receiver heads and yokes per port. They scan independently, turn and elevate toward the assigned approach, and release smoothly. There are no extra lights. Release assembly tests use Helios and Ceres. Unsupported stations retain their own designs.

**Cast.** A changing Morrow pose produced no render update after spawn. The worker now passes selected controls for Morrow, Vesper, Bracket, Ravel, Ruud, Rubric and Solstice. The receiving model checks the occupant generation and samples the simulation clock. Tests exercise spawn, changes, unchanged clocks, nested data, stale lives and an actual Morrow model. Ruckus uses diagonal paw pairs, with drum, tail and jaw motion that survives changes of speed. Bracket and Morrow have phased shutter blinks and eased arms. Vesper conducts with a shaped stroke. Human dialogue portraits remain illustrated cards.

**Fauna and Swarm.** Attached body parts rotate at their sockets. Flexible bodies use two shared deformation shapes with normal corrections, with individual effort and phase. Seven jaws stay seated. The 58-species checks exercise finite transforms, held time and reduced movement. They do not establish 58 unique performances. Packed Swarm shoulders open on warning and tuck on launch. The body remains one draw, with a three-float morph row per capacity slot and per-slot smoothing state. Warning lanes and simulation collision stay authoritative.

**Player check.** In New Game at Helios, seed 47, turn under thrust, countersteer, brake and coast. The rendered Hitch dish reached roughly +26° and −24° and returned to center. An iris blade radius moved from 1.73 to 1.43 and back while the port scanned. The 301 local checks cover flight trim, assembled ports, impulse responses, worker updates, cast, fauna and Swarm. The controlled WebGL close-ups use scripted times. Wake eel, casket worm, Furnace Maw and packed Swarm bodies used 3, 7, 9 and 1 draws respectively before and after. Fixed capture rate cannot establish gameplay frame pacing.

## Where the next visible gains are

1. **Readability at play size.** Compare matched overhead and chase footage of a burn, a hard reverse, berth assignment and a charge. Prioritize the surfaces that change the outline. Ask a viewer to identify each action before showing the HUD. Check the smallest supported viewport and reduced motion too.
2. **The rest of the fleet.** Rank hull-only variants by player exposure. Put working parts on the high-visibility originals first, including lower-detail silhouette checks. Keep guns, tow sockets and breakaway hardware attached through reversals and damage. Require evidence that the part moves in a release build.
3. **Longer performances.** Give the most encountered animals and characters distinct investigation, interruption, recovery and interaction sequences. Play each encounter through save and reload. Review a full minute for repeats, synchronized idle cycles and lost contacts. Human close-ups would need layered portrait art or expressive rigs and timed dialogue.
4. **Cost and continuity.** Compare matched Adventure and busy Swarm runs on a quiet host. Track worst frame gaps, GPU time, instance uploads and visible level-of-detail transitions. Repeat on physical mobile hardware. Treat those measurements separately from the structural and functional checks above.
