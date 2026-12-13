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

The owner, 2026-12-01 (00_RULINGS owner directions): the HUD "looks slightly unpolished and stale" but **"do NOT redesign: polish the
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

### The flight material (owner, 2026-12-03)
Every flight HUD surface is one **smoked glass**: a near-black cool smoke (`--visor-smoke`, 5 11 17) that darkens
what is behind it and never tints it, in three weights defined once at the top of `visorHudSkin.js` — the cluster
*seat* (feathered, no box, backing only under the type), short *plates* (`--visor-flight-glass`) and reading
*cards* (`--visor-glass`), all with one rim (`--visor-flight-glass-rim`) and one lift (`--visor-glass-lift`).
Do not reintroduce a lifted blue fill: the owner judged the 12-03 blue glass a regression ("now it just looks cheap");
the bar is the polish pass's instruments on the glassy, see-through seat of the 12-01 "before" frame. A surface
that needs more legibility gets a denser weight of the same smoke, never a new colour or a solid box.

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

### The owner answered (2026-12-02). Build these two
His words: "the speed is a number and a gauge around it and the hull was like the silhouette or wireframe of the
ship with color that goes down it to indicate and with red"; and "the instrument panel could shrink but only a
tiny tiny bit".

#### Owner 1. Hull is the ship's own silhouette, draining. Speed stays the dial
**What exists (read 2026-12-02):**
- The speed dial is already what he describes. Do not change it.
- Hull and shield are two flat bars today (`.orr-visor__vitals--condition`, built in `createVisorReadouts`,
  `src/ui/orrery/visorInstruments.js`).
- **The instrument he describes is already written and nothing mounts it.** `src/ui/views/hullIntegrity.js`
  ("Lamina"): `shipConditionMarkup(defId, namespace)` returns the active hull's silhouette from
  `SHIP_SILHOUETTES`, cut into 16 slices that drain (`INTEGRITY_LAMINAE`), with a loss trail of 0.78 s, an impact
  flash, a shield envelope round the hull that drains and breaks, and recharge marks.
  `updateShipCondition(host, entity, dt, reducedMotion, reducedFlash)` drives it from the player's entity. Styles:
  `src/ui/views/hullIntegrityStyles.js`. It has no caller anywhere in `src`.
- The fight cluster removes the old ship picture on purpose (`src/ui/orrery/flightCluster.js`, about lines
  787-794: "the hull plan was a portrait, not an instrument"). That reasoning was right, and it stays removed.
  Lamina is the instrument that belongs in its place.

**Build:**
1. **Look first.** Add a bench shot `integrity` that mounts `shipConditionMarkup` by itself for each of the three
   Swarm hulls at four states: hull 100 / shield 100; hull 55 / shield 20; hull 18 / shield 0; hull 100 with the
   shield recharging. Open the PNGs. Confirm the hull reads as that ship from above, the fill drains from the
   nose toward the stern or the reverse in one consistent direction, and the critical state is red.
2. **Mount it.** In the fight cluster, the second column of `.orr-visor__readouts.is-fight` holds a Lamina host in
   place of the HULL and SHIELD bars. Call `updateShipCondition` from the place that writes the hull and shield
   meters today, with the same entity and the frame's `dt`.
3. **Size and place.** The silhouette is the panel's second hero, beside the dial: its drawn height is 86% of the
   dial's diameter (about 138 px at 1280×720), nose up, centred in its column. Lamina's own readouts are restyled,
   not rebuilt: `HULL` and its percent on one line, `SHIELD` and its percent on the next, both 18 px, to the right
   of the silhouette, in the third column above HEAT. Hide Lamina's `INTEGRITY` heading and the hull's name inside
   the cluster (the panel has no room for labels that repeat the picture).
4. **Colour.** Use Lamina's own states. Check them against this and correct only what differs: hull fill is the
   panel's ice white above 50%, amber from 50% to 25%, red below 25%; the shield envelope is the panel's cyan and
   is gone at 0 with the break marks shown. Never colour alone: the drained slices are also visibly empty.
5. **What must survive:** the two percentages as text (a screen reader's label on the host); the low-hull edge
   pulse and every existing hull alert (they read the entity, not the bars); HEAT exactly as it is; the powers row.
6. **Check:** `crucibleHud`, `swarm-clear`, `swarm-boss` and `flight` at 1280×720 and 1920×1080, each at hull
   100, 55 and 18. The contrast audit (`ui-contrast`). Reduced motion: no trail and no flash, the fill still
   steps. One sentence per PNG in the receipt, and the before shots beside them (DIRECTOR-BRIEF §5c).

#### Owner 2. The panel is 4% narrower, and no more
In `src/ui/orrery/visorInstruments.js`, in the `.orr-cluster.orr-cluster--visor` rule, `49vw` becomes `47vw`,
`.54` becomes `.52` and `792px` becomes `760px`; in the `max-width:1200px` rule `54vw` becomes `52vw`. That is
627 px to about 601 px at 1280×720. The powers row is 617 px wide today, so its pitch must shrink with the panel:
scale the gap between keys, never a key's own size. **Check with `ui-bench-eval` at 1280×720, 1920×1080 and
1024×640:** no key wraps or clips, every key keeps a hit box of at least 44 px, `More` stays on the row, and the
plate's right edge has moved left. If the row cannot fit at 47vw without shrinking a key, stop at the widest value
that fits and write that number here.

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
