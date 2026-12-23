# The world

### WORLD-01 What part of the world do we need first?

**Decision.** Helios is the foundation. Keep all existing routes, gates and saves usable. Prove one shift here, from launch through a real tow, a missed approach, docking, payment, spending and a return after reloading. The wider chart is launch design in [PR #1368](https://github.com/coldshalamov/SpaceFace/pull/1368). A sector already reachable in code can still be unfinished.

**Why.** If the player, cargo and job cannot survive one trip, every additional destination multiplies the fault.

**Check.** Take the same job with a clean delivery and after a dropped load. Leave with the right cargo, ownership and balance both times. An existing save outside Helios must still get home.

**Now.** The sector graph exists in `src/data/sectors.js`. Check route completion independently.

**Picture.** Yes, P21.

### WORLD-02 What earns a place on the route?

**Decision.** Start with something a pilot can predict from a distance, a reason to get close and a consequence they can recognise later. At a working berth, let a barge take a real load across your path. In open space, let the view and the weight of the tow carry the interval. A quiet way home can be the entire point.

**Why.** Every actor needs room to do something. One delivery you can interrupt says more about the port than a crowd crossing at random.

**Check.** Follow the barge or ignore it. Can you tell where it came from, where the risk is and which lane is yours? If a worker hides the only warning or the tow can no longer turn, the port is already too busy. Change the path before adding traffic. Leave a real bypass unless entering is the point of the job.

**Now.** Use existing Berth and tow systems first. Sector casts and budgets belong in the world PR.

**Picture.** Yes, P21.

### WORLD-03 What is Helios?

**Decision.** A crescent of lamps on the sheltered side, barges crossing, a tower far off counting freight. You start at (1,400, −520). Nobody attacks unprovoked inside 1,400. A loose tow is the first thing you can help, ignore or steal. Later you can pull the tower's lift off its rail and lose your own file.

**Why.** Home should be the one place that never needs you to fight.

**Check.** Watch one barge finish a trip without you. Then interrupt it.

**Now.** Partly — `src/data/lanternWardHardware.js` and its neighbours. Rows FX-DIRECTORATE-TOWER and SIM-TOWER-POST-LIFT open.

**Picture.** Yes: P21

### WORLD-04 What must survive a crossing?

**Decision.** The work on master is continuity. One shipment has the same mass, legal status, owner, damage and delivery terms coming out of the gate as going in. Changes caused by play travel with it. A camera or sector transition cannot award a duplicate or erase a debt.

**Why.** The player should be weighing the risk of carrying a prize home, never gambling on whether the game will remember it.

**Check.** Leave an existing sector with a load, cross, save, reload and reverse course. Drop it before delivery and recover it. Settle once.

**Now.** The sector links already exist. Treat discrepancies as foundation faults.

**Picture.** Yes, P21.

### WORLD-05 Where do the other sectors live?

**Decision.** [The world PR](https://github.com/coldshalamov/SpaceFace/pull/1368) owns their routes, history, cast, model list, local laws of motion and colour. A new sector needs a reason to change course or use an old skill differently. Keep its plan in one place.

**Why.** Building many districts before the shared tools work means fixing the same mistake many times.

**Check.** If a route demands new engine behaviour, show the missing capability on an existing tow, door or fight. Leave the destination, encounters and scenery in the PR.

**Now.** Preserve reachable content, including existing wonder sites. A proposal in the PR is not an assignment.

**Picture.** No

### WORLD-06 What happens without me?

**Decision.** One timed event near you at a time, on a clock you can learn, made of things you can Rope, and it moves one price afterwards: the candle barge, the customs comb, the rock rain, the long change, the ingot train, the scrap bell. A bell, a line on the radio, and there it is. No pop-up. You may join, rob or ignore it.

**Why.** A world that has plans.

**Check.** Skip one. The queue at the dock, the talk and the price all agree it happened.

**Now.** Partly — the runner and chart marks landed (SIM-WORLD-EVENT-RUNNER, PLAY-WORLD-EVENT-CHART). Each event is an open row.

**Picture.** No

### WORLD-07 Who comes back?

**Decision.** Killed people are replaced by a ship you can see arrive at a gate. Worked rock recovers over about four hours of play elsewhere in the belt. Rock you built on never resets. What you wrecked stays wrecked until someone is paid to fix it. Nothing appears out of nowhere.

**Why.** Owner ruling R16. A world that heals in secret has no memory.

**Check.** Leave for ten minutes. Same dents.

**Now.** Partly — no-silent-respawn is a ruling with code in `src/systems/livedWorldDirector.js`.

**Picture.** No

### WORLD-08 How does travel feel?

**Decision.** 60 to 90 s across a sector, something to look at every 20. You ride a jump for 4 to 6 s through closing arms, with your load. No loading picture. Autopilot stops for danger and for anything interesting.

**Why.** Distance is part of weight, until it is dull.

**Check.** Fly it with a tow and without. Neither made you alt-tab.

**Now.** Partly — gates and autopilot are live. Row FX-GATE-TRANSIT open.

**Picture.** No

### WORLD-09 How does height work?

**Decision.** In Adventure you can switch anywhere. Behind the ship, aim the nose and fly up or down freely. Overhead, steer in a level plane at the height you reached. Keep independent gun aim, a level-flight assist and accessible climb controls. Scored Swarm stays planar. A door may demand a dive. The controls never wait for a door.

**Why.** An overhead player spots a gap beneath a freight beam, dives under it and goes straight back overhead to work the Rope beneath the roof. Both views describe the same journey.

**Check.** Try it with a loaded tug in open space and under a beam in the first sector. Flip back mid-turn, brake, release, fire past the lip, reattach and leave. The ship never teleports or clips through the ceiling. Keep the same target, velocity, load, cover, pursuit and exit. Obscuring roofs cut away at the correct layer. If a wall can be flown over, allow it or build an actual ceiling. Recover a save below the lip.

**Now.** Height state exists. Look for restrictions in steering, shot, blast and Rope queries before assuming free flight works. Tune climb and braking for actual speed, hull and tow clearance. A full sector interior is unnecessary for this test.

**Picture.** Yes, P19.

### WORLD-10 What makes finding things good?

**Decision.** C scans 1,200, every 8 s. A clue first, then you act. Three bearings at least 350 apart when you have to triangulate. The mark shows a direction, never the prize. The Morrowglass opens by four clamps and a rotor. Rumours point at real places.

**Why.** Finding is a thing you do, not a bar you fill.

**Check.** Find one place by its glint alone.

**Now.** Partly — rumours (00003cde81) and scan are live. Row CONTENT-FINDS-OPEN-DOORS open.

**Picture.** No

### WORLD-11 How alien is it?

**Decision.** Pearl in layers with one tooth missing. Iron dust that lines up before anything touches. Machines that follow old orders. Living ground, the Bloom, that spreads in five stages and changes which way you can go. Never a face, a rune or a voice.

**Why.** Strange and mechanical, so it belongs in the same game.

**Check.** Someone asks "is it alive?" and the answer is not obvious.

**Now.** Partly — `src/data/alienEcology.js`, `src/data/bloomLadder.js`.

**Picture.** No

### WORLD-12 How does the law treat me?

**Decision.** One verdict for one seen act, witness within 450. An accident is not assault. A second hit, a deadly ram, a theft or a bad scan opens one file. Wanted 1 to 5: a fine, hunters, nets, stronger nets, impound. Fine 150 + 100 × level. Losing them ends the chase, not the record. Being wanted changes how people talk to you before it makes them shoot. No law in the Pit.

**Why.** Crime is a story only when you know what you did.

**Check.** Graze a cop by accident, then steal in plain sight. One understandable change. For the planned police harpoon, show the line and its source before it slows the tug. Let boost, Shove or disabling that ship break it. Keep F for the player's own Rope. If the first hit removes the means of escape, redesign the pursuit.

**Now.** Partly — live, `docs/systems/law.md`. Rows CONTENT-WANTED-WORLD and SIM-IMPOUND-HOOK open.

**Picture.** No
