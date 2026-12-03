# The Codex library — plans that carry SpaceFace to the finish (written 2026-12-01)

> **2026-12-02: the Director’s cut.** The lead reviewed the first route against photographs of today’s screens
> and a read of the shipped code. Read, in this order: **`DIRECTOR-BRIEF.md`** (what the game is short of and why),
> **`PRIORITIES.md`** (rewritten: the first route before everything else) and **`LEAD-ANSWERS.md`** (every
> `LEAD-QUESTION` settled). A plan marked `Director’s cut`, or ending in a `Director’s review`, wins over any older
> text in this library, including the waves below. Three things changed in how to work:
> 1. **Shipped code is canon unless a plan names a real weakness in it.** Many plans describe as "to build" things
>    that already ship. Step 1 of every plan is an inventory.
> 2. **A fix is exact:** the file, the selector or constant, the value, and the check that proves it.
> 3. **Replacing something that works needs a before and an after** (DIRECTOR-BRIEF §5c).

**Implementation status:** [`IMPLEMENTATION-STATUS.md`](IMPLEMENTATION-STATUS.md) records the landed
commits, measured results and open items per plan. It is the first page to read before taking work,
and it is explicitly not a completion claim.

**Where this sits:** this library is the detailed extension of [`build_map.md`](../../../build_map.md);
the map's front page points here first. The separate one-agent brief
[`design/program/WISH-THE-REPLAY.md`](../WISH-THE-REPLAY.md) is not part of this library — Codex does
not build it.

**Who this is for:** Codex (GPT 6.2 Sol), with parallel subagents, working while the lead (Claude) is away until its
weekly reset on 2026-12-05 23:00 ET. The owner's brief for you, in his words: "insanely dogged… godlike coding
abilities and 3d capabilities, but no common sense… they write stupid copy and just overall make lame bad taste
judgements."

So every taste call in this library has already been made. **Your job is to execute the calls exactly, measure
relentlessly, and never invent taste.** Where a plan gives copy, use it word for word. Where it gives a look target,
match it. Where a plan is silent on a creative choice, choose the plainest option that obeys the rulings, and write the
question into the plan's `## Open questions` section for the lead. Never fill the gap with your own flourish.

## Read first (in this order, fully)
0. **`design/program/codex/CX-000-START-HERE.md`**: the handoff (state on 2026-12-01 evening, the frozen show build you
   must not touch, the orphaned-edit triage that is your first job, and what each started plan has already done).
0h. **`FLEET-FOR-CODEX.md`**: the other agent seats (DeepSeek, Devin, ZCode, Neon, Ember), how to direct them with packets, and how to review their work.
0g. **`GLOSSARY.md`**: the game's words, for UI text and code identifiers.
0f. **`OWNER-IMAGES.md`**: the owner's twelve pictures; each must be reachable early. A miss is a top-priority defect.
0e. **`PILLARS.md`**: the five pillars. When every rule is silent, serve these.
0d. **`PRIORITIES.md`**: if time runs short, the order that matters most (the owner's priorities).
0c. **`DEFINITION-OF-DONE.md`**: the checklist every plan must pass before it is complete.
0a. **`POLISH-PROGRAM.md`**: twelve polish workflows (the A-list technical craft), to run BEFORE new features.
0b. **`TASTE-RULES.md`** (how to resolve ANY ambiguity without inventing) and **`COPY.md`** (every player-facing line,
   written by the lead; a plan naming `CX-xxx-*.md` copy means that section of COPY.md).
1. `AGENTS.md`: the one rule ("make a good game") and the shared-checkout rules.
2. `design/overhaul/01_THE_GAME.md`: what the game is. §9 holds the owner's own words. Read them twice.
3. `design/overhaul/00_RULINGS.md`: the owner's rulings. They override every other document.
4. `design/overhaul/26_OWNER_DIRECTIONS_LEDGER.md`: what the owner asked for most recently, and what landed.
5. `build_map.md` → `# The Codex library`: this library's index, mapped to the build map's chunks.

## How to run this library
- **One plan = one owner subagent at a time.** Plans list `Parallel-safe with` and `Conflicts with`. Run
  non-conflicting plans in parallel; never two writers on the same files.
- **Order:** do the `Wave 1` plans first, because they build the measuring tools every later plan uses: CX-006 (the
  show-route gate) and CX-007 (player bots). Then the waves in the index.
- **Every plan ends with numbers.** Each has a `## Targets` table with a measuring command. A plan is done when every
  target passes on the ordinary player route, a before and after is recorded in its receipt, and the frames named in
  `## Look targets` exist and match their descriptions.
- **Anything visible is judged by opening the frame and looking.** You have vision. Use filmstrips: 6-12 frames across
  a moment, never one still. A passing test is not a look.
- **Receipts** go to `.devshots/codex/<CX-ID>.RECEIPT.md`: what a player now gets, what was measured (before and
  after), the frame paths, what is still wrong.
- **Commit per slice**, by exact paths, with the message `CX-NNN: <player-visible change>`. Never `git add -A`, stash,
  reset, rebase or force-push. Merge, never rebase. Push master after each green gate (`npm run check:sim`,
  `npm run check:src-syntax`, `npm run check:src-imports`, plus the CX-006 gate once it exists).
- **The sim is sacred.** `npm run check:sim` replays a recorded flight against a golden file. A plan that is meant to
  change simulation behaviour re-records the golden in the same commit and says why. A moved hash anywhere else is a
  bug in your change.
- **The one game instance rule:** only one copy of the game may boot at a time on the owner's laptop. Wrap every boot in
  `node scripts/fleet/game-lock.mjs run -- <command>`. The UI bench (`node scripts/ui-bench.mjs --shot=<id>`) never
  boots the game, so it needs no lock.

## The bar (from `01_THE_GAME.md` §8). Every plan serves it
1. The first ten seconds sell it.
2. In any ten seconds of ordinary play, something is thrown or knocked, something reacts, and a stranger can say what
   happened.
3. Every screen passes a fresh-eyes look at 1280×720 and on a phone.
4. Every light has a source and lands on a surface.
5. 60 fps in Swarm round 20 and in crowded Helios on the owner's laptop at preset Low. 10 s or less to the title. 5 s
   or less into a new run.
6. At 50 bodies the player finds their ship in under a second.
7. The owner ticks the ten-minute card five out of five.
8. Nothing a player can reach is a stub.

## Hard laws (the owner's rulings, the ones agents break most)
- **No rings** around ships, targets, bosses or minimap glyphs (2026-11-28).
- **No screen shake** on hits or shots. Impact is shown on the thing hit (R10).
- **No chain reactions the player did not start** (R11, "calm until you touch it").
- **Never trade smooth play for load time** (R27).
- **No runtime adaptive quality:** pick a preset once at boot. Never change quality during play.
- **Faster, never dumber** (R14). Never fix speed by making the game emptier, uglier or dumber.
- **No cheap web techniques:** no blurry bloom blobs, billboard stickers or flat radial halos (owner bar: A-list).
- **Power names:** Pull, Shove, Pin, Bomb, Plow. The rope is "the Line" (R17).
- **Plain words.** Never write the word "demo" anywhere.

## Copy you may never improvise
Any player-facing text not given word for word in a plan goes through CX-056's voice rules, and is marked
`// COPY-PENDING` in code plus a line in `.devshots/codex/COPY_QUESTIONS.md` for the lead. Placeholder copy that ships
is a defect.
