# The world, block by block

**"… a fun physics playground vibe with crimsonland/freelancer swarm/dogfight combat."** That's the owner's own line for it, and
everything here hangs off it.

**Design for the rest of the launch game.** The ship, the engine, the first sector and the early Swarm fights get built from [the foundation on master](https://github.com/coldshalamov/SpaceFace/blob/master/build_map.md). Keep working there if that's your job. This PR is where the rest of the world can change while the feel of the game settles.

**Reviewing the world?** Pick a [trip](atlas/README.md). Read the [limits and local character](FRAMEWORK.md), then follow it through a mistake and a return journey. [Improve the route in place](HOW_TO.md#how-to-review-a-place-again). The [design index](proposed-jobs/) keeps the previous review's implementation ideas out of the job picker. Nothing here adds work to a foundation milestone.

The owner's ideas are marked under *Whose idea*. `agreed` records a direction. `(built)` marks an existing piece. Neither means the proposed route around it has been played.

## Fly the routes

![A lump of eight let go through the middle of a crowd](atlas/art/letgo.webp)

**What changed in the second pass, 22 December evening:**

- **[Strange cargo](blocks/strange.md).** Seven things keep their home's trick wherever you tow them. It's the answer to a chart of twenty-five separate rides.
- **[Everybody has a Rope](blocks/ropes.md)** and **[harpoons](blocks/harpoons.md).** Where the jokes, the frights and the trouble come from.
- **Three places that had no page:** [the catchers](blocks/rhea.md) at Rhea, [the post office](blocks/proteus.md) at Proteus, [the long pull](blocks/haumea.md) at Haumea.
- **Five weak roads rebuilt** round a decision: [Sedna](blocks/sedna.md), [Orcus](blocks/orcus.md), [Phoebe](blocks/phoebe.md), [Eris](blocks/eris.md), [Dione](blocks/dione.md).
- **[What a throw really does](atlas/research.md#what-a-throw-really-does),** measured. A starter ship can't sling anything over 100, so pages that asked it to were changed, and [climbing](blocks/ground.md) is your nose and not a lift.
- **[The empty road](atlas/research.md#the-empty-road).** Where to compare a shorter leg with a better reason to fly the long one.
- **Three invitations on arrival.** A press casting light under the [Foundry](blocks/foundry.md) floor, a stone curving toward Lagrange's core and a hulk bobbing in Cryo ice. They can all wait for the pilot.

Open the [flight atlas](atlas/README.md) for **all 25 Adventure sectors, the first claim and three Swarm rooms**.
Pick a sector to see the people who work there, where to throw something, what is under the floor and what changes on the way back.
The original block maps give coordinates. Use the atlas for the later route proposals, including where they change a clearance,
a control or a boss order. None of the concept paintings are screenshots.

![The open pass and galleries of Ceres above, the gate run at Vesta below, seen from overhead and chase](atlas/art/ceres-vesta.webp)

- [Two hands, two views](atlas/flight.md) covers the alien sight, glass Rope and flying back to overhead under a bridge.
- [How much fits](atlas/research.md) gives local density ranges, worked layouts and a play study. [The Plow, bank and launch post](atlas/tools.md) are the first setups.
- [All 30 rounds in each room](atlas/swarm.md#round-by-round) sit beside [the model list](atlas/models.md) and [the concept art](atlas/art/README.md).
- [First things to try](#what-to-try-when-the-foundation-is-ready) pairs each uncertain idea with one small playable test.

![The chart](maps/world.svg)

**Where to go**

- **Building something?** [Read this first](READ_FIRST.md). It's what makes the game fun, and what we got wrong.
- **Inventing something?** [Room to invent in](FRAMEWORK.md), and [the loose ideas](LOOSE_IDEAS.md) to start from.
- **Looking for something the owner said?** [Every idea and where it lives](OWNER_IDEAS.md).
- **Changing a page?** [How a block is written](HOW_TO.md).

## The game in one minute

**You and an alien.** You find a neon alien nanobot swarm in a dead ship. It bonds with your ship's computer, and it's your
pointer: it targets for you, it turns into whatever you need, and the Rope is made of it. You fly the ship with one hand and it with the
other, and the two of you twirl round each other as you go. The owner is considering making the pair of you the concept of the whole
game.

There are two ways in. **Swarm** is thirty rounds in one room. **Adventure** is the open world: 25 parts of a chart you fly
between. They share the same ship, the same Rope and the same fight.

You shoot a hole in the crowd, Rope a wreck and swing it. Dead ships stick to whatever you're swinging, so soon it's a lump
of six. Your powers (Pull, Shove, Pin, Bomb, Plow) run out. You boost away dragging the lot, press F to let go, and it goes through the crowd and out the
other side. Everything else sets that up, varies it, or gives you a rest from it.

**The totem.** A glowing post you can't miss. Tether it and you spin faster and faster with lightning coming off you, and nobody can touch you. Your
alien turns into an arrow. Point, let go, and you go through them like super sonic. The best way in is on the run: out of powers, everybody after you,
boost, swing off something, throw yourself at the totem, and come back through the lot of them.

**F always lets go. What happens to the thing after that depends on where you are.** What you throw flies flat and hits first.
When it misses or slows down, the place takes it: it falls, it rises, it flies home, it takes root, a train carries it off, or
every gun turns to look at it. **Seven things don't forget.** They do their home's trick wherever you take them, and so does everything stuck to them.

**Two kinds of fight.** A crowd, from above, which is one thing however many are in it. A dogfight, from behind your ship,
against three to five ships or one very good one.

**Two views, laid out for both.** From above you read a place and throw things at it. Behind your ship you fly into it: down into
caves with your headlights on the rock, into docking bays, along a trench with the walls whipping past, up a shaft a thousand deep.

**And room to soar.** Between places there's a planet turning under you, a ring of ice you skim at full speed, the sun coming up over the edge, and now and then a
meteor shower with rocks big enough to Rope and ride.

**The story is a tow.** Somebody took a moon and made it into a ship, and your alien is a piece of it. The stolen moon comes from the plans and the
rest of that is ours, laid over the owner's idea. You find it, wake it, and on
the last night you tow it home through the city you started in, with everybody after you.

## The blocks

<!-- made by check.mjs: blocks -->

### Places, in the order you would reach them

- **[The city](blocks/helios.md):** You fly over the roofs in daylight, and whatever you drop goes down to people who'll sell it back to you. *From about hour 0, 2 parts not worked out.*
- **[The mountain](blocks/ceres.md):** Drop down a shaft into the dark with your headlights sliding along the inside of the cave, and smash your own way through the walls. *From about hour 1, one part not worked out.*
- **[The river of metal](blocks/vesta.md):** Fly a trench flat out with the gates dropping behind you, and shove whoever's chasing you into the metal. *From about hour 2, one part not worked out.*
- **[The free-for-all](blocks/hyperion.md):** One rock, eight or more people trying to tow it, and nobody's allowed to shoot. *From about hour 3, one part not worked out.*
- **[The railway](blocks/tethys.md):** Rope a train, take its speed, and let go when it's pointing where you want to be. *From about hour 3, one part not worked out.*
- **[Your rock](blocks/your-rock.md):** Where you let go of something is where it stands, so the place you defend is the place you dropped it. *From about hour 3, one part not worked out.*
- **[The stones](blocks/pallas.md):** Rope a stone out of the pattern, let go, and it flies home through whatever is in the way. *From about hour 4, one part not worked out.*
- **[Between the warships](blocks/io.md):** Throw something into the crew behind you, and two fleets open fire on it. *From about hour 6, 2 parts not worked out.*
- **[The breakers' yard](blocks/eunomia.md):** Dead liners stand on end in a row like dominoes, and you're paid for how many go over from one pull. *From about hour 6.*
- **[The dust](blocks/nyx.md):** Move and you draw a white line anyone can follow. Stop and you're gone, and so is whatever you let go of. *From about hour 6, one part not worked out.*
- **[The gardens](blocks/charon.md):** Let something go over a bed, and in ten seconds it's a post you can swing off. *From about hour 6, one part not worked out.*
- **[The hanging ships](blocks/sker.md):** Break a chain and a whole ship comes down on whoever didn't look at the floor. *From about hour 6, 2 parts not worked out.*
- **[The town under the ice](blocks/nereid.md):** Take a house off the ceiling, turn it the right way up, and let it float into its new street. *From about hour 6.*
- **[The catchers](blocks/rhea.md):** Red-hot bales of dead ship come flying out of a chimney, and you catch them on your Rope and build a town out of them. *From about hour 7.*
- **[The long pull](blocks/haumea.md):** There's a crack nobody's found the bottom of. You leave something down it on a line, and when you pull it up there's more tied on than you sent. *From about hour 7.*
- **[The post office](blocks/proteus.md):** Throw a parcel at a hole in space, and it swings round and comes down in the right bell on the other side. *From about hour 7, one part not worked out.*
- **[The moon](blocks/ashfall.md):** Go down inside a dead moon until everything you let go of swings round you, then break the last four struts and get out while it leaves. *From about hour 10, 2 parts not worked out.*
- **[The Bolus](blocks/bolus.md):** Fly down the throat of something alive, with its muscles pushing you along and a gate of flesh that opens on a beat. *In the game, from about hour 11, one part not worked out.*
- **[The dead canyon](blocks/kepler.md):** Your engine stops, and you get to the far end on the speed you came in with, what you swing off and what you throw. *From about hour 11.*
- **[The surf](blocks/veil.md):** A star goes off every forty seconds, and you ride the front of the wave from the middle to the edge. *From about hour 11, one part not worked out.*

### The three Swarm rooms

- **[The Foundry](blocks/foundry.md):** You choose which machine kills the boss, the floor breaks under it, and you follow it down. *One part not worked out.*
- **[Lagrange](blocks/lagrange.md):** Feed the core until it's full, and it throws everybody in the room against the walls at once. You pick the moment.
- **[Cryo](blocks/cryo.md):** Break the floor under them, and throw what comes back up. *One part not worked out.*

### Roads, each with one thing to see

- **[The weighbridge](blocks/dione.md):** Drop something heavy on one end of an old scale, and whatever's on the other end goes flying, you included. *From about hour 3.*
- **[The wake](blocks/triton.md):** A groove in the ice as wide as a moon, and everything in it goes twice as fast. *From about hour 6, one part not worked out.*
- **[The chimes](blocks/phoebe.md):** Hit a crystal and it keeps the blow for four seconds, then gives it back just as hard. *From about hour 8.*
- **[The dark road](blocks/sedna.md):** Everyone out here follows the lamps, and you can pick the lamps up. *From about hour 8.*
- **[The last buoy](blocks/eris.md):** Past the last buoy nothing ever slows down, and all the cargo anyone's ever lost out there is still going by. *From about hour 8, one part not worked out.*
- **[The flock](blocks/orcus.md):** An old machine will fetch anything you teach it is missing, from anywhere, straight through whoever's in the way. *From about hour 11.*

### What runs through all of them

- **[Being jumped, and the good pilots](blocks/dogfights.md):** Somebody gets a Rope on your load, you let them have all that weight at once, and then you go after them. *One part not worked out.*
- **[Between places](blocks/open-space.md):** Wheel in behind your ship and soar, with a planet turning under you and, if you're lucky, a meteor shower pouring past on every side. *2 parts not worked out.*
- **[Crowds](blocks/crowds.md):** A swarm is one thing: you wear a hole in it, split it, bunch it or punch through it, and never count it. *2 parts not worked out.*
- **[Everybody has a Rope](blocks/ropes.md):** Nobody else out here has a different set of rules, so what you do to them, sooner or later, somebody does to you.
- **[Harpoons](blocks/harpoons.md):** The police fire steel lines into your hull and lean back on their engines, and you get heavier and heavier until you do something about it.
- **[Loads](blocks/loads.md):** What you carry is on your Rope where everyone can see it, and each kind flies differently. *One part not worked out.*
- **[Ships, pieces and guns](blocks/ships.md):** Everything you get changes what you do with your hands, and nothing you get is only a bigger number. *One part not worked out.*
- **[Strange cargo](blocks/strange.md):** A few things keep behaving the way home taught them, wherever you take them, so you leave each place with a new trick on the end of your Rope.
- **[The launch totem](blocks/totem.md):** Rope it, spin until you're a blur nobody can touch, point, and get fired through the crowd like a cannonball. *2 parts not worked out.*
- **[The living pointer](blocks/pointer.md):** Your cursor is a neon alien nanobot swarm that bonded with your ship's computer, and the two of you fly as a pair. *2 parts not worked out.*
- **[The lump](blocks/haul.md):** Dead ships stick to whatever you're swinging, and you choose when to let the whole thing go. *One part not worked out.*
- **[The moon's way home](blocks/story.md):** You find an alien that bonds with your ship. It turns out to be a piece of a stolen moon, and you tow that moon home with everyone after you. *3 parts not worked out.*
- **[The rules every place shares](blocks/ground.md):** Look at anything in the game for half a second and you know whether to swing off it, throw it, break it or ride it. *One part not worked out.*

<!-- end blocks -->

## What to try when the foundation is ready

Each line is a way to find out whether more of that idea is worth making. Choose the piece that answers a live question. These examples carry no scheduling priority.

| What needs to work | Smallest useful comparison | What would change the design |
|---|---|---|
| [One pack and one swing](atlas/swarm.md) | The same opening played cautiously, boldly and after a miss. Keep the lone crate and the second rush separate. | If the pilot can't act or recover, repair the approach and the warning. If a successful throw seems accidental, make its path and aftermath clearer. |
| [Two hands](atlas/flight.md) | While towing, move the pin, mark a ship, switch view and release. Try the same move with a stick. | Any drift, stolen steering or lost release takes precedence over particle effects. |
| [Power as a tool](atlas/tools.md) | In a later fight, use the Plow to sweep a seam into mines, bank a shot off one plate or miss a post and release early. | A tool worth exporting leaves an obvious opportunity a player seeks out again. Change reach or the sightline before raising damage. |
| [Three rooms](atlas/swarm.md#round-by-round) | Let one machine through the Foundry floor, feed one pulse at Lagrange, recover one bad throw from Cryo. | If the same throw works unchanged in all three, change the consequence. Keep scored play planar. |
| [Free flight](blocks/ground.md) | Take a loaded shortcut beneath a lip, switch back under cover, drop and recover the load. Repeat in open space. | Keep one world. Fix mismatched aim, occlusion, pursuit or clearance in the shared system before repeating a cave. |
| [A place you remember](FRAMEWORK.md) | Interrupt a working tug, leave by another gate and come back after a save. | The same crew and load should tell you what became of them. A missing consequence needs better staging before it needs more NPCs. |
| [A trick worth bringing home](blocks/strange.md) | Take one Pallas heart to a second sector. Compare the same job with ordinary scrap. | If it never changes a choice on the second trip, reconsider the other six cargo types. |
| [A road worth keeping](atlas/research.md#the-empty-road) | Compare the same arrival at today's spacing, with one shorter leg, and at full length with existing traffic doing visible work. | Keep distance when it gives time for anticipation, navigation, recovery or a decision. A smaller number alone settles nothing. |

Commission a unique model when its [silhouette and purpose](atlas/models.md) survive the route. Use the existing kit everywhere it tells the same story.

## What needs the owner's yes

The owner settled three on 22 December. **Two views:** behind your ship you fly up and down, anywhere in Adventure. **Police:** [harpoons](blocks/harpoons.md), and not a lump of iron. **The ending** doesn't matter
yet, so [the moon](blocks/story.md) stands, the old second half stays parked, and nobody should spend time on either.

**No compulsory chatter.** On 22 December the owner said "Nobody really cares about these squawk things or pilot names." Show people at work. Keep radio complaints off the haul. Try the other rooms' machines before committing to their round plans.

Open design questions for this PR follow. Existing [foundation decisions](https://github.com/coldshalamov/SpaceFace/blob/master/design/bible/README.md) govern the running game until deliberately changed.

- **The store line "They complain the whole way"** has nothing behind it now. It needs a new second line.
- **The older controller preset turns the ship with the right stick.** The [new design](atlas/flight.md) follows the owner's
  22 December brief for independent right-stick aim in both views. Preserve existing players' bindings.
- **An Adventure fight is a handful of ships.** Still true on the road. In ten places you choose to go to, there's a
  [crowd](blocks/crowds.md) of eight to fifteen.
- **Whether you and the alien are the concept of the whole game.** The owner is considering it. [The pointer](blocks/pointer.md) says what a yes
  would mean.
- **A lump with a [strange thing](blocks/strange.md) in the middle doesn't burst in empty air.** The hit sheet says every lump does, after two and a half seconds. This is the one exception we want.
- **Moving a gate.** [Try one arrival](atlas/research.md#the-empty-road) before changing a network. Keep the six open roads and the last tow long.
- **[The launch totem](blocks/totem.md)** first shows up in round 7. It's in line with the free ten rounds, after the five strangers.

Planning the world separately lets the foundation settle first. The aim is one game at launch. No separate purchase or release calendar is implied.

## What's weak

- **Nobody has flown any of it.** Throw and fall probes measure motion. The road survey measures gaps between marks on a map. Whether any of it is *fun* hasn't, and more paper won't tell you.
- **Funny on a page isn't funny.** [Everybody's Ropes](blocks/ropes.md) are the riskiest joke here. One grey thief who won't let go would settle it in an afternoon.
- **[Harpoons](blocks/harpoons.md) could be miserable.** The owner's worry, and a fair one. The page has rules for how often, and what to take out first.
- **Strange cargo could be a gimmick.** If people use one once and leave the next, it is, and the whole second pass leans on it.
- **Does anyone care about the [tug at Helios](blocks/helios.md)?** Its missing fork and the turns it gives up should be enough to recognise it later. If nobody does, change the encounter before adding dialogue.
- **The size of it.** Built to the full, this is years. Every block has a small first version for that reason.
- **Hours 6 to 10** rest on ordinary fights and loads being good, and paper can't say whether they are.
- **A moon over a city** will remind people of another game. What's different is that you tow it.
- **The bosses.** Four of the six turn up in all three rooms.
- **Crowds in Adventure** haven't been timed on the owner's laptop.

## Using and changing this

- [HOW_TO.md](HOW_TO.md) says how a block is written and how it stays in step with the plans.
- [JOBS.md](JOBS.md) lists every job a block names, and what it wants done with it.
- `node design/overhaul/world/check.mjs` says what's out of step.

This folder holds what the world is. [`fh2-jobs.json`](../../../plans/first-hour/fh2-jobs.json) stays the one work list, the
[rulings](../00_RULINGS.md) win over anything here, and [the game](../01_THE_GAME.md) is still the owner's own description of it.
