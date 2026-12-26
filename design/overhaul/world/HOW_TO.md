# How a block is written, and how it stays in step

A **block** is one part of the world you could build and play by itself: a place, a road, a Swarm room, or a thing that
runs through all of them. Each block is one page in [`blocks/`](blocks/). A page answers one question first: **what is
physically there?** Then what you do with it.

## The parts of a page

The top of the page is a small table (front matter). Every page has `block` (the file's name), `name`, `kind` (`place`,
`road`, `room` or `through`), `size` (`big`, `one idea` or `small` for a place, `room`, `road`, and `all` for a through
block), `state`, `hours` and `neighbours`. Places, roads and rooms also have `sector`, the id in the game's data. Two more are
for when you need them: `search`, other words the plans use for this place, and `chart: no`, which leaves it off the chart.

Then one sentence: what you do here that you can't do anywhere else. Then these headings, in this order, with these exact words:

| Heading | What goes in it |
|---|---|
| `## What it's made of` | How the place is laid out, in a paragraph or two, then the **pieces table** |
| `## What you do` | The first minute, then what a good player is doing there an hour later |
| `## From above, and behind your ship` | Two lines: what you do or see from above that you can't from behind, and the other way round. If the honest answer is nothing, say nothing |
| `## After F` | What happens to the thing you let go of. One rule, with the number to start from |
| `## What you see and hear` | Light, colour, the one big sight, the sound |
| `## What happened here` | Places only. A few plain sentences of its past, and things you could fly past that show it. Nobody tells you any of it |
| `## Who's there` | Who lives here, who fights you, how many, how they fight |
| `## What stays changed` | What your save remembers about this place |
| `## What it joins` | Its neighbours on the chart, what gets towed in and out, which story step happens here |
| `## First version` | The smallest thing worth playing, in grey shapes, and the question it answers |
| `## Plan jobs` | The **jobs table** |
| `## Still open` | What isn't worked out, plainly. `Thin:` in front of anything that needs another pass |
| `## Whose idea` | What the owner said, apart from what was proposed around it |

A `through` block uses the same headings where they fit, can open with `## What it is` when the idea has to come before the parts, and may swap `## What you do` for `## How it works` and
`## Who's there` for `## Place by place`.

### The pieces table

`| Piece | Where | Up or down | Size | Kind | What it's for |`

The map in [`maps/`](maps/) is drawn from this table, so keep to these forms:

- **Where**, in the sector's own coordinates (x east, z south, in world units): `120, -400` · `ring 520 round 0, 0, 24 of them` ·
  `line 0, 0 to 900, 0, 6 of them` · `path 0, 0 > 900, 0 > 900, 600` · `spread 400 round 0, 0, 12 of them` · `anywhere`
- **Up or down**: `0` is the level you arrive on. `-240`, or `-30 to -260`.
- **Size**: `r 22` for round things, `120 x 40` for the rest (x by z). Add words after a comma if it helps.
- **Kind**, one of: `won't move` · `throw it` · `breaks` · `carries you` (the four looks a player can read) · `takes it`
  (an area that does something to what you let go of) · `way through` (a hole, a lift, a gate) · `building` · `people` · `scenery`
- Add `(built)` after the name of anything that is in the game today.

For scale: the starter ship is 28 long. The Rope catches at up to 390 and winds a light catch in to
about 90. Set posts no more than about 250 apart, so a swing stays on the screen. The opening overhead view shows about 135 x 240, and
wheeled all the way out about 670 x 1,190. Behind the ship you see well past 1,000 ahead. A place has a radius of 3,500 to 5,500.

Numbers are places to start from. Nobody has flown any of this.

### The jobs table

`| Job | What to do with it | Why |`

- **Job**: a real id from [`fh2-jobs.json`](../../../plans/first-hour/fh2-jobs.json), or a new one from
  [`proposed-jobs/`](proposed-jobs/).
- **What to do with it** starts with one of: `use` (the list already says what this page wants) · `change` · `sooner, about N` · `later` · `hold` (wait for an
  answer) · `drop` · `replace` (this block does its work another way) · `new`.
- **Why**: read the whole job first, not only its title. If most of it is good, it's a `change`, and this cell says what stays
  and what goes. If another job waits on this one, name that job here and say what happens to it.

**No row on this page dispatches work.** The verbs describe what a designer would keep or change. The numbers are old sequencing suggestions. Only the [current foundation plan](https://github.com/coldshalamov/SpaceFace/blob/master/build_map.md) sets today's work. Keep the reasoning for a new idea in the block. Use [the design index](proposed-jobs/) for implementation detail that would get in the way there.

## Keeping it in step

From the top of the repo, on any system:

```
node design/overhaul/world/check.mjs              # what is out of step
node design/overhaul/world/check.mjs --unclaimed  # and open jobs about a place that its page never names
node design/overhaul/world/check.mjs --write      # and redraw the maps, the tables in README.md, and JOBS.md
```

It never changes the job list. What it says comes in three kinds:

- **Broken:** a page with a part missing or a row it can't read, a job missing from both the list and the proposals, two blocks that want opposite
  things from one job, a neighbour that doesn't name this block back, or a proposal with an unknown dependency. Fix all of these.
- **Out of step:** the job list has moved on. A job has landed, been cut, or been replaced by another. Change the page.
- **Waiting:** a job waits on one a block wants to drop, replace or hold, or is wanted sooner than something it waits on. Change
  a verdict, or name the other job in the Why cell and say what happens. Then the line goes away.

**When you change a block:**

1. Read the block, its neighbours, [the rules every place shares](blocks/ground.md) and any
   [ruling](../00_RULINGS.md) about it. A ruling wins over a block.
2. Change the page. Search the other pages for the piece or number you changed, since a few repeat it: [crowds](blocks/crowds.md),
   [the lump](blocks/haul.md) and [loads](blocks/loads.md) each have a table with a row for most places.
3. Look for jobs about it. This prints the id, number and title of each match:
   `node -e "for(const j of require('./plans/first-hour/fh2-jobs.json').briefs)if(j.priority!=null&&/tethys|train/i.test(j.id+j.title))console.log(j.id,j.priority,j.title)"`
4. Run the check, fix it, run it with `--write`, and open the map in `maps/` to see that nothing overlaps or falls outside.
5. Commit the page, the map, `README.md` and `JOBS.md` together.

**When a job lands or changes in `fh2-jobs.json`:** run the check. If the built thing differs from the page, the page is
wrong. Change the page to match what was built and mark the piece `(built)`.

**When the owner says something new,** do it the same day:

1. Put it in the **body** of the page, at the top if it's the heart of the thing, in their picture and close to their words. A quote in *Whose idea* is only the
   credit. That's how the alien got lost once: it was in the credits, and the page above it described something tamer.
2. Add a row to [OWNER_IDEAS.md](OWNER_IDEAS.md) with the exact words, the page, and whether it's kept, changed or open. If you changed or left out
   part of it, say so there.
3. If it goes against a ruling, leave the ruling, write both down, and put it in the README under what needs the owner's yes.

**When you have a better idea:** put it in the page and move the old one to *Still open* or delete it. Git keeps the old
one. Don't start a second document.

**One home per decision.** The foundation bible says how the ship, tools and first playable encounters work. This PR says what later places do with them. Replace weak passages here. The old version is in git. Mark a piece built only when the ordinary game route reaches it. The owner can agree to a design while its feel remains untested.

## How to review a place again

Start with the trip, without reading the previous verdict. Name what the pilot might want, what they notice and what they could do instead. Walk the approach with a full tow, a bad release and a return journey. Compare the next stop. If swapping the two names changes nothing a pilot would do, change a rule, a relationship or a route before decorating it.

Pick the consequential uncertainty. Compare the present design to a cheaper alternative using the same cast. Try taking something out. Describe what would settle the choice and what would make you reverse it. A chart, a calculation or a playthrough can disprove a claim within its reach. None can vote a place fun. If there is no new problem or evidence, leave the passage alone.

Change the block and its affected atlas passage or model entry in place. If a mechanism fails everywhere, give the foundation team one reproducible example in the **first sector or an early Swarm round**. For example, a laden ship losing its target while switching views belongs in the controls plan. Which Ceres cave exposes that fault stays here. No sector backlog comes along with the example.

When a place is actually chosen for production, compare its first playable route to the then-current build. Take only the still-missing work for that route into the normal plan. Never import this index as a queue, copy its old priorities, or retire live work on the strength of a proposal.
