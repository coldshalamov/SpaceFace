# CX-056: The one voice. Deadpan ledger, loud physics. Every word a player reads

Chunk: I/J · Wave 2 (the copy table other plans need) · Owners: the localization catalog
(`src/localization/catalogs/en-US.generated.*`), the kill feed (`src/ui/killFeed.js`), barks (`src/systems/barkDirector.js`),
and `npm run check:plain-words`

## The voice (the lead's call, already made; the owner's direction in expansion 01: "deadpan ledger, loud physics")
- **The world speaks like a ledger:** dry, factual, slightly bureaucratic, never excited. The physics is the
  excitement.
- **Plain words a stranger understands.** No jargon ("NO BODY AIMED" was a bug, COMBAT-READ-1). Sentence case. No
  exclamation marks. Numbers only where they help.
- **The kill feed is a shipping manifest of carnage:** `Wasp · returned to sender` (a thrown Wasp kills another),
  `Bruiser · filed under scrap` (a crusher kill).

## The table you must use (exact copy; extend it ONLY by adding rows marked `COPY-PENDING` for the lead)
| Key | Copy |
|---|---|
| `cue-kill` | `{target} · cue shot, {shooter} sinks it` |
| `room-crusher` | `{target} · flattened by the press` |
| `room-furnace` | `{target} · smelted` |
| `room-saw` | `{target} · cut to length` |
| `room-pylon` | `{target} · grounded` |
| `room-well` | `{target} · lost to the well` |
| `room-shredder` | `{target} · shredded for parts` |
| `room-airlock` | `{target} · vented` |
| `thrown-kill` | `{target} · returned to sender` |
| `tumble-strike` | `Strike ×{n}` |
| `ambush-throw-praise` | `Dispatch: Rock to Wasp. That's how the road's done.` |
| `ambush-throw-hint` | `Dispatch: The rocks out there are free. Throw one.` |
| `rival-return` | `{rival}: Still got your mark on my hull.` |
| `catalogue-where` | `Sold at {vendor}` / `Concord rank {n}` / `Salvaged from {source}` / `Forged at {place}` |
| `build-sentence` | `You flew a {style}: {statA}, {statB}.` |
| `nudge-unused` | `You never used {verb}.` |
| `again` | `Again` |
| `run-over` | `Run over` |

## Build
1. **A sweep:** every player-facing string on the show route through the voice rules. Jargon, developer strings,
   all-caps sentences and exclamation marks get rewritten in the voice. **Every rewrite goes into
   `.devshots/codex/COPY_REVIEW.md`** (old → new) for the lead to approve or revise. Ship the rewrites; the lead
   revises after.
2. **Extend `check:plain-words`** with the voice rules that are checkable: no `!`, no all-caps strings longer than 2
   words, no banned jargon list, and never the word "demo".

## Targets
| Target | Measure |
|---|---|
| `npm run check:plain-words` passes with the new rules on the whole catalog | the check |
| 0 developer strings reachable on the show route | the bot plus a catalog grep |

## Don'ts
- Never invent lore. Never write jokes outside the table's register. When unsure, the plainest sentence wins.
