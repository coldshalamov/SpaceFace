// New jobs for the blocks that run through every place: ground, pointer, totem, crowds, dogfights, loads, ships.
// The lump (haul) needs none: the plan already has its whole chain. Nothing here is agreed yet.
const page = block => `design/overhaul/world/blocks/${block}.md`;
const row = r => ({ movesReplays: false, dependsOn: [], tests: [], deletes: [], firmness: 'vision', ...r });

export const rows = [
  row({
    id: 'FX-FOUR-LOOKS', board: 'art', priority: 26, budgetMin: 120, dependsOn: ['DIRECT-OWNER-FLIES-THE-HAUL'],
    files: ['+src/data/bodyLooks.js', '+src/render/bodyLooks.js', '+test/body-looks.test.mjs'],
    title: 'You can tell what to swing off, throw, break or ride at a glance',
    player: 'Rooted things wear a band rubbed bright by Ropes. Loose things turn, and slower means heavier. Breakable things have amber cracks. Things that carry you have a steady row of white lights.',
    design: `Read ${page('ground')}, "The four looks", for the numbers.
1. src/data/bodyLooks.js: one pure function, bodyLook(entity), that answers rooted, loose, breaks, carries or none from facts the entity already has (fixed, mass, breakable, on a set path). Loose is 500 or less. Anything heavier must be fixed.
2. src/render/bodyLooks.js: draws the four tells. Rooted: a worn band six units deep at Rope height. Breaks: amber cracks, or one amber lamp at one blink a second. Carries: a steady row of white lamps down each side, brightest at the front.
3. The turn of a loose body is its real turn, set when it is placed: once round in 8 seconds up to 36 in weight, 20 seconds up to 150, 60 seconds up to 500. Never a drawn turn that the physics does not have.
4. Share one instanced draw for each tell. No light sources.
5. Do the grey test room only. Places take it up one at a time.`,
    check: 'Fly the grey room with the colours turned down. Question: does somebody new swing off the post first try and throw the right thing second try?',
    brief: page('ground'),
  }),
  row({
    id: 'SIM-PLACE-SETTINGS', board: 'engine', priority: 22, budgetMin: 150, dependsOn: ['DIRECT-OWNER-FLIES-THE-HAUL', 'SIM-LOOM-STONES'],
    files: ['+src/data/placeSettings.js', '+src/systems/placeSettings.js', 'src/sim/schedule.js', '+src/systems/plants/ravelLoom.js', '+test/place-settings.test.mjs'],
    title: 'A place can say what happens to the thing you let go of',
    player: 'What you throw flies flat and hits first. When it slows down, the place takes it.',
    design: `Read ${page('ground')}, "The five settings" and "After F". Build the shared part and two settings. The other three come with the first place that needs them.
1. A place row in src/data/placeSettings.js names the settings it uses, with an area and numbers. Settings: push, fall, stay, goHome, noticed.
2. A body the pilot let go of counts as thrown until it hits something, drops under 45, or 150 ticks pass. Only then does the setting for the area the BODY is in apply.
3. Only the body that was on the Rope is taken. Wrecks that were stuck to it are not.
4. A paid load never takes stay or goHome.
5. goHome is already written, for the stones, in SIM-LOOM-STONES. Lift it out into here (a home point, a speed, a range) and make the stones its first user, playing exactly as before. Then build stay (a time, and a limit per place). Move every body through the physics impulse path and never by writing its position.
6. Falling and rising are SIM-DEPTH-PULL's already. The fall setting only points at it.`,
    check: 'One grey stone with a home point and one crate that stays. Throw both at a wall and past it. Question: does it feel like the place did it, after your throw was finished?',
    brief: page('ground'),
  }),
  row({
    id: 'FX-POINTER-CLOUD', board: 'art', priority: 9, budgetMin: 150, dependsOn: ['FX-50'],
    files: ['src/render/freePointer.js', 'src/render/selectionSigil.js', '+test/pointer-cloud.test.mjs'],
    title: 'Your pointer is a neon alien nanobot swarm',
    player: 'Your cursor is alive: a small ball of neon nanobots round one exact bright dot, soft and drifting until it has work to do. Pick a target and most of them sweep over, snap into a toothed ring under it and go red. If a piece is stolen from you, they lean toward it from anywhere.',
    design: `Drawing only. Stands beside the first swing and never holds it up: no job numbered 1 to 8 waits on this, and while one of those has a file here open, this waits. The build the owner flies for DIRECT-OWNER-FLIES-THE-HAUL has the old pointer on, so the swing is judged by itself.
Read ${page('pointer')}, "What it is" first, then "How it works". It is a creature, and the test is whether it reads as one.
1. The bright centre is drawn exactly where aim is, on the same frame, with no easing. FX-50 already keeps that true. Keep its test.
2. One pool of 160 points, drawn in one instanced call, moved in the shader from the last few pointer samples. Still: turning slowly over on itself like something breathing, with teeth and ticks forming in it and melting away again. That is the 8 December ruling, that stopping lets it settle back into the mechanism, done as something alive. Moving: smeared out behind the centre, twice as wide at most. Two states anyone can tell apart: loose is soft and turns like a flock, working is specks hooked together into teeth and clean lines. The snap between them takes about 0.08 s. Give the ball depth: near specks bigger and brighter, far ones dimmer and behind the centre, and the far side of the mark hidden by the hull.
3. A target picked: 90 points travel to it in about 0.1 s and become the mark at the size SIGIL_RADIUS_SCALE gives, red for a ship. 50 points and grey for a thing. The rest stay at the cursor.
4. With 12 or more hostile ships within 260 of the pilot, the loose cloud pulls in to half its size and half its points dim.
5. No text, no ring other than the mark, no DOM element, no change to what is picked or where shots go.
6. Leaning: the loose points drift toward one place in the world while the bright centre stays put. The piece that was stolen from the pilot counts from anywhere. When it is in another sector, take the direction from src/data/sectorCoordinates.js. An old hidden thing counts within 900 and the pilot's own load within 600. When SIM-LAUNCH-TOTEM says the pilot is in trouble, the loose points stream toward the nearest totem instead, much harder than a lean. With none of these there is no lean. The theft comes later with the story, so test this with a made-up piece in another sector.
7. Leave the old pointer behind one setting for the test below, and delete it once the test is answered.`,
    check: 'Ten minutes in the Foundry with it, then one round with the old one. Question: do you miss it?',
    brief: page('pointer'),
  }),
  row({
    id: 'FX-POINTER-GRIP', board: 'art', priority: 9, budgetMin: 150, dependsOn: ['FX-POINTER-CLOUD', 'SIM-HAUL-STICK', 'FX-ROPE-THIN-AGAIN'],
    files: ['src/render/vfx.js', 'src/render/freePointer.js', '+test/pointer-grip.test.mjs'],
    title: 'The lights grab what you Rope, and the Rope is made of them',
    player: 'Rope something and the lights wrap round it. A small bright bunch stays with you so you can still aim. The heavier the catch, the smaller the bunch.',
    design: `Drawing only. Stands beside the first swing on the same terms as FX-POINTER-CLOUD: it waits for those jobs and never holds them up, and it's off with the old pointer. Read the table of forms in ${page('pointer')}.
1. In _updateTetherCable (src/render/vfx.js) keep the width, the blue and the red under stress exactly as FX-ROPE-THIN-AGAIN set them. Strands are drawn inside that width: one for a light catch, a few twisted tight for a heavy one, dead straight on something fixed with light running along it.
2. The point pool splits. Light catch: 50 out, 110 stay. Heavy: 90 out, 70 stay. Fixed: 100 out, 60 stay.
3. On a lump, read the ships aboard and open one finger of 10 points round each. Swarm first.
4. Telekinesis: 24 points as four corner marks round each caught body, four bodies at most. Corners and not circles, by the owner's ruling.
5. Near its limit the Rope sheds a few sparks. Under the calm setting it sheds none.`,
    check: 'Rope a Wasp, a Bruiser and a post without looking at anything but the line. Question: could you tell which was which?',
    brief: page('pointer'),
  }),
  row({
    id: 'FX-POINTER-CHASERS', board: 'art', priority: 9, budgetMin: 60, dependsOn: ['FX-POINTER-GRIP'],
    files: ['src/render/freePointer.js', '+test/pointer-chasers.test.mjs'],
    title: 'A few lights chase what you let go of, circle it once and come home',
    player: 'Let go and five sparks go after it, run round it once where it stops, and come back to your cursor.',
    design: `Drawing only. Waits for the first swing on the same terms as FX-POINTER-CLOUD, and is off with the old pointer. This is the last thing in the game if the moon goes home, so it has to be right.
1. On the player's let-go event, five points leave the pool and follow the body that was released.
2. When it hits something, slows under 45 or two seconds pass, they go once round it in about half a second and come home in half a second more.
3. If the body is gone they come straight home. A new let-go calls the old five back first.
4. No sound louder than a soft rush, and nothing extra for a throw that misses.`,
    check: 'Play three rounds without being told about it. Question: did you notice, and did you mind losing them at the end of a throw?',
    brief: page('pointer'),
  }),
  row({
    id: 'FX-POINTER-PAIR', board: 'art', priority: 9, budgetMin: 150, dependsOn: ['FX-POINTER-GRIP'],
    files: ['src/render/freePointer.js', 'src/render/vfx.js', '+test/pointer-pair.test.mjs'],
    title: 'Your ship and your pointer twirl round each other as you fly',
    player: 'Swing round a post and the Rope and your engine trail wind into one braid. Sweep the cursor over your ship and the swarm opens round the hull and closes on the other side. Stop for a moment and it comes in and circles you.',
    design: `Drawing only. Waits for the first swing on the same terms as FX-POINTER-CLOUD, and is off with the old pointer. Read ${page('pointer')}, "How the two of you move". Its table is the list.
1. The bright centre is never touched. Only loose points take part, a third of them at most, and they come back within 0.1 s of the hand moving.
2. Slow loops, strung out, never a closed ring: rings are only for the mark, by ruling. Everything is worked out from the last real samples of the ship and the pointer. No played-back clip, so no two swings look the same.
3. Build the braid in a swing, the pass round the hull and the slow loops first, and look at those three before the roll and the rest.
4. It never stops. With 12 or more hostile ships within 260 it pulls in tight to the hull and the line. Nothing crosses an enemy's warning. The calm setting slows it down.`,
    check: 'Show two minutes of it to somebody without saying what it is. Question: do they talk about one thing on the screen or two, and do they say anything about how the two get on?',
    brief: page('pointer'),
  }),
  row({
    id: 'CONTENT-POINTER-BOND', board: 'design', priority: 42, budgetMin: 120, dependsOn: ['CONTENT-RELIC-SPINE', 'FX-POINTER-PAIR'],
    files: ['src/systems/alienEcology.js', 'src/render/freePointer.js', '+test/pointer-bond.test.mjs'],
    title: 'You find the alien in a dead hull and it bonds with your ship',
    player: 'You pull a humming coil out of a dead hull. It cracks, something blue runs up your line and into your ship, your lights dip, and then your plain old cursor comes alive in your hand.',
    design: `Read ${page('pointer')}, "How you find it".
1. A new Adventure save starts with one plain blue dot for a cursor and a thin blue Rope with no glow, which still goes red with stress. Both work in full. Nothing about aim, picking or the Rope waits on this scene.
2. The coil is the one CONTENT-RELIC-SPINE builds, with that row changed as the pointer page asks: only a pull on the Rope frees it, it does not creep, and there is no discovery plate and no call. When it comes out of the hull the points run up the line, turning it neon as they pass, go into the hull, and for one second there is only the dot. Then the swarm unfolds from it.
3. The first thing it does is sweep to the nearest hostile ship and mark it. Then the scrappers come.
4. No text, no pause, no camera move. Control stays with the player throughout.
5. The dock's second job goes to the hull, for a pilot who flew the other way first.
6. A save that already has the first piece starts with it alive. So does Swarm, where each run opens with the swarm coming out of the hull in about a second.
7. The other seven pieces add 30 points each.`,
    check: 'Start a new game and say nothing to the tester. Question: afterwards, what do they say happened?',
    brief: page('pointer'),
  }),
  row({
    id: 'SIM-LAUNCH-TOTEM', board: 'engine', priority: 10, budgetMin: 180, movesReplays: true, dependsOn: ['DIRECT-OWNER-FLIES-THE-HAUL'],
    files: ['+src/data/launchTotem.js', '+src/systems/launchTotem.js', 'src/sim/schedule.js', '+test/launch-totem.test.mjs'],
    title: 'Rope the launch totem, spin untouchable, point and fire yourself through the crowd',
    player: 'A glowing post stands in the room. Rope it and you spin so fast nobody can touch you. Point, press F, and you go through them like a cannonball.',
    design: `Read ${page('totem')}. Its table is the numbers. This is not one of the towed totems in src/data/hazardTotems.js, and shares nothing with them.
1. One fixed body in the Foundry, round 7 and later, on the open floor the Foundry page names.
2. It is always ready, except for the dark after a shot. Roping it always starts the spin: no condition on powers or on how many enemies there are. One plain rooted post r 14 stands at 25, -285, 298 from it, off the line: the thing the pilot swings off on the way in. Read "The run". When three of the five powers are recharging and eight hostile ships are after the pilot within 500, tell the renderer which totem is nearest, so the swarm can stream toward it. That signal changes nothing else.
3. Rope it: the pilot is carried round it at 60, turning faster over 90 ticks to full charge. The path is set and not solved, so nothing can knock the pilot off. No damage taken. Any hostile ship inside 60 is thrown outward at 200. Powers do not recharge.
4. F at any time lets go. Under 30 ticks it is the ordinary small launch. After that the pilot leaves from the post along the line to the pointer, 700 at full charge and less for less. It never fires by itself. Held past 360 ticks the charge runs down over 180 more, and the protection goes with it.
5. In flight: ships of 100 or less break. A heavier one is knocked aside and costs the pilot a third of the speed. A boss staggers, takes no damage and stops the pilot. A wall bounces the pilot in the Foundry, three times. Slow over the last 100 of the run and hand the ship back.
6. Dark for 1,800 ticks afterwards.
7. Leave the chain of totems, the wrecks on the nose and the other rooms out.`,
    check: 'Five goes in round 7 or in practice. Run from the crowd, swing off the plain post, catch the totem and fire back through them. Question: were they strung out in a line for you? Do you look for it when you are in trouble, and do you point it, or just hang on?',
    brief: page('totem'),
  }),
  row({
    id: 'FX-LAUNCH-TOTEM', board: 'art', priority: 10, budgetMin: 120, dependsOn: ['SIM-LAUNCH-TOTEM', 'FX-POINTER-CLOUD'],
    files: ['+src/render/vfx/launchTotemVfx.js', 'src/render/freePointer.js', '+test/launch-totem-look.test.mjs'],
    title: 'The launch totem lights up, your pointer becomes an arrow, and you leave a lane',
    player: 'A column of white light with a rainbow edge stands over the crowd. Lightning climbs your hull as you spin, and your pointer whirls into an arrow.',
    design: `Read ${page('totem')}, "What you see and hear".
1. Ready: a white column 120 tall with the colours running round its edge. It is always lit. Dark only for the 30 seconds after a shot. No other thing on the floor uses that shape or that edge.
2. Charging: light climbs the hull and short arcs jump off it, under three flashes a second. Past two turns a second the ship is drawn as one smooth ring of light. The calm setting removes the arcs.
3. The pointer's points whirl round the pilot, then make an arrow from half charge. A soft patch shows where the shot ends.
4. The camera holds on the post at 300 and never turns with the ship. Behind the ship it hangs still behind the post, looks along the arrow, and has to catch up after the shot.
5. Firing: one streak, then nothing on screen for a moment.`,
    check: 'Watch somebody else use it. Question: from across the room, did you know which way they were about to go?',
    brief: page('totem'),
  }),
  row({
    id: 'SIM-CROWD-ONE-SHAPE', board: 'engine', priority: 41, budgetMin: 150, movesReplays: true, dependsOn: ['DIRECT-OWNER-FLIES-THE-HAUL'],
    files: ['+src/ai/crowdShape.js', 'src/ai/core/groupOrders.js', '+test/crowd-shape.test.mjs'],
    title: 'A crowd moves as one thing, and a hole you cut in it stays open',
    player: 'The swarm has a shape you can read. Throw through it and there is a lane for two seconds, wide enough to follow.',
    design: `Read ${page('crowds')}, "How it works".
1. A crowd is a group with a middle and a loose place for each ship, 25 to 40 apart. The middle steers. Ships steer to their place. The group leans before it turns.
2. When a thrown body, a Shove, a Plow or a bomb clears a space, remember that space for 90 to 120 ticks. No ship picks a place inside it. They come round it.
3. This only shapes where they come from. It never stops one attacking, by the owner's ruling, and there is no limit on how many attack at once.
4. At a third of its starting size the crowd breaks and leaves by the way it came in.
5. One pass over the group each think, with no ship checking every other ship. The scrappers at the dead hull (CONTENT-HELIOS-DEAD-HULL-CROWD) use it first. Swarm takes it up after.`,
    check: 'Grey floor, one crate, eight then twelve then fifteen Wasps, frame time showing. Question: after a throw, do you go through the gap?',
    brief: page('crowds'),
  }),
  row({
    id: 'CONTENT-JUMPED-ON-THE-ROAD', board: 'design', priority: 23, budgetMin: 180, movesReplays: true, dependsOn: ['SIM-ROPE-ONE-CATCH'],
    files: ['+src/data/encounters/1416-jumped-on-the-road.js', '+src/systems/loadTug.js', 'src/data/encounters/index.generated.js', 'src/sim/schedule.js', '+test/load-tug.test.mjs'],
    title: 'Somebody Ropes your load, and you choose when to give it to them',
    player: 'You are towing a slab of plate down an empty road. A green ship pulls level, Ropes it and pulls. Let go at the right moment and it swings sideways under all that weight while you turn on it.',
    design: `Read ${page('dogfights')}, "The ninety seconds".
1. The cast: one tether_control_raider, two reaver_pirate, one corsair_raider. They fly level first, one lamp on, for at least a second.
2. The raider latches the pilot's load and not the pilot, from 240. Two Ropes on one body is new: weight and thrust decide who wins. Keep that part of loadTug.js free of loads and raiders, because the free-for-all (SIM-HYPERION-ROPE-TUG) and the moon (SIM-MOON-TOW) use it as well.
3. When the pilot lets go while the raider is on it, the raider cannot turn or fire for 180 ticks, and the load's pull is real.
4. If it gets 1,500 away with the load it is gone, and the load is listed at Sker at a third of its worth. Until Sker is built, give a line in the log and lose it.
5. The others attack throughout. When two of the four are down the rest leave.
6. No radio lines. Never starts with an empty Rope, never twice in ten minutes, never before the pilot has picked a first fight.`,
    check: 'Fly it six times in a grey sector. Question: when their Rope goes tight, do you let go on purpose?',
    brief: page('dogfights'),
  }),
  row({
    id: 'SIM-LOAD-BODIES', board: 'design', priority: 61, budgetMin: 150, dependsOn: ['CONTENT-JUMPED-ON-THE-ROAD'],
    files: ['+src/data/towedLoads.js', '+src/systems/towedLoads.js', 'src/sim/schedule.js', '+test/towed-loads.test.mjs'],
    title: 'Ore, plate and food each tow their own way',
    player: 'Ore is dead weight, plate swings late and stops shots, and a string of food pods snakes about and bursts on people.',
    design: `Read ${page('loads')}. Three loads first: ore, plate, food pods. Ice comes with SIM-SHOAL-MELT, and hull sections and guns with their places.
1. src/data/towedLoads.js: one row for each load with weight, size, shape, what it is made of in the shops, and its one weakness.
2. Ore: r 18, 120. Plate: 96 x 64 and six thick, 60, a real flat box that shots stop on, with more drag side on. Pods: four of r 8 and 15 on one line, and one bursts when it hits anything at 45 or faster and slows a ship it hits for 240 ticks.
3. A paid load carries one white lamp. It loses value with damage and never goes under half. It is never planted, sent home or removed by a place.
4. Let go of it slower than 40 over the right dock and the job pays and the game saves.
5. Real bodies, moved only by physics. The hold and its grid of slots stay exactly as they are.`,
    check: 'One empty road, two docks, three loads, no fights. Question: which one do you pick when nobody tells you to, and why?',
    brief: page('loads'),
  }),
  row({
    id: 'CONTENT-SHIPS-SOONER', board: 'design', priority: 60, budgetMin: 60, dependsOn: ['CONTENT-HULL-SIGNATURES'],
    files: ['src/data/ships.js', '+test/ships-sooner.test.mjs'],
    title: 'The ships you want come within reach when you want them',
    player: 'There is a Mule hanging in the city with a price on it you can reach in your second hour. The next three are never more than about three hours away.',
    design: `Read ${page('ships')}, "The five ships".
1. src/data/ships.js, shopOffers and price: Mule 10,000 at station_helios, and drop its exclusive mark at Tethys. Hawser 20,000 at station_forge. Hornet 40,000 at station_tethys. Atlas 60,000 at station_tethys.
2. Take the licence the Hornet asks for off it. Leave every other ship's price and shop alone.
3. Check the sums against the pay in src/economy/economyModel.js: with each ship sold at half when the next is bought, all four are affordable at hours 2, 4, 7 and 9 with something left over. Put that in the test.
4. The signature reader works for other pilots as well as yours, so a Mule can ram you before you own one. If that moves replays, make it its own job and say so.`,
    check: 'Play from a new save to the Mule. Question: did you have to do anything twice to afford it?',
    brief: page('ships'),
  }),
  row({
    id: 'SIM-HAWSER-TWO-ROPES', board: 'engine', priority: 62, budgetMin: 150, movesReplays: true, dependsOn: ['SIM-ROPE-ONE-CATCH', 'CONTENT-HULL-VERBS-REEL'],
    files: ['src/systems/tetherGameplay.js', '+test/hawser-two-ropes.test.mjs'],
    title: 'The Hawser holds two things on two Ropes',
    player: 'Fly the Hawser and you can swing off a post without putting your load down. F lets go of the last thing you caught.',
    design: `The Hawser's row gets signature { verb: 'Two lines', lines: 2 } from CONTENT-HULL-VERBS-REEL, and no open job reads it. This one does. Read ${page('ships')}.
1. With signature.lines 2 and one thing on the Rope, pointing at something new and pressing F catches it on the second Rope. Pointing at nothing, or with both in use, F lets go of the last thing caught. F must always let go of something within one press, by the owner's ruling.
2. Two real lines from two points on the hull. Both follow the ordinary rules for weight, reel and stress. A lump grows only on the last thing caught.
3. The mark under the thing F would let go of is the brighter one.
4. Never compare a ship's id. Another ship given lines 2 works the same way.
5. The Twin Bridle, which ties two caught things to each other, is a different thing and stays as it is.`,
    check: 'Tow a crate past three posts in the Hawser. Question: do you ever let go of the wrong one?',
    brief: page('ships'),
  }),
];

export const groups = [
  { id: 'world-ground-rules', direction: 'You can read any thing in any place at a glance, and the place has its own say about what you let go of.', parts: ['FX-FOUR-LOOKS', 'SIM-PLACE-SETTINGS'] },
  { id: 'world-living-pointer', direction: 'The cursor is an alien that bonded with your ship, and the two of you fly as a pair.', parts: ['FX-POINTER-CLOUD', 'FX-POINTER-GRIP', 'FX-POINTER-PAIR', 'FX-POINTER-CHASERS', 'CONTENT-POINTER-BOND'] },
  { id: 'world-launch-totem', direction: 'When you are out of everything, you are the thing that gets thrown.', parts: ['SIM-LAUNCH-TOTEM', 'FX-LAUNCH-TOTEM'] },
  { id: 'world-crowds-and-roads', direction: 'A crowd is one thing, a fight on the road is a tug over your load, and each load tows its own way.', parts: ['SIM-CROWD-ONE-SHAPE', 'CONTENT-JUMPED-ON-THE-ROAD', 'SIM-LOAD-BODIES'] },
  { id: 'world-ships-to-want', direction: 'There is always one ship you can nearly afford, and it changes what your hands do.', parts: ['CONTENT-SHIPS-SOONER', 'SIM-HAWSER-TWO-ROPES'] },
];
