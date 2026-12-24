# Ships, rooms and things

### SHIP-01 What makes a hull ours?

**Decision.** One outline, one moving part that ticks, one repair that does not match. It reads from straight above at 30 pixels. The nose is obvious. Every player hull shows its winch.

**Why.** You see it small for hours and large for seconds.

**Check.** A flat black sheet of every ship. A stranger tells friend from foe and front from back.

**Now.** Partly — the forge kit and hull sheets are live. Rows DRAW-HULLS-FEW-MATERIALS and FX-SHIPS-READ-ON-THE-DECK open.

**Picture.** Yes: P16

### SHIP-02 How does a ship carry its history?

**Decision.** It shows its cards (extra barrels, plates, a longer drum), its damage and its tally marks. On the charge sheet it is photographed as it died.

**Why.** The build is something you can see, not a list.

**Check.** Two ships at round 12 look like two people's ships.

**Now.** Partly — rows FX-LOAD-SHOWS and FX-PUNK-PIT-TALLY open.

**Picture.** Yes: P15

### SHIP-03 Do enemies look like their job?

**Decision.** Yes. The Lancer is a spike, the Bruiser a plate with a ship behind it, the Dart a lit fuse. Role shows in outline, faction in paint, threat in one hot light. A recoloured hull is not a new enemy.

**Why.** Reading the fight starts before anyone moves.

**Check.** Name the job from the outline.

**Now.** Partly — picket hull landed. Rows FX-GHOST-HULL, FX-TETHER-RAIDER-HULL and FX-ZEALOT-HULL open.

**Picture.** Yes: P7

### SHIP-04 What is a place?

**Decision.** A place is what happens after you let go. Foundry: it lands in a machine. Lagrange: it goes round and comes back. Cryo: it never stops, and then it shatters. A new place that does not change that sentence is not new.

**Why.** The verb is ours, so the place should answer it.

**Check.** One line on every place's page, filled in.

**Now.** Partly — three rooms are live, `docs/systems/swarm-arenas.md`. See RUN-05.

**Picture.** Yes: P11

### SHIP-05 How do things tell me what they do?

**Decision.** Four looks, everywhere. **Won't move**: still, with a bright worn band at Rope height. **Throw it**: always turning, faster if lighter (a turn in 8 s light, 20 s middling, 60 s heavy). **Breaks**: amber cracks and a lamp once a second. **Carries you**: a steady row of white lights. The ground never uses pointer blue or enemy red.

**Why.** One glance answers "can I use that?"

**Check.** Point at ten things. Say what each does before touching it.

**Now.** Not built — a proposal in PR #1368, adopted here. No row yet.

**Picture.** Yes: P8

### SHIP-06 How big are loose things?

**Decision.** Small: radius 6 to 12, mass 4 to 36. Middling: 12 to 18, 36 to 150. Big: 18 to 24, 150 to 500. Nothing between 500 and rooted. Posts are radius 14 on a wide foot. Size must look like weight.

**Why.** Three sizes can be learned. Thirty cannot.

**Check.** Players guess TOW or ANCHOR right nine times in ten.

**Now.** Partly — live rocks fit most of it, `src/data/swarmArenaMass.js`.

**Picture.** No

### SHIP-07 What is the Foundry?

**Decision.** An enclosed hall under gravity, 5,200 by 4,000, with presses that fall in turn, orange pools and cold gaps, struck steel and no blue glow. Its verb is feeding a machine. Later its floor gives way at round 10 to a lower hall. Build the floor as one loose grey plate in round 3 at (310, 600) first, and go on only if someone says "wait, the floor?"

**Why.** The strongest room is one that changes because of you.

**Check.** One plate, one clip, one reaction.

**Now.** Partly — the hall is live, `src/data/foundryHall.js`. The floor idea is a proposal in PR #1368 and waits for the owner's yes.

**Picture.** Yes: P24

### SHIP-08 What is Lagrange?

**Decision.** A freight yard round a dead star's core. Blue-white and black, everything on long curves. A slingshot band from 350 to 750 out throws what you let go 1.6 times faster, once, 1,400 at most. The core eats what you feed it and pays, grows from radius 60 to 155, pulls harder, and lets go in one great shove when full. Only the pilot can feed it the last piece.

**Why.** The room that makes a throw smarter than you were.

**Check.** Let go while circling. The haul comes round and hits something.

**Now.** Yes — the sling, the once-round throw and the star's numbers are `src/systems/lagrangeCrucible.js`, feeding and the shove are `src/systems/lagrangeStar.js`, and the well and star are drawn by `src/render/arenaSets/lagrangeWell.js`.

**Picture.** Yes: P11

### SHIP-09 What is Cryo?

**Decision.** A frozen graveyard, pale and nearly silent, one warm engine far off, floor dark and slightly green so your blue line still wins. Nothing slows until it hits. Frozen ships stick, and burst into splinters. Proposal to test in grey: ice in squares over black water that a heavy burst breaks, with one lane always safe.

**Why.** The room where a small push goes a long way.

**Check.** Let go of three. They cross the whole picture.

**Now.** Live in `src/data/cryoLevel.js` and `src/render/arenaSets/cryoIce.js`. A frozen convoy lies under black ice. Throws score long frost tracks and a shatter stars the ice. The shelf stays intact. SIM-SHATTER-LEAVES-A-HULL is separate.

**Picture.** Yes: P11

### SHIP-10 Is the room alive?

**Decision.** The crowd is lamps on the crane rails. They lean toward a growing ball, stamp in time from five aboard, swing about when it lands and hold still when you miss. Feet on steel, no faces and no cheering.

**Why.** Someone is watching, and they want what you want.

**Check.** Turn the music off. The room still reacts.

**Now.** Not built — rows FX-ARENA-REACTS and FX-TORCHES-FIND-THE-HAUL open.

**Picture.** Yes: P2

### SHIP-11 What about the launch totem?

**Decision.** A winding post is a proposal for the [world PR](https://github.com/coldshalamov/SpaceFace/pull/1368). Once the basic swing works, try two 550 WU apart. Rope a lit one. It winds for 1.5 seconds, the line draws a launch arrow and F sends you along it. Leave a safe way to abort. One is lit at a time, then dark for 30 seconds as a first experiment. Keep the first lessons clear.

**Why.** A thing with one obvious use that gives you a new line through the pack. It could also steal the swing's job.

**Check.** Players use it by choice after the first time.

**Now.** Built — `src/systems/launchTotem.js`, from round 7: two in the Foundry (550 apart, both lit until used) off one plain worn post, two each in Lagrange and Cryo. Not yet played by hand.

**Picture.** Yes: P12

### SHIP-12 How do we fill empty space?

**Decision.** Give the gap a purpose. At a berth a work light, a tug making way and the scale beyond it can lead the eye through a crowd. On a night crossing let only the light survive. Under a deck the headlamps can catch the way out one rib at a time. Keep space to turn with a load unless a narrow passage is the point.

**Why.** A working tug tells you where the carrier can fit. A glowing crate in every gap makes it harder to see either.

**Check.** Approach carrying a wide load, come back from the wrong side and change view. Can you predict where the other pilot will go? Can you tell where to turn, where to dive and when a gap is too small? Remove the least useful motion and try again. Keep the simpler scene if it says as much.

**Now.** Test the shared rule in Helios. Later landmarks and FX-SECTOR-WONDER live with world planning.

**Picture.** Yes: P21

### SHIP-13 How do we stop everything looking new?

**Decision.** Dents where things hit, oil where things turn, soot where things burn. Damage in the room stays for the run. Clean paint belongs to the law.

**Why.** Use is the story.

**Check.** A still at round 9 shows the fight you had.

**Now.** Partly — wreck pieces stay on the floor. Rows FX-FOUNDRY-FLOOR-PAINT and FX-PUNK-FOUNDRY-ANSWERS open.

**Picture.** Yes: P8

### SHIP-14 Do ships fly the same in both doors?

**Decision.** Yes: same physics, mounts and base hull. The Pit lends you stronger plate and guns as house gear, and shows the real totals. Each ship's own rule is in SHIP-16. None gets its own haul rules, and none ever adds speed to a load on F.

**Why.** What your hands learned in one door is true in the other.

**Check.** Same fitted ship, both doors, eyes on the hull only.

**Now.** Partly — shared hulls are live. Loan factors are in `src/data/swarmStarterProfiles.js`. The work ships' moves are rows PLAY-HULL-REACH and its neighbours.

**Picture.** Yes: P16

### SHIP-15 What makes it mine?

**Decision.** One fitting that changes the outline, an engine voice, scars, tally marks and a paint you earned. Badges never cover the drum. Paint, name and portrait change nothing in a fight and are never sold for real money.

**Why.** You should know your ship in a crowd of its sisters.

**Check.** Pick yours out at 50 pixels.

**Now.** Partly — paints and decals are live. Row CONTENT-EARNED-PAINTS open.

**Picture.** Yes: P16

### SHIP-16 How are the ships different to fly?

**Decision.** Seven ships, each with one rule you feel in five seconds, and each a different way to earn the throw. **Hitch**: the winch bites and swings you. **Mule**: a steel wedge; the centre tooth fires ships down the lane, the cheeks peel them into their friends. **Shiv**: the burn locks your course while the nose turns, so you shoot backwards. **Pelican**: kicks out a pod and jumps ahead. **Hornet**: letting go launches you. **Drifter**: clamps what it caught to its nose. **Saucer**: goes where you point and stops dead. Rules hang on `derived.signature`, never on a ship's id. Nobody adds speed to the haul on F.

**Why.** A ship that differs by three numbers is a paint job.

**Check.** Black out the model. Five seconds of footage still tells you which ship it is.

**Now.** Being built, in that order. Later hulls keep their old handling until these seven are great.

**Picture.** Yes: P16
