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

**What the number means.** Lower comes sooner. The [hit-game sheet](../../../plans/first-hour/briefs/dir.hit-game.md),
section 1, ties the numbers to its milestones: 1 to 9 is the first swing, 10 to 19 five strangers, 20 to 39 the free ten rounds,
40 to 59 Swarm on sale, 60 to 89 Adventure's first hours, 90 and up everything after. So every Adventure job here sits at 60 or later, and the tests of
rooms two and three sit at 40. Moving one under that needs the owner's yes. Nothing here goes under 10, apart from drawing the living pointer. 100 means held. When a job moves up, the queue pulls up
every job it waits on as well.

## Keeping it in step

From the top of the repo, on any system:

```
node design/overhaul/world/check.mjs              # what is out of step
node design/overhaul/world/check.mjs --unclaimed  # and open jobs about a place that its page never names
node design/overhaul/world/check.mjs --write      # and redraw the maps, the tables in README.md, and JOBS.md
```

It never changes the job list. What it says comes in three kinds:

- **Broken:** a page with a part missing or a row it can't read, a job that isn't in the list, two blocks that want opposite
  things from one job, a neighbour that doesn't name this block back, a new job the director's tool would refuse. Fix all of these.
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

**When another page describes a place too,** such as a design bible or a new study, keep the layout, the pieces and the numbers
here and link to them from there. If the two disagree, change whichever is wrong the same day. A place shouldn't have two homes.

**A new block** is a new page in `blocks/`. Copy the shape of [the stones](blocks/pallas.md), and add it to the neighbours of each
place it joins.

**The `state` line** says how far a block has got: `proposed` (nobody has agreed to it), `agreed` (the owner said yes),
`building`, `in the game`. Only the owner's own words move a block from `proposed` to `agreed`. A proposed block is the
plan, and it's still an idea to argue with. Build its jobs when their number comes up, in plain grey first, and stop if it's dull.

## Putting a change into the job list

On 22 December the owner asked for the repo's plans to match these pages. Every verdict went into the list that day, and every new
job with it. Nearly every row says `use` now. `drop` and `replace` stay on the page to say what was retired and why, and `hold` marks a job at 100.

For the next change, new jobs wait in `proposed-jobs/`, in the form `scripts/fleet/fnd-add.mjs` reads (its
first lines explain the fields, and `+` in front of a file means the job makes it). To put them in:

1. If the owner said yes to the block itself, set `state: agreed`.
2. Write a spec file with the new rows, and a group that lists them. Try
   `node scripts/fleet/fnd-add.mjs <spec> --dry` first, then without `--dry`.
3. Move the existing jobs with `scripts/fleet/fnd-edit.mjs`: the number for `sooner` and `later`, new words for `change`, and
   `supersededBy` for `replace`. **Take out the old waits in the same edit,** or a job that moves up drags the wrong ones with it.
   The tools have no way to say hold or drop. For a hold, raise its number to 100 and say why in its notes. For a drop, point
   `supersededBy` at the nearest job that stays, and say why in its notes.
4. Take the added rows out of `proposed-jobs/`, turn every verdict you applied into `use` on the page, and run the check with `--write`.
