# HUD-POLISH-1 — the same HUD, modernised: refine the craft, keep the idea

Seat: a Fable subagent (vision and taste). The owner, 2026-12-01, looking at the live HUD in Swarm round 3:
- "it's on the screen all the time so it's worth worrying about... a lot of the HUD shapes are just kind of
  simplistic... the font of the italic speed gauge sometimes looks off";
- "a lot of plain circles, it's a cool minimalistic thing but it should be more stylized and modernized";
- and then, the governing rule: **"I don't want to change it drastically, I want to polish the same idea it is now,
  it's near perfect but still stale in some ways. Modernize the current UI."**

## The rule of this job: polish, never redesign
**Keep:**
- the layout and every element's position;
- sizes, within ±10%;
- the shapes: the circular speed dial, the rounded cluster plate, the cut-corner minimap, the circular power glyphs,
  the keycaps;
- each element's colour identity;
- the icon set;
- the information shown.

**Change:** the finish. Typography, stroke craft, depth, rhythm, small details, motion easing.

Someone who knows the HUD should feel it "got sharper", not "got replaced". If a change would make the owner ask
"where did X go?", do not make it.

## What reads stale today (the lead's read of the bench and the owner's frame)
1. **The speed figure is a synthesized italic.** No italic font file is loaded (`styles/fonts/` holds only normal
   styles), so the browser shears the upright face. That is why it "sometimes looks off". The unit `M/S` is faux
   italic too.
2. **Plain circles:**
   - the dial is a single uniform thin stroke;
   - the selected power sits in a flat filled circle;
   - the minimap has flat dashed rings and a diagonally hatched disc.
   Uniform 1 px strokes with no variation in weight, light or depth are what make them read cheap.
3. **Bars:** diagonal hatch stripes look dated. The units disagree (`65%` against `0`). HEAT floats with dead space
   under it.
4. **Rhythm:** power-row item centres sit about 100, 95, 130, 130 and 130 px apart. Dividers stand between every item,
   and stray dots sit above the icons.
5. **Small inconsistencies:** border colours and alphas, highlight treatments, and label sizes and tracking vary from
   plate to plate.

## The refinements (commit each on its own; shoot and LOOK after each)

### 1. The speed figure (the owner's named complaint)
- `font-synthesis: none` on the HUD root. The quip toast `.sf-toast--quip` may keep its italic.
- Keep the slant, done properly:
  - the numeral is upright Archivo, weight about 620-660, `"wdth"` about 106-110, `tabular-nums lining-nums`,
    tracking about -0.03em;
  - set it in an inline-block with `transform: skewX(-8deg)`, on the numeral's box only;
  - give the box a fixed width (the width of `888` at its size), so the centre never moves as the digits change.
  - Measure it: render speeds 0, 7, 49, 112 and 1234. The centre must hold within ±1 px.
- The unit is upright `M/S`, in the same label style the other HUD labels use.

### 2. The dial: the same ring, crafted
- Keep the circular ring and where it sits. Give it craft:
  - a faint full track;
  - the speed fill drawn thicker than the track, with round caps;
  - a gentle gradient along the fill that brightens toward its leading end;
  - a small lit head at the tip;
  - fine tick marks at 0/25/50/75/100%.
- One soft inner shade for depth: a radial gradient, never a hard edge.
- Fix the clipping: in the bench `flight` shot the ring runs past the plate's left edge. The whole dial sits inside
  the plate.
- Boost keeps its existing halo and colour shift. No second ring.

### 3. Bars: clean and modern
- Keep the bars where they are, with their colours. Replace the hatch with a clean solid fill:
  - fine notches every 10% (1 px, dark at low alpha);
  - a slightly lighter leading edge;
  - an unlit track `rgb(255 255 255 / .08)`.
- **Damage ghost:** when hull or shield drops, the lost part flashes pale and drains over about 400 ms (opacity and
  transform only).
- Units agree: hull and shield both read as a percentage. If a test pins the old shield figure, rewrite it with the
  new rule in its message.
- HEAT: tighten the cluster's spacing so no empty field larger than about 48 px stands inside the plate. Move HEAT
  only if that is the smallest change that achieves it.

### 4. Power glyphs and the selected state
- Keep the circular glyphs. The selected or ready state stops being a flat filled circle and becomes:
  - a ring with a soft inner glow in the power's colour;
  - a subtle highlight arc on its upper edge;
  - the glyph itself lit.
- Cooldown (if the code has it): a clockwise sweep on that ring.
- Equal pitch: item centres within ±2 px. Dividers only between groups: `Pull Shove Pin Bomb Plow | Line | More`.
- The stray dots above the icons: if they carry state (charges, cooldown), make them deliberate and aligned; if not,
  delete them.
- Keycaps: all the same size and border, and the prompts (`E Dock`) use the same keycap.

### 5. Consistency of finish across the plates
- Every HUD plate keeps its shape, but shares:
  - one hairline border colour and alpha;
  - one 1 px inner top highlight (`inset 0 1px 0 rgb(255 255 255 / .06)`), which gives a touch of glass depth;
  - one label style.
- **No `backdrop-filter`.** It costs too much on this laptop's integrated GPU (R27).
- **The minimap:** keep its frame and shape.
  - Its rings become fine dotted lines with N/E/S/W tick marks.
  - Find what the hatched disc means and draw that meaning cleanly, as a soft gradient disc with one thin edge.
  - The navy may warm slightly toward the cluster's glass, but it stays a map screen.
- **The objective card:** `ACT I · FIRST SHIFT` with a middle dot, not a hyphen. The check glyph appears only on a
  completed step.
- **The latch callout** keeps its shape. It ends on the target in a small filled diamond instead of a small ring
  ("no rings around anything", ruling 2026-11-28).

### 6. Motion polish
- Value changes ease: 150-250 ms, with the existing `--dp-ease-out`.
- Nothing bounces for no reason.
- Honour `html.sf-reduce-motion`.

## Shots (no game boot, no lock: the bench is a still behind the real DOM)
Shoot all of these before step 1 and after every step:
- `flight`, `crucibleHud`, `flight-large-text`, `power-rail`;
- `flight-line-target`, `flight-contacts`, `flight-alerts`;
- `swarm-chain`, `swarm-slam`, `swarm-boss`;
- `mobile-flight`.

Use `node scripts/ui-bench.mjs --shot=<id>`, and add `--walk` on the screens whose controls changed. **Open the PNGs and
look.** Put each before and after pair side by side in your head, and ask: same HUD, sharper?

The bench's own measurements must stay clean. Also run:
- `npm run check:plain-words`;
- `npm run check:src-syntax`;
- `npm run check:sim`. The sha256 must not move: this is presentation only.

No new per-frame work: update DOM only when a shown value changes, and animate only transforms and opacity.

## Receipt
Write `.devshots/director/marathon/HUD-POLISH-1.RECEIPT.md`:
- one row per refinement: the change at file:line, the measurement, and the before and after shot paths;
- the five speed crops.

## Rules
- Files: the HUD's own UI and CSS:
  - `src/ui/orrery/speedDial.js`, `flightCluster.js`, `tokens.js`;
  - the power-rail, minimap, objective and callout modules;
  - `styles/hud-flight.generated.css` and its generator.

  Find the generator before editing a generated file.
- **ADV-BERTH-1 (another seat) is adding a dark plate under the bottom-left cluster.** Run `git log --oneline -5` on
  the cluster files before step 3.
  - If its plate is in, build on it.
  - If not, labels must still read over a bright station at ≥ 4.5:1 composited contrast.
- REVIEW-UI-1 (Devin) is reviewing screens. Read its receipt before you touch a file it committed today.
- Do not touch `src/render/**`, `src/systems/**`, `src/sim/**`, `src/core/**`.
- Shared checkout: commit each step by exact paths, with the message `HUD-POLISH-1: <step> — <one line>`. Never stash,
  reset, amend or rebase.
- Never write the word "demo".

## Addendum (owner, 2026-12-01 10:10): the finish he wants
His words: "more complex, less lopsided, more intentional versions of what it is now, intentional shades and effects,
bevel, borders, outdent... those microinteractions and tiny frontend polish techniques that'd take this same UI and make
it look totally sleek."

So, on top of the steps above (same layout and shapes), use these. They are all static paint or transform/opacity
motion, so they stay cheap.

**Depth: bevel, outdent and inset**
- **Plates are raised.**
  - A 1 px dark outer edge (`rgb(0 0 0 / .45)`) plus the 1 px light inner top hairline gives a crisp bevel.
  - Add a gentle vertical gradient in the fill: about 4% lighter at the top, darker at the bottom.
  - Add a soft static lift shadow under the plate (about `0 8px 24px rgb(0 0 0 / .35)`). Never animate a shadow.
- **Bars and tracks are recessed.**
  - The track sits in an inset well (`inset 0 1px 2px rgb(0 0 0 / .5)` plus a 1 px light bottom lip).
  - The fill looks lit: a gradient plus a brighter leading edge.
- **Keycaps are outdented,** like physical keys: a light top edge, a darker bottom edge 1-2 px thick, and a subtle
  face gradient.
- **The dial:**
  - the track is recessed;
  - the fill is lit;
  - a faint specular arc sits on the bezel's upper left;
  - the centre has a soft radial shade so the figure floats.
- **Glyphs and figures:** a 1 px dark drop under icons and numbers (`0 1px 0 rgb(0 0 0 / .6)`), so they stay crisp over
  bright scenes.

**Microinteractions** (each 80-300 ms, `--dp-ease-out` or a short spring, all honouring `html.sf-reduce-motion`)
- **Numbers roll:** hull, shield, heat, scrap and score count to their new value over about 200 ms instead of jumping.
  Use tabular digits so nothing shifts.
- **Bars:** the leading edge glints for one beat when the value changes. On a loss, the damage ghost flashes pale and
  drains.
- **A power becomes ready:** one soft shimmer sweeps across its ring (once, about 300 ms), with a tiny scale pop
  (1 → 1.06 → 1, about 180 ms).
- **A power or key is pressed:** the on-screen keycap depresses (translateY 1 px, about 80 ms, then springs back) and
  the glyph socket presses in (scale about .94). The audience can see which key the pilot hit. Drive it from the real
  input event, never from a timer.
- **Speed:** on boost the figure's slant leans harder and springs back. The dial's lit head leaves a short fading
  trail.
- **Alerts** ("Shield down — protect the hull"): slide in about 8 px with a fade, and the accent bar grows to full
  height.
- **Round plate, chain, objective:** changed text crossfades with a small vertical slide. Never a hard swap.
- **Minimap contacts:** a new contact fades and scales in.

**Balance: "less lopsided"**
- Give the cluster an even weight:
  - align the dial's centre line with the stat block's centre line;
  - put labels and values on one baseline;
  - use consistent paddings on an 8 px grid;
  - leave no empty field larger than about 48 px inside a plate.
- Use optical alignment: right-aligned tabular values, and icons centred on their visual mass rather than their box.

Still never: `backdrop-filter`, animated `box-shadow` or `filter`, layout work every frame, or DOM writes when nothing
changed.

## Continue (lead, 2026-12-01 10:40): steps 5-6 and the re-shots
Steps 1-4 landed (`99abb16b14` `74eb8a9ba5` `5fcd2553ea` `3113997a82` `0da950d145`). The lead looked at
`.devshots/director/marathon/hud-polish-1/after/crucibleHud.png`: sharper, same HUD. Good. Remaining, from the receipt:
- **Step 5:** one finish across the other plates.
  - The minimap and objective card take the `--dp-fin-*` plate.
  - The minimap's rings become fine dotted lines with N/E/S/W ticks.
  - The hatched disc's meaning is drawn cleanly.
  - The objective header uses a middle dot.
  - The latch callout ends in a small diamond, never a ring.
- **Step 6:** motion polish (crossfades, alert slide-in).
- Re-shoot the seven shots not re-shot: `flight-large-text`, `power-rail`, `flight-line-target`, `flight-contacts`,
  `flight-alerts`, `swarm-chain`, `swarm-slam`, `swarm-boss`, `mobile-flight`. **`mobile-flight` must still read on a
  phone.**
