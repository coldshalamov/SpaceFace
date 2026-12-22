---
block: open-space
name: Between places
kind: through
sector: none
size: all
state: proposed
hours: all of them
neighbours: helios, ceres, tethys, vesta
search: meteor, event, stranger
---

# Between places

Mostly nothing, on purpose, with something huge going by underneath you.

## What it's made of

Space here is one open sheet. You can fly from any place to any other without a loading screen, and a gate is only the
quick way. Between the gates of two neighbours there's usually 5,000 to 18,000 units of road. With your travel drive on
that's under a minute. Towing, you can't use the drive, and it's one to three. So the road matters most when you're
carrying something.

From above, the camera looks down. So nearly everything worth looking at has to be **under** you, in layers, and the deeper
it is the slower it slides. None of the deep things can be touched, and none of them costs a moving body.

| Piece | Where | Up or down | Size | Kind | What it's for |
|---|---|---|---|---|---|
| A planet | anywhere, one for each region | -4000 | r 2600 | scenery | Fills most of the glass from any height, and takes about half a minute to cross |
| Its ring, or a plain of ice | anywhere, near the planet | -900 | 6000 x 1400 | scenery | First a thin bright line ahead, then a floor to the horizon |
| Small meteors | anywhere, during a shower | -300 to -120 | r 4 | scenery | Three hundred at once, with their shadows on the ice below |
| Riders | anywhere, three to a shower | 0 | r 50 | carries you | Meteors that cross your level at 300. Rope one and it takes you and your load with it. |
| One thing to grab | anywhere, always one in reach | 0 | r 12 | throw it | A rock, a lost crate, a dead ship. Never just decoration |
| A dead ship on the road | anywhere, one road in four | 0 | r 40 | won't move | Something to swing off or hide behind |
| Road lamps | anywhere, along the busy roads | -20 | r 3 | scenery | Station lights far off, then these. Two on a quiet road, twenty near Helios |
| Rock stream (built) | anywhere, crossing Vesta's haul road | 0 | r 14 | throw it | Twelve rocks every two minutes |
| Storm, solar wind, meteors (built) | anywhere, at Veil, Vesta and Io | 0 | 720 x 600 | takes it | Weather. Solar wind pushes you and what you tow sideways |

## How it works

**The rule for an ordinary stretch.** At any moment there's **one thing moving, one thing to grab, and one thing far
off** you want to look at. If the screen has two of any of them, take one out.

**How often something happens,** out of ten trips between two places:

| What happens on the road | Flying empty | Carrying something worth having |
|---|---|---|
| Nothing but the view | 5 | 2 |
| Something small: a hauler, a wreck, a rock to ride | 4 | 2 |
| You get jumped | 1 | 6 |

On top of that, a big sight about one trip in five, and never the same one twice running.

**Your first trip from Helios to Ceres always has the shower** and never has a fight. It starts as you leave the city, or as
you come out of the gate if you took it. The edge of it knocks your travel drive out. Inside thirty seconds the first rider
passes 200 off, going your way, in reach for about four seconds. Two more follow, twenty seconds apart. After that trip,
showers are as rare as the rest.

**Loud then quiet.** After a crowd or a big place, the next road has no fight on it. After two quiet roads in a row,
something happens. Never put a fight and a big sight on the same road.

**The three big sights,** each about a minute:

- **Sunrise.** The edge of the light slides across the planet under you, and every mountain and station on it throws a
  long shadow.
- **The ring.** A thin line, brighter and brighter, and then you're over it and it's a road of broken ice wider than any
  place in the game. Your own shadow is on it.
- **The shower.** Hundreds of streaks under you, all one way. Three big ones come up to your level. You Rope one and it
  nearly pulls the ship out from under you. It's twice as fast as you can fly, whatever you're towing. Let go when it
  suits you.

**Weather** is a wall of colour you see from a long way off. In the solar wind, tow with your nose into it or go round. In a
storm nobody can see far, so it's a good time to carry something you shouldn't. It stays in its three places for now.

## Place by place

The plans have **ten events that run on a clock** in four places. They're good. But today
each one is announced on the radio, and you've said you don't like radio lines. So each gets one sound and one thing you can
see from across the place. The chart mark stays.

| Event | Where | How you notice it |
|---|---|---|
| The candle barge | Helios | One slow bell. Every ship stops where it is |
| The customs line | Helios | Five blue lamps in a row, sweeping toward you |
| The freight raid | Helios | Three ships leaving fast with something swinging behind them. No warning, as planned |
| The long change | Ceres | A hooter, and the two guards fly off |
| Rock rain | Ceres | Dust first, then stones. The best of the ten, and it's weather |
| The walkout | Ceres | The cranes stop |
| The ingot train | Vesta | Five glowing loads in a line, the slowest thing there |
| The blow-down | Vesta | A bell, then every loose thing jumps outward |
| The scrap bell | Vesta | Plates spinning off a dead freighter, and three ships racing for them |
| The big ship | Io | It should be one of the two fleets moving up, and not a visitor |

At most one runs at a time in a place, and none in your first twenty minutes. That's built. The other places don't need
events.

## After F

Here nothing takes it. It keeps going, slowly loses speed over about ten seconds, and stays where it stops until you come
back or somebody picks it up. This is the plain rule that every place breaks.

## What you see and hear

- **Light:** one sun, low, from one side. Each region has its own planet colour, so you know roughly where you are.
- **Sound:** your engine and very little else. The music thins out to one held note after ten seconds of nothing.
- **What's empty is really empty.** No dust, no signs, no chatter.

## What stays changed

Your load and your own lost ship stay where you left them on a road, with your pointer leaning at them. Other wrecks are
gone once you leave. The moon leaves its shadow on whatever ground you left it over, and that ground is dark from the
road too.

## What it joins

Everything. **[Loads](loads.md)** decide who comes after you, **[dogfights](dogfights.md)** is what happens when they
do, and the roads with a sight of their own are [the weighbridge](dione.md), [the wake](triton.md), [the
flock](orcus.md), [the chimes](phoebe.md), [the dark road](sedna.md) and [the last buoy](eris.md).

## First version

The road from Helios to Ceres: one planet, one ring, one wreck, and the shower on the first trip. **The question:** do you
Rope a rider without being told? Then, on a trip with nothing to do, does anybody wheel the view out and look?

## Plan jobs

| Job | What to do with it | Why |
|---|---|---|
| FX-BELOW-THE-ROAD | new | Planet, ring and sunrise under one road |
| PLAY-METEOR-RIDERS | new | The shower, three big ones you can Rope, and the first trip that always has them |
| LOAD-PLANETS-WHEN-SEEN | use | Planets only load when you're going to see them |
| FX-HELIOS-ONE-SKY-SHADER | use | One sky for every place, with its own colours |
| PLAY-ROCK-RAIN | change | Keep it all but the announcement, and do it first of the ten |
| PLAY-CANDLE-BARGE | change | The bell and the stopped ships say it. Cut the lines |
| PLAY-CUSTOMS-COMB | change | You tow the smuggler one way or the other. No lines needed |
| PLAY-SPINE-GRAB | change | The same three ships that jump you on the road |
| PLAY-LONG-CHANGE | change | The hooter says it |
| PLAY-REFINERY-WALKOUT | change | The stopped cranes say it |
| PLAY-INGOT-TRAIN | change | Cut the lines |
| PLAY-BLOW-DOWN | change | The bell says it |
| PLAY-SCRAP-BELL | change | The bell says it |
| PLAY-THE-WAKE | change | Make the ship one of Io's two fleets |
| CONTENT-WORLD-EVENT-BELLS | change | Sooner than the events, and it replaces the radio calls |
| FX-WORLD-EVENT-LAMPS | use | How you see an event from far off |
| FX-WORLD-EVENT-LOADS | use | Things you Rope should look like what they are |
| FX-GATE-TRANSIT | use | A gate throws you out fast at the other end |
| FX-MUSIC-ARRANGEMENT-ADVENTURE | use | A tune for each place, and the drums only when there's trouble |
| SIM-STRANGER-LANE | drop | Roadside talking scenes. The twenty scenes and the letters that hang off it go too. Most of this one is already written and not committed, so tell whoever has it |
| SIM-VIGNETTE-RACE | drop | Two endings for each of those scenes. Nothing else uses it |
| SIM-VIGNETTE-PAYS | drop | What those scenes pay |
| CONTENT-STRANGER-LETTERS | drop | Letters from people you met on the roadside |
| FX-STRANGER-PROP-BODIES | drop | Props for those scenes |

## Still open

- Whether you can use the travel drive while towing. I've assumed not. If you can, roads are too short to be jumped on.
- Every place needs its own planet and there are painted ones for only some. Two or three regions sharing one is fine.
- The big riders are r 50. Anything r 60 or more knocks your travel drive out when you pass it, so they mustn't grow.
- Thin: what weather is for. Nothing here makes you plan a trip round it.

## Whose idea

**The owner's:** "fill our areas in the game we have with enough empty space with maybe some visuals and meteor showers or
something to give that 'wow' feeling when soaring in space". Also the dislike of radio lines. **From the plans:** the ten
events and the rock stream. **Proposed around it:** the layers underneath, the riders, one thing of each kind, how often.
