# CX-138: The HUD content contract. Exactly what the HUD shows in each mode, and nothing else (guards CX-055 and every plan that adds UI)

Chunk: I · Wave 3 · Owners: the flight HUD (`src/ui/orrery/**`, the HUD CSS). **Rule:** a HUD element not in this
table is not allowed. A plan that needs a new one must replace an existing one in the same region, or appear only
contextually (the "When" column).

| Region | Element | Swarm | Adventure | When shown |
|---|---|---|---|---|
| Bottom left | speed dial + hull / shield / heat bars | yes | yes | always |
| Bottom left | power row (Pull, Shove, Pin, Bomb, Plow · Line · More) | yes | yes | always |
| Bottom left (above the cluster) | one alert line (e.g. `Shield down — protect the hull`) | yes | yes | ≤ 3 s, one at a time |
| Bottom right | minimap (CX-133) | yes | yes | always |
| Bottom right (under the minimap) | `M · Chart`, `Survey` | no | yes | always in Adventure |
| Top left | LV chip with the XP bar | yes | no | always in Swarm |
| Top left | objective card (`ACT I · FIRST SHIFT`, step, distance and ETA) | no | yes | always in Adventure |
| Top centre | round plate (`ROUND n · Name`, `n left`) + chain readout (from ×2) | yes | no | Swarm |
| Top centre | boss bar (name and segmented health) | boss rounds | boss fights | while a boss is engaged |
| Top right | scrap and score chip | yes | no | Swarm |
| Top right | credits (and `Ticket owed` until paid, CX-108) | no | yes | Adventure |
| Right edge | radio / channel card (a speaker and one line, or a road-cast card with up to 3 numbered choices) | Kiln only (≤ 3 per round) | yes | ≤ 6 s per line; cast cards until resolved or passed |
| Near the target | one callout (`RMB / F · Latch` style), ending in a diamond | yes | yes | while the action is available on the aimed body |
| Centre | the prompt keycap (`E · Dock`) | no | yes | in range of the action |
| Anywhere | the incident offer chip (CX-105) | yes | yes | 6 s at a calm second |
| Screen edge | damage wedge | yes | yes | ≤ 0.8 s |

## Never on the HUD
- Floating icons over enemies.
- Rings.
- Paragraphs.
- Stat tables.
- Debug counters, unless the owner overlay is on (CX-082).
- More than 3 minimap labels.
- More than one callout.
- More than one alert line.
- A second radio card.

## Targets
A HUD inventory test: during bot runs, enumerate the visible HUD elements per mode and fail on any element missing from
this table. The bench shots `flight` and `crucibleHud` match the table.

## Director's review · 2026-12-02 (read this before changing the HUD; it wins where the text above differs)

**Verdict: the HUD's design stays. It has four real faults. Each has one exact fix below.**

The owner, 2026-12-01 (ledger row 50): the HUD "looks slightly unpolished and stale" but **"do NOT redesign: polish the
same idea"**. HUD-POLISH-1 then landed (the oblique speed figure, the dial, recessed bars with a damage ghost, lit
power sockets on one even pitch, key caps, motion). That work is good and nothing here undoes it.

**How this was looked at.** Bench shots of today's working tree at 1280×720 and 1920×1080: `crucibleHud`, `flight`,
`swarm-clear`, `swarm-boss`, `swarm-chain`, `swarm-teach`, with boxes read from the page. Measured at 1280×720:

| Piece | Selector | Box (x, y, w, h) |
|---|---|---|
| Cluster | `.orr-cluster--visor` | 18, 468, 627, 221 (its plate `::before` reaches 2-663 × 452-703: **18% of the picture**) |
| Dial | `.orr-speeddial` | 18, 468, 161, 161 |
| Power row | `.orr-cluster__keys` | 28, 600, 617, 89 |
| Minimap dock | `#hud .sf-rightdock` | 947, 510, 317, 187 |
| Round plate + chain chip | `.sf-swhud__centre` | 524, 28, 233, 91 (the chain chip's foot is at y = 119) |
| Event plate (clear, boss card) | `.sf-sj__tally` inside `.sf-sj__col` | 489, 114, 302, 89 |

At 1920×1080 the cluster is 792 px wide (41% of the width). Every fix below must hold at both sizes: shoot both.

### Fault 0. The bench could not see the HUD (fixed by the director, 2026-12-02)
`styles/ui.css` now hides `#hud` unless `<body data-game-mode>` is `flight` or `paused`. The bench never set it, so
every flight shot showed an empty frame and still reported "ok". `tools/ui-bench.js` now sets
`document.body.dataset.gameMode = 'flight'` for flight shots and clears it for the others.
**Still to do:** in the bench's measured checks, a flight-type shot whose `#hud` has computed `visibility: hidden` or
`opacity: 0` must **fail**, not pass. A picture of nothing is not a pass.

### Fault 1. The event plate lands on the chain chip
Seen in `swarm-clear` and `swarm-boss`: `×2 · Scrap · 18` is half covered by "Round 4 clear" and by the boss card.
**Why:** `src/ui/swarmJuiceHud.js` seats `.sf-sj__col` at a fixed `top: calc(114px + …)` (three rules near lines
981-989; 118px under 760 px wide). That number assumes the round plate alone. With the chain chip showing, the
stack's foot is at 119 px.
**Fix:**
1. In `src/ui/swarmHudLayer.js`, whenever the chain chip is shown, hidden or resized, measure
   `.sf-swhud__centre.getBoundingClientRect().bottom` and publish it on `<html>` as `--sf-swhud-centre-foot`
   (rounded px). Do it the way `hud.js` already publishes `--sf-swarm-receipt-top` (`publishSwarmReceiptTop`): write
   only when the rounded value changes. No per-frame layout reads.
2. In `swarmJuiceHud.js`, change each `top: calc(114px + var(--sf-safe-inset-top, 0px))` to
   `top: max(calc(114px + var(--sf-safe-inset-top, 0px)), calc(var(--sf-swhud-centre-foot, 0px) + 8px))`
   (and the 118px rules the same way). With no chain chip nothing moves.
3. The move is animated with the plate's existing enter motion. It never jumps while a plate is on screen: if the
   chain chip appears while a plate is up, the plate keeps its seat until it leaves.
**Check:** in `swarm-clear`, `swarm-boss` and `swarm-chain` at both sizes, `.sf-sj__tally`'s top is at least
`.sf-swhud__centre`'s bottom + 8. With the chain chip hidden, the plate's top is 114 as today.

### Fault 2. The player's ship can vanish under the panel
The plate is 88-92% opaque and covers the lower-left 18% of the picture. A ship that flies there is hidden. The HUD
already knows when this happens: `syncShipUnder` in `src/ui/orrery/hudAdapter.js` (about line 821) sets
`.is-ship-under` on the cluster. In this cluster the only response is `.orr-cluster__keytag { opacity: .8 }`
(`visorInstruments.js` line 327).
**Fix (CSS in `src/ui/orrery/visorInstruments.js`, no new script):**
```css
.orr-cluster--visor::before { transition: opacity 220ms ease; }
.orr-cluster--visor.is-ship-under::before { opacity: .34; transition-duration: 140ms; }
.orr-cluster--visor :is(.orr-visor__readouts, .orr-cluster__keys) { transition: opacity 220ms ease; }
.orr-cluster--visor.is-ship-under :is(.orr-visor__readouts, .orr-cluster__keys) { opacity: .6; transition-duration: 140ms; }
.orr-cluster--visor.is-ship-under:is(:hover, :focus-within)::before,
.orr-cluster--visor.is-ship-under:is(:hover, :focus-within) :is(.orr-visor__readouts, .orr-cluster__keys) { opacity: 1; }
```
Reduced motion: the same opacities with no transition. Then do the same for the minimap dock: reuse
`shipUnderInstrumentBox` with `#hud .sf-rightdock`'s box and toggle `.is-ship-under` on it, with the dock's plate at
.34 and its contents at .6. Extend "under" in both to mean **the player's hull or the body on the player's Line**.
**Check:** a bench probe that moves the mock ship under each box and reads the computed opacities; one live strip
of the ship crossing the lower-left corner in which the hull stays visible in every frame.

### Fault 3. The rail under the power row is the brightest line on the plate
`.orr-cluster--visor .orr-cluster__keys { border-bottom: 1px solid rgb(216 236 240 / .7) }` (`visorInstruments.js`
line 135). The plate's own border is at .15 and its dividers peak at .46, so this hairline reads as a stray underline.
**Fix:** `rgb(216 236 240 / .26)`. Nothing else about the rail changes.

### For the owner (change nothing until he answers)
1. **Hull against speed.** The speed figure is the largest number on the HUD (about 51 px) and hull is 20 px. In a
   brawler, hull is the number a player needs at a glance. One option inside the same design: hull percent one step
   larger, speed one step smaller.
2. **Size.** At 1280×720 the cluster's plate is 51% of the picture's width. If he wants it smaller in fights, the one
   number is the cluster's `width: min(49vw, …, 792px)`.

### Checked and correct. Do not "fix" these
- The power row's pitch is already even, and HEAT is already the same length as HULL and SHIELD.
- `FLYBY · Break the beam` in the middle of the picture is a **tell**: it sits beside the enemy that is about to act
  and names the answer (`src/ui/hudAttention.js`, `hud.js` line 1516). It belongs there.
- The minimap's frame is wider than its radar in Swarm because Adventure fills that width with labels
  (`BEACON · 457 m`). One frame for both modes is right.
- At rest the whole HUD fades to a ghost (`data-hud-attention`). Keep it.

### Additions other plans make, inside existing pieces (no new HUD element)
- The LV chip pulses while picks are waiting (CX-144).
- Kiln's roof board (CX-181 §7) is in the world, not on the HUD.

**Guard:** `--walk` every control on any screen you touch. Build the coverage measure (sum of visible HUD boxes over
the picture, from the bench) and record today's number at rest and in a fight; the HUD may not grow from there.
