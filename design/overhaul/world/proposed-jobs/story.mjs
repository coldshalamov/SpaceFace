// New jobs for the blocks ashfall, sedna, eris, phoebe, open-space and story.
// Proposals only. Nothing here is in fh2-jobs.json until the owner agrees to the block.
const PAGE = 'design/overhaul/world/blocks/';
const PLANT = ['scripts/lib/plantOrder.mjs', 'src/runtime/flightPlants.js'];
const row = r => ({ movesReplays: false, tests: [], deletes: [], firmness: 'vision', ...r });

export const rows = [
  row({
    id: 'SIM-MOON-TOW', board: 'engine', priority: 45, budgetMin: 150, dependsOn: ['SIM-HAUL-ADVENTURE', 'CONTENT-JUMPED-ON-THE-ROAD'],
    files: ['+src/systems/plants/moonTow.js', '+src/systems/loadTug.js', ...PLANT, '+test/moon-tow.test.mjs'],
    title: 'A grey ball the size of the moon can be towed, thrown, caught and thrown again',
    player: 'You Rope a grey ball 400 across and it comes with you. You throw it through a line of ships, chase it, catch it and throw it again, then let go of it in a gap.',
    design: 'Page: design/overhaul/world/blocks/story.md, "The tow". 1. In one test spot in Helios behind a developer switch, spawn one round body r 200, mass 6,000, plain grey. 2. While the pilot holds it on a tight Rope, push the ball along the Rope toward the ship so it gains 15 a second each second up to 90, the same for every ship. Push it with ordinary forces and never write its position or speed. 3. On release it leaves at up to 140 and loses 10 a second each second. 4. A hit on a ship of mass 300 or less at 45 or faster breaks it. Heavier ones are shoved. 5. After five seconds slower than 20 and off the Rope it rolls back toward where it started, at 15. 6. Another ship can Rope it too, with the code CONTENT-JUMPED-ON-THE-ROAD made in src/systems/loadTug.js. Each one takes a quarter of the push, and its Rope snaps when the ball passes 100. 7. Eight dummy ships cross in a line. A ring r 480 stands 3,000 away; let go inside it slower than 40 and the ball settles in the middle. 8. While the ball is within 1,500, the overhead view rests wheeled right out.',
    check: 'Tow it for ten minutes in the starter ship. Do you throw it a second time because you want to? If it is a chore, the ending needs another idea.',
    brief: PAGE + 'story.md',
  }),
  row({
    id: 'FX-BELOW-THE-ROAD', board: 'art', priority: 72, budgetMin: 120, dependsOn: ['LOAD-PLANETS-WHEN-SEEN'],
    files: ['src/render/spaceBackground.js', '+src/data/belowTheRoad.js', '+test/below-the-road.test.mjs'],
    title: 'A planet, a ring and a sunrise go by under the road from Helios to Ceres',
    player: 'Flying the empty road you see a thin bright line ahead. It turns into a ring of ice wide as a plain, and then a planet slides under you with the light creeping across it.',
    design: 'Page: design/overhaul/world/blocks/open-space.md. Pictures only: no bodies, nothing you can hit, no write to the simulation. 1. One table, belowTheRoad.js, with a row for each road: planet (radius 2,600, height -4,000), ring (6,000 by 1,400, height -900) and where along the road each sits. 2. Draw them with the painted planets the game has. Everything slides at the speed its depth gives it. 3. Sunrise: move the edge of the light across the planet over sixty seconds, once every fifth trip, with long shadows ahead of it. 4. The ship throws a soft shadow on the ring. 5. The ground stays mid-grey and never uses the pointer blue or the enemy red. 6. At most six extra draw calls.',
    check: 'Fly Helios to Ceres five times, empty. Do you wheel the view out to look at least once without being told?',
    brief: PAGE + 'open-space.md',
  }),
  row({
    id: 'FX-SOARING-SKY', board: 'art', priority: 74, budgetMin: 150, dependsOn: ['FX-BELOW-THE-ROAD', 'PLAY-METEOR-RIDERS', 'CAM-WHEEL-TO-CHASE'],
    files: ['src/render/spaceBackground.js', 'src/render/camera.js', '+src/data/belowTheRoad.js', '+test/soaring-sky.test.mjs'],
    title: 'Behind your ship an empty road is a sky worth flying through',
    player: 'You wheel in behind your ship on the way to Ceres. The planet fills half the sky, its ring stands up in an arch over you, and then you are skimming the ice. On another trip the sun comes up dead ahead.',
    design: 'Page: design/overhaul/world/blocks/open-space.md, "Soaring". Pictures and camera only: no bodies, no write to the simulation, no change to how the ship flies. 1. Same planet and ring as FX-BELOW-THE-ROAD, placed a second time for this view: as the pilot wheels in, the planet rises to stand ahead and to one side and the ring tips up into an arch. They are only pictures. 2. On one stretch of the Helios to Ceres road the near edge of the ring comes up to 30 under the ship, 4,000 long. Chips tick past, and the ship leaves a white line on it. 3. Sunrise from this view: the light runs along the planet edge both ways, then the sun comes up ahead and lights the hull from the nose back. 4. Draw extra streaks above and to the sides in this view only, all from one point ahead. 5. After ten seconds with no enemy, no weapon and the throttle open, ease the view about eight degrees wider over three seconds and bring the engine down to a hum. Any shot, enemy or menu puts it back in half a second. The calm setting leaves the view alone. 6. At most six extra draw calls on top of FX-BELOW-THE-ROAD.',
    check: 'Give somebody the road to Ceres and nothing to do. Do they wheel in and just fly? How long before they want something to happen?',
    brief: PAGE + 'open-space.md',
  }),
  row({
    id: 'PLAY-METEOR-RIDERS', board: 'design', priority: 73, budgetMin: 120, dependsOn: ['FX-BELOW-THE-ROAD'],
    files: ['+src/systems/plants/meteorRiders.js', ...PLANT, '+test/meteor-riders.test.mjs'],
    title: 'Your first trip to Ceres has a meteor shower, with big ones you can Rope and ride',
    player: 'Hundreds of streaks go by under you. Three big ones come up to your level at twice your speed. Rope one and it drags you and your load along with it until you let go. The first trip from Helios to Ceres always has it.',
    design: 'Page: design/overhaul/world/blocks/open-space.md. 1. On the open road between Helios and Ceres, start a shower lasting eighty seconds. The pilot\'s first trip that way always has one, and no fight: it starts when they leave the city, or when they come out if they took the gate, and drops the travel drive once. Save one flag when it ends. After that it comes about one trip in five and never while anybody is shooting, from the saved clock and the seeded numbers, never a random call. 2. Three hundred small streaks between 120 and 300 below the road are drawn only. 3. Three real bodies r 50, mass 3,000, cross at your level at 300, the first at 20 seconds and the others twenty seconds apart, passing 150 to 250 from the ship and never aimed at it. On the first trip they go the same way as the ship, so each stays in Rope reach for about four seconds. Keep them under r 60, which would knock out the travel drive. 4. The Rope takes hold as on any heavy body, and the pull ramps over one second so the line does not snap. 5. Letting go keeps the speed. 6. A row of lights down one side marks them as something that carries you. 7. Remove them once they are 2,500 away.',
    check: 'Start a new game and fly to Ceres. Did you Rope a rider without being told? Then tow a load through three showers. Do you end up nearer to where you were going?',
    brief: PAGE + 'open-space.md',
  }),
  row({
    id: 'SIM-MOON-RING', board: 'engine', priority: 94, budgetMin: 120, dependsOn: ['SIM-DEPTH-PULL', 'SIM-PLACE-SETTINGS'],
    files: ['+src/systems/plants/moonRing.js', ...PLANT, '+test/moon-ring.test.mjs'],
    title: 'Inside the moon, what you let go of swings round and circles you',
    player: 'You throw a turret. It hits somebody, slows, comes back round and starts circling your ship. The next one does too, until you are flying a ring of them through a crowd.',
    design: 'Page: design/overhaul/world/blocks/ashfall.md, "After F". 1. This is go home from SIM-PLACE-SETTINGS, where home is a circle round the ship. An area sets it: how far it reaches, how many it holds, and how much slower the engine speeds up. Upper room 140, 4, 15 percent. Tunnel 220, 8, 30 percent. 2. A loose body slower than 60 inside the reach is pulled in with ordinary forces until it goes round at 55 out and about 140 fast. 3. A body on anybody\'s Rope is left alone, and so is a paid load. 4. A hit at 45 or faster breaks the ship and knocks that body out of the ring for two seconds. 5. Shove sends the whole ring outward at once. 6. Anybody can Rope a body out of the ring.',
    check: 'Get eight circling you. Do you go looking for people to fly them into, or wait for them to bump into it?',
    brief: PAGE + 'ashfall.md',
  }),
  row({
    id: 'CONTENT-MOON-TUNNEL', board: 'design', priority: 95, budgetMin: 150, dependsOn: ['SIM-MOON-RING', 'SIM-DEPTH-BANDS', 'CONTENT-DEEP-PLACES-OWNER', 'FX-CERES-HEADLIGHTS'],
    files: ['+src/systems/plants/moonTunnel.js', '+src/data/deepPlaces.js', ...PLANT, '+test/moon-tunnel.test.mjs'],
    title: 'A grey tunnel round a grey ball, with one strut to break and a crowd from both ends',
    player: 'You fly round the inside of a moon in a tunnel 180 wide. Crews come at you from both sides, and the way on is through a strut you have to grind down with what is circling you.',
    design: 'Page: design/overhaul/world/blocks/ashfall.md. Grey shapes only. Its floors, walls and roofs are a row in src/data/deepPlaces.js, the table CONTENT-DEEP-PLACES-OWNER makes. Never a second kind of floor. 1. At (3400, 700) in Ashfall, one level at -480: a solid ball r 200 inside a wall whose inner face is at r 380. Cut the roof away with cutAbove.js from FX-CERES-HEADLIGHTS. 2. One strut from ball to wall at the north side. It takes three hits from circling parts. 3. Twelve loose parts r 10, mass 60, spread round the tunnel. 4. Eight dummy ships in two bunches, one from each side of the strut. Two of them Rope parts out of your ring. 5. When the strut goes, the ball starts to turn and a forty second clock runs in the sound and the light, with nothing written on the glass.',
    check: 'Play it three times. Is there a moment where the ring, the walls and the crowd all matter at once?',
    brief: PAGE + 'ashfall.md',
  }),
  row({
    id: 'CONTENT-DARK-ROAD-LAMPS', board: 'design', priority: 96, budgetMin: 60, dependsOn: [],
    files: ['src/data/lamplighter.js', 'src/systems/lamplighter.js', '+test/dark-road-lamps.test.mjs'],
    title: 'The lamps at Sedna light each other, and you can stand one anywhere',
    player: 'You follow a string of lamps into the dark until it stops. Fish the missing ones out, stand them in the gap, and the road lights up all the way to the moon gate.',
    design: 'Page: design/overhaul/world/blocks/sedna.md. The keeper, six lost lamps and the saved lit record are built. 1. Move the row of slots onto the road in the page: fourteen poles, seven from (4000, -930) to (1000, -1480) and seven from (700, -1780) to (-860, -3990). 2. A lamp is lit while another lit one is within 520, all the way back to a gate. Break the string and everything past the break goes out, one at a time. There is no timer and no race. 3. Six poles are bare. A lamp weighs 20 and is a load: Rope one off its pole and it stays lit in your tow, stands where you let go, and hops onto a bare pole within 60. Thrown, it goes out until it stops. 4. Its light is real, one small light each, nearest eight only. 5. Move the keeper to (900, -1400), out of the radiation. 6. Every lamp\'s place is saved. Old saves: each lit slot becomes a lamp on its pole. 7. Cut its radio lines. 8. The built ships that drink the light come once three lamps are back, and a pole with one on it does not light.',
    check: 'Say nothing. Do they mend it, or do they move one to see what happens? Either is right. If they do neither, the lamps look like scenery.',
    brief: PAGE + 'sedna.md',
  }),
  row({
    id: 'CONTENT-LAST-BUOY', board: 'design', priority: 97, budgetMin: 90, dependsOn: ['SIM-KEPLER-NO-ENGINE'],
    files: ['+src/systems/plants/lastBuoy.js', 'src/systems/flightV3.js', ...PLANT, '+test/last-buoy.test.mjs'],
    title: 'A blink runs down a line of buoys to the edge of the chart, and past the last one nothing slows down',
    player: 'One light goes past you and away down a line. You follow it to the last buoy, cut the engine to stop, and do not stop.',
    design: 'Page: design/overhaul/world/blocks/eris.md. 1. Six buoys r 14 from (-505, 1928) to (-1840, 2612). The first is inside the 560 sweep. 2. Each time the built beacon at (-60, 1700) sweeps past the first, it blinks, and each next one blinks 0.4 seconds later. 3. One parked ship at (-2997, 3205) except on the final moon tow, nobody aboard, one yellow lamp that comes on when you are within 600. 4. An empty cradle on its nose, ready to hold a piece later. 5. Nothing on the chart past the last buoy. 6. Past a line through the last buoy, square to the row, and as far as the edge of the sector, ships and loose bodies lose no speed, the way SIM-KEPLER-NO-ENGINE does it. The engine and boost still work. Ease it in over 100. 7. What crosses out there is SIM-ERIS-DRIFT.',
    check: 'Put a tester at the beacon and say nothing. Do they keep going after the last buoy, and what do they do when they do not stop?',
    brief: PAGE + 'eris.md',
  }),
  row({
    id: 'CONTENT-CHIME-ROAD', board: 'sound', priority: 98, budgetMin: 90, dependsOn: ['SIM-CHIME-GIVES-IT-BACK'],
    files: ['+src/systems/plants/chimeRoad.js', ...PLANT, 'src/data/audioRecipes.js', '+test/chime-road.test.mjs'],
    title: 'Two rows of crystals ring when you touch them, and four seconds later they ring back',
    player: 'You brush one going by and it lights and rings. You think, how nice. Four seconds later it goes off like a cannon.',
    design: 'Page: design/overhaul/world/blocks/phoebe.md. The blow itself is SIM-CHIME-GIVES-IT-BACK. This is the road and the sound. 1. Two rows of eighteen still bodies r 14 at the places in the table, the second row half a step along, so each one faces the gap between two across the road. 2. Each has one note, climbing from one end to the other in a five note scale. How loud and how high is how much it is holding. Near its limit the note shakes. 3. It lights from inside by the same amount: dim, half, full. You read it from above as a four second fuse. 4. When it lets go, a flat fan of light straight across. Never a ring. 5. Broken ones are saved and never come back. 6. The music fades out on the avenue. 7. At most twelve notes sound at once. The oldest stops first.',
    check: 'Fly it with somebody behind you. Did you use it on them, and did you hear which one was about to go?',
    brief: PAGE + 'phoebe.md',
  }),
];

export const groups = [
  { id: 'world-moon', direction: 'You wake a stolen moon and tow it home, and the tow is proved first with a grey ball.', parts: ['SIM-MOON-TOW', 'SIM-MOON-RING', 'CONTENT-MOON-TUNNEL'] },
  { id: 'world-roads', direction: 'The space between places is empty on purpose, with something huge underneath and one thing worth stopping for.', parts: ['FX-BELOW-THE-ROAD', 'PLAY-METEOR-RIDERS', 'FX-SOARING-SKY', 'CONTENT-DARK-ROAD-LAMPS', 'CONTENT-LAST-BUOY', 'CONTENT-CHIME-ROAD'] },
];
