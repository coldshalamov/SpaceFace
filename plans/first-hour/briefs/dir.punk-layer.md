# The punk layer · every official sign has one sprayed answer

**Player gets.** Every place says who runs it and who lives under it. Officials stencil the rules in their
own hand (passive, numbers, status); the crews spray one answer back (active, names, accusation). The pilot reads
the world's argument at flight speed without a word of dialogue: `WEIGH ALL CARGO` with CARGO struck and
CLERKS sprayed over it; a bay renumbered by hand; a smiley whose eye is a customs stamp; and on the Pit wall a
kill tally that grows one stroke per kill the pilot makes.

**Files.** This brief touches no source. Its twelve jobs (group `punk-layer`) name their own files. Rows
already on the board carry the rest; see "Changes to existing rows".

**Check in play.** Foundry round 1: before the first pack arrives, read one official sign and its answer
without stopping. Kill ten ships; look at the gatehouse roof: two gates of five. Lagrange and Cryo: fly a gate
sill; the notice and its answer read at chase height. Adventure Helios: the berth's clerk board is answered under its lip, nowhere above it.
Tethys: one freight car in three weighs more than its stencil says.

Designed by DIRECT-PUNK-LAYER, 21 December 2026. Owner rulings, build_map.md and
`.devshots/fleet/lead-1220/director-calls.md` take precedence (C2: each place its own identity; the house style
is a family resemblance, and a reviewer bounces work that pushes one place's look onto another). Recipes: world
recipe 11 (look) and world recipe 4 (place or landmark) in docs/BUILD_RECIPES.md. Canon:
docs/worldbuilding/vibe/SYMBOLISM-MOTIFS.md (the hand that writes; documentation against graffiti; weight; the
count). Art loop: tools/art/IMAGEGEN.md.

---

## 0. What the real frames show, and the call

Evidence: `.devshots/play-route/dir-2door-6d0a22e80e/` (02, 03 Foundry; 04b Run Over; 05, 06 Helios), plus the
world stills `tethys-switchyard`, `yard-station`, `lagrange-start`, `cryo-start`, `foundry-between-rounds`
(stills read darker and emptier than play; used only where no play frame exists).

| In the frame today | Cause in code | Call |
|---|---|---|
| The decals that exist are all official; nobody answers | `foundryStencilRows` (src/render/arenaSets/foundryStencils.js:279) paints arrows, bay numbers, KEEP CLEAR, triangles, and rations the smiley to 3 copies of one cell | One library of 60 marks in one atlas; officials and answers placed as pairs (§1, §3) |
| Three decal systems for one idea | The Foundry 4x4 atlas `assets/background/foundry-stencils-v1.png` (tools/art/foundry_stencil_atlas.py), the hull canvas stencils (src/render/illustratedStencils.js), and a 32-slot markings atlas (tools/art/build_spacepunk_markings_atlas.mjs) that nothing in src loads | One atlas `assets/background/punk-decals-v1.png` and one kit `src/render/punkDecals.js`. The Foundry atlas and the unused markings atlas are deleted. Hull canvas stencils stay (they paint the hull texture itself) but draw the smiley from the new atlas |
| KEEP CLEAR is ochre mush on grey | Impact at 2 lines in a 256 px cell, tinted `YELLOW 0x765a2c` | One line in the new atlas, h 24 at door mouths and 20 at machine bands, tint `0x8f6c30` |
| One smiley, mirrored | `STENCIL_CELL.smiley` 12 and `smileyFlip` | Eight moods (§1 S1-S8), each owned by a place |
| Kiln's tally board counts the round, nobody counts the kills | `createFoundryTallyBoard` (foundryTallyBoard.js) draws lamp dots | A painted kill tally beside the board, one stroke per player kill (§3.2) |
| Lagrange and Cryo are a ship on black | Gate sills (`thresholdForGate`, spaceArenaKit.js:~750) carry a numeral and nothing else | Each sill carries a room notice and its answer; Lagrange gets a cool rim (§2) |
| Helios first frame: empty black, a white crate | FX-HELIOS-FIRST-FRAME owns the frame | The berth's clerk board (FX-STATION-LIFE item 5) carries three pairs, answers under its lip only (§3.4, Changes) |
| Tethys freight cars are bare boxes | `buildSwitchyardFreight` (src/render/visualFactory.js:8544) | `TARE 40` on every roof; one car in three answered `41` (§3.5) |

**The rule, made exact.** Every official sign type has exactly one sprayed answer, painted on the copy the pilot
meets first. The other copies carry the official alone. Answering every copy turns a hall into wallpaper (the
smiley ration `MAX_SMILEY_TAGS` already says so). Glyph marks (digits, arrows, hazard paint) are paint, not
signs; the one that is a sign (the bay number) is answered once.

## 1. The library: sixty marks

Atlas: `assets/background/punk-decals-v1.png`, 2048 x 2048, white paint on transparent, tinted per vertex. Source
of the words: `src/data/punkDecalLibrary.json` (the only place a decal's words live). Built by
`tools/art/punk_decal_atlas.py` (deterministic, seeded), which also writes `src/render/punkDecalCells.generated.js`
(pixel rects, aspect, and for officials the u-span of the struck word).

**Hands** (font size / fixed cell height in atlas pixels; on screen no letter exceeds about 40 px, so these are
already oversampled, and at these sizes the whole library packs into about 1,370 of the 2,048 rows, measured with
Pillow 12.2). Official stencil: Impact (`C:/Windows/Fonts/impact.ttf`) 60 / 84, stencil bridges punched in every
letter, edge wear from the hand-marks grain. Clerk placard: Bahnschrift
(`ImageFont.truetype('C:/Windows/Fonts/bahnschrift.ttf', 40); f.set_variation_by_name(b'Bold Condensed')`)
40 / 56, clean edges. Spray answer: Ink Free (`Inkfree.ttf`) 52 / 100, `stroke_width=2`, overspray halo (Gaussian
4 px at 22 percent), two to three seeded drips 9-30 px inside the cell. Frost scratch (Cryo answers only): Segoe
Print (`segoepr.ttf`) 38 / 72, `stroke_width=0`, plus 1 px seeded scratch lines through each letter, no overspray.
Digits: Impact, 100 px tall in 128 px squares. Smileys 240 px squares, faction marks 192 px squares.
Answers are never typeset in the official's font: the two hands must never be confused.

**Officials (20).** Mode: `over` = strike the last word, answer sprayed above it; `under` = answer sprayed under
the official, left-aligned; `beside` = answer sprayed to the right, tilted +6 degrees.

| # | id | Words | Hand | Place, where | Answer | Mode |
|---|---|---|---|---|---|---|
| O1 | `off-no-throwing` | NO THROWING IN THE HALL | Impact | Foundry, start court deck | R1 | beside |
| O2 | `off-weigh-cargo` | WEIGH ALL CARGO | Impact | Foundry, freight lane centre line | R2 | over (CARGO) |
| O3 | `off-keep-hands-clear` | KEEP HANDS CLEAR | Impact | Foundry, every other door mouth | R3 | over (CLEAR) |
| O4 | `off-panel-secured` | PANEL SECURED | Impact | Foundry, deck below the patched start piles | R4 | beside |
| O5 | `off-days-without` | DAYS WITHOUT INCIDENT 0 | Impact | Foundry, gatehouse roof above Kiln's board | R5 | under |
| O6 | `glyph-bay` | BAY (beside the bay's two digits) | Impact | Foundry, every bay corner | R6 | over (the digits, bay 07 only) |
| O7 | `off-interdiction` | INTERDICTION ZONE | Impact | Lagrange, north gate sill | R7 | under |
| O8 | `off-survey-marker` | SURVEY MARKER | Impact | Lagrange, south gate sill | R8 | beside |
| O9 | `off-one-ship` | ONE SHIP AT A TIME | Impact | Lagrange, west gate sill | R9 | under |
| O10 | `off-salvage-rights` | SALVAGE RIGHTS RESERVED | Bahnschrift | Cryo, north gate sill | R10 | under |
| O11 | `off-heating` | HEATING RESTORED NEXT CYCLE | Bahnschrift | Cryo, south gate sill | R11 | under |
| O12 | `off-headcount` | HEADCOUNT ON EXIT | Bahnschrift | Cryo, west gate sill | R12 | under |
| O13 | `off-lane-courtesy` | LANE COURTESY IS MANDATORY | Bahnschrift | Helios, berth clerk board | R13 | under |
| O14 | `off-mass-declared` | ALL MASS DECLARED AT BAY 7 | Bahnschrift | Helios, berth clerk board | R14 | under |
| O15 | `off-breathe-easy` | BREATHE EASY. HELIOS AIR. | Bahnschrift | Helios, berth clerk board | R15 | under |
| O16 | `off-tare` | TARE 40 | Impact | Tethys, every freight car roof | R16 | over (40) |
| O17 | `off-sealed` | SEALED UNDER REF 44-C | Bahnschrift | Tethys, derailed car roofs | R17 | under |
| O18 | `off-scale-4` | ALL CARS WEIGHED AT SCALE 4 | Impact | Tethys, tie bed between rails | R18 | beside |
| O19 | `off-dmc-claim` | DMC CLAIM. REGISTERED. | Bahnschrift | Ceres, the Mill's vault faces | R19 | under |
| O20 | `off-ore-wet` | ORE WEIGHED WET | Bahnschrift | Ceres, the Mill's hopper lips | R20 | beside |

**Answers (20).** Sprayed, except Cryo (scratched in frost).

| # | id | Words | Hand | Why it is the answer |
|---|---|---|---|---|
| R1 | `rep-no-missing` | NO MISSING | spray | the Pit's whole game in two words |
| R2 | `rep-clerks` | CLERKS | spray | reads WEIGH ALL CLERKS (owner seed) |
| R3 | `rep-counted` | COUNTED | spray | reads KEEP HANDS COUNTED: the Pit took some |
| R4 | `rep-for-now` | FOR NOW | spray | the panel breaks when rammed; the answer tells you |
| R5 | `rep-incident-you` | INCIDENT: YOU | spray | rude, never cute; points at the pilot |
| R6 | `rep-13` | 13 | spray | the bay renumbered by hand (owner seed) |
| R7 | `rep-it-followed` | IT FOLLOWED | spray | the zone did not stop what came through |
| R8 | `rep-moved-it` | MOVED IT | spray | the convict's crime, in his own hand |
| R9 | `rep-or-two-tied` | OR TWO. TIED. | spray | the Rope |
| R10 | `rep-ask-them` | ASK THEM | frost | the dead hold the rights |
| R11 | `rep-said-last-cycle` | SAID LAST CYCLE | frost | temperature is class |
| R12 | `rep-counts-short` | COUNT'S SHORT | frost | the airlock count never ends |
| R13 | `rep-so-is-air` | SO IS AIR | spray | the breath debt |
| R14 | `rep-knew-the-mass` | THEY KNEW THE MASS. | spray | canon line, verbatim |
| R15 | `rep-paid-by-the-pit` | PAID BY THE PIT | spray | whose breath it is |
| R16 | `rep-41` | 41 | spray | one tonne more than declared: something rides inside |
| R17 | `rep-its-a-drawer` | IT'S A DRAWER | spray | REF 44-C, typeset the same everywhere, goes nowhere |
| R18 | `rep-scale-4-skims` | SCALE 4 SKIMS | spray | accusation, active, a name |
| R19 | `rep-vein-remembers` | THE VEIN REMEMBERS WHO BLED FOR IT. | spray | Drift canon graffiti, verbatim |
| R20 | `rep-we-dry-the-same` | WE DRY THE SAME | spray | from the Ceres billboard, answered |

**The smiley in eight moods (8).** One art source (the smiley sheets, §4); each mood owned by one place, rationed
to one or two copies per place.

| # | id | Face | Owner |
|---|---|---|---|
| S1 | `smiley-grin` | the logo: X eyes, drip tongue | Foundry deck tag and wall tag, the Hitch, Run Over win |
| S2 | `smiley-stamped` | one eye is a customs stamp ring (ledger bars, no letters) | Tethys derailed car; Run Over "Cashed out" |
| S3 | `smiley-flatline` | X eyes, flat mouth | Kiln's second deck tag (bone chalk `0xd8d2bf`); Run Over defeat |
| S4 | `smiley-wink` | one X, one open eye | Lagrange north-east sill; Run Over "Run ended" |
| S5 | `smiley-teeth` | bared stitched teeth | Reach raider hull tag (drawReachTag) |
| S6 | `smiley-frost` | icicles where the drips were | Cryo east sill (scratched) |
| S7 | `smiley-counting` | each eye a gate of five | Pit kill tally head; Cryo west sill beside R12 |
| S8 | `smiley-crying` | paint running from both eyes | Helios, under the berth board's lip |

**Tally marks (2).** T1 `tally-stroke`: one hand stroke. Also the gate slash (rotated 62 degrees) and the strike
bar across struck words (stretched, 0.28 x official height). T2 `tally-hundred`: twenty gates of five with one
long slash, the mark a full hundred collapses into.

**Faction marks (6).** No letters. F1 `fac-concord`: custody brackets around a dot (Helios berth board, beside O14). F2 `fac-mts`:
a ledger line orbited by a ring (Tethys, sealed cars). F3 `fac-reach`: a boarding hook (Lagrange west sill). F4
`fac-drift`: a drill tooth (Ceres, beside R19). F5 `fac-quiet`: an occluded eye (Cryo south sill). F6
`fac-pitborn`: a weld scar (Foundry start court, beside O1).

**Glyph sets (3).** G1 `glyph-0` to `glyph-9` (stencil digits). G2 `glyph-arrow`. G3
hazard paint: `glyph-triangle` and `glyph-solid` (the chevron band block).

**Paint-over (1).** P1 `patch-paintover`: a grey roller patch with a ghost of something underneath. Helios uses it
above the lip (§3.4).

20 + 20 + 8 + 2 + 6 + 3 + 1 = 60.

## 2. Colour scripts

Paint never emits (LOOK.md; bloom threshold 1.0; paint at most 0.75 luminance). "May glow" lists the only lamps
allowed; a still that shows more is a bug for that place's owner. Swatches are the five colours a painter would
mix for the place.

| Place | Five swatches | Key / fill / rim | May glow (share of a 1280 x 720 frame above bloom) | Official paint / answer paint |
|---|---|---|---|---|
| Foundry | sodium `0xffddaf`, steel-blue shadow `0x2f4f86`, temper straw `0x7a6a44`, hazard yellow `0x8f6c30`, spray magenta `0xd22f78` | sodium pools `0xffddaf` (dir.foundry-works §1) / hemi `0x2f4f86` / `0x82c7ff` | furnace mouths, door pips, pendants, the red press. At most 3 percent | bone `0x706b60`, yellow `0x8f6c30` / magenta `0xd22f78`, cyan `0x2fb7c9` |
| Lagrange | sun orange `0xff8a3d`, cobalt `0x2a4fa8`, buoy amber `0xffb347`, void navy `0x0d1426`, survey chalk `0xd9d4c4` | sun `0xff8a3d` / ambient `0x1a2a4a` / **`0x7cc4ff`** (new: a cool edge so the hull separates from the sun) | buoy pips, gate headers. At most 2 percent | chalk `0xd9d4c4` / hot orange `0xff6a2b` |
| Cryo | ice `0xdfeaff`, cryo cyan `0x65dbff`, steel `0x527cb5`, deep `0x0b1830`, frozen warning `0x9a4a3a` | `0xdfeaff` / `0x527cb5` at 0.70 / `0x65dbff` | hazard beacons and pod windows only. At most 2 percent | faded warning `0x9a4a3a` / frost `0xbfe6ff` |
| Helios Prime | civic cream `0xe8dcc0`, directorate gold `0xffd49a`, service teal `0x2fb7c9`, paint-over grey `0x8a8d90`, estuary amber `0xb5702a` | `0xffd49a` / `0x718bd1` / `0x79d6fa` | berth lights, the Directorate's crown, one station window in three. At most 4 percent | cream `0xe8dcc0` / teal `0x2fb7c9` (under the lip only) |
| Tethys Junction | rose key `0xffd9ec`, cyan edge `0x19e6ff`, magenta shadow `0xd24bff`, rail amber `0xcf7a1e`, freight steel `0x6d7681` | `0xffd9ec` / `0xd24bff` / `0x19e6ff` | rail lines and gear ticks (the yard's lamps), Gate 3. At most 5 percent | customs white `0xe9e2cf` / rose `0xff6fae` |
| Ceres Belt | dust gold `0xd9a23a`, slate teal `0x3e6a70`, ore rust `0x8a4a2a`, mill iron `0x3a3631`, sodium `0xffb45e` | `0xffdfae` / `0xb89468` / `0x52c4e8` | the Mill's hopper mouths and the Cathedral's spine. At most 4 percent; today every face of the yard station glows (see §5 #18) | slate `0xa8b0a8` / gold `0xd9a23a` |

Each place sprays a different colour; no answer colour repeats between places (C2). Tradeoff, spectacle against
clarity: answers are the most saturated paint in each place, so they must never sit inside a threat's footprint.
Every placement in §3 is on a deck, sill, roof, sign board or car roof a ship flies over, never on a hull that shoots.

## 3. Placements

Hall-local Foundry coordinates: +z is screen-up, -x is screen-right (the bay labels already read this way). A
decal reads toward -x. Heights are in world units (WU). At the Foundry camera 1 WU is about 2 px at 1280 x 720 (the
view is about 650 x 400 WU, dir.foundry-works.md §0), and h is a decal's cell height (its letters are about h / 1.7 tall), so h 20 is the legibility floor for an
official in flight and replies are 1.0 to 1.1 times their official. KEEP HANDS CLEAR is h 24 at door mouths and
h 20 at machine bands.

### 3.1 Foundry (FX-PUNK-FOUNDRY-ANSWERS)

| Pair | Official at | h (WU) | Fallbacks if `clear()` refuses |
|---|---|---|---|
| O1 / R1, F6 beside | centre (0, 200), 60 WU screen-down of the pilot start | 20 | (0, 320), (20, 200), (20, 320) |
| O2 / R2 | centre (0, 800) on the freight lane | 26 | (-600, 800), (600, 800), (-1200, 800) |
| O3 / R3 | the door-mouth KEEP HANDS CLEAR whose door is nearest (0, 260) | 24 | none: it always exists |
| O4 / R4 | centre (-125, 104), under `foundry_start_ingots_5` | 20 | (130, 324) under `foundry_start_ingots_4` |
| G1 / R6 | the label of bay 7; if bay 7 placed no label, the lowest-numbered labelled bay | digits 56 as today | none |

Smiley moods: deck tag 1 `smiley-grin` (magenta), deck tag 2 `smiley-flatline` (Kiln's, bone chalk `0xd8d2bf`),
wall tag `smiley-grin`. Three tags in the hall, as now. O5 / R5 live on the gatehouse roof with the tally (§3.2).

### 3.2 The Pit's kill tally (FX-PUNK-PIT-TALLY)

All roof paint sits at y = FOUNDRY_GATEHOUSE.top + 4.3 (above the roof ribs at top + 4.2, below Kiln's board at
top + 4.5) and hides with the roof when the pilot is inside the gatehouse. Kiln's board covers x -420 to -288,
z 227 to 293. Above it: O5 `DAYS WITHOUT INCIDENT 0`, h 14, centre (-354, 324), R5 `INCIDENT: YOU` under it.
Below it, the tally: strokes 1.4 x 9 WU in bone chalk `0xd8d2bf`, pitch 2.4 WU; a gate is four strokes and a
slash; gates 12.4 WU apart from x -298 toward -x; 10 gates a row; two rows (z 205 and z 192) make a hundred.
Completed hundreds collapse to `tally-hundred` marks (h 6 WU, pitch 13) along z 218, at most 9. Head mark
`smiley-counting` 10 WU at (-433, 199). One stroke per kill that Run Over's Kills line counts (the
same rule as src/systems/survivalResults.js: the pilot's kills of run ships, plus brood kills), so the roof and the
results never disagree. Reset on `run:started`; the count lives in the renderer, so a rebuilt hall keeps it.

O5 sits at size 14 (letters about 8 WU): a between-rounds read, not a combat read. Built as one geometry, one draw: the index buffer is [fixed roof paint][hundreds 1..H][the 100 marks in kill
order]; `drawRange.count` reveals the marks, and the index is rewritten only when a hundred completes (at most
nine times a run). No new program: it
shares the hall's `foundry-stencils` material. Tradeoff, density against frame rate: 129 quads, zero new draws
after the first, against a canvas board that would redraw every kill.

### 3.3 Lagrange and Cryo (FX-PUNK-ROOM-ANSWERS)

On each gate sill (THRESHOLD_WIDTH 176 x 132 WU deep), the official at size 15, never over the numeral: at a north
or south gate 96 WU in (40 at a far gate, whose numeral sits deeper), centred across; at an east or west gate
66 WU in and 50 WU to the screen-down side of the numeral. Its answer per its mode. Lagrange (`lagrange_crucible`): north O7, south O8, west O9 plus F3, north-east
`smiley-wink` (replaces the crews' tag there). Cryo (`cryo_drift`): north O10, south O11 plus F5, west O12 plus
`smiley-counting`, east `smiley-frost`. Unlit paint, as the numerals are.

### 3.4 Helios: under the service lip (Changes: FX-STATION-LIFE)

The rule (build_map "Style and restraint"): Helios paints graffiti out everywhere except under the service lip.
The only Helios surface a pilot reads at flight distance is the berth: FX-STATION-LIFE item 5 already builds a
stencil signboard there. At Helios that board is the clerk placard (O13, O14, O15, one per shift), each with its
sprayed answer on the board's lower lip, F1 beside O14, and `smiley-crying` on the lip's right end. Above the lip
(the station body) only `patch-paintover` patches, with no words: DIRECT-STATION-FACES' surface. The harbour
underlay was rejected for this: its quays are 34 WU across and 900 to 2,400 WU out, so no word survives.

### 3.5 Tethys switchyard (FX-PUNK-TETHYS-YARD)

Every freight car roof: O16 `TARE 40` (size 0.6 unit, y 0.56, between the gear-tick rows). `hashId(e.id) % 3
=== 0`: the 40 struck and R16 `41` sprayed inline after it, the way a hand corrects a weight. Derailed cars: O17 + R17 + F2 instead, plus `smiley-stamped` on a derailed car whose
`hashId(e.id) % 7 === 0` (about one in seven). Rails: O18 on the tie bed at each segment's midpoint, size 8 WU, 1.2 WU
toward +z so the tilted answer stays between the rails, reading along the segment (segments under 160 WU get none);
R18 beside it on every second segment (`hashId(e.id) % 2 === 0`).

### 3.6 Ceres

The Mill (FX-MILL-HALVES-LOOK owns the body): O19/R19 plus F4 on the vault faces, O20/R20 on the hopper lips
(Changes).

## 4. Texture sheets and their image prompts

Generated with the Codex image tool (tools/art/IMAGEGEN.md loop: three variants, contact sheet, pick). Every sheet
is **white paint on pure black, opaque**; the atlas tool turns luminance into alpha, so no sheet needs
transparency and no green key can sneak in. Never ask for words, letters or numbers: words are set in code.
Reference image for every prompt: `assets/brand/punk-smiley-spray-white.png`.

**A. Smiley moods 1-4** (`assets/background/punk/smiley-moods-a.png`, 1024 x 1024, 2 x 2):
> A 2 by 2 grid of four spray-painted smiley tags, one per quadrant, each centred with generous black margin, on
> a pure flat black background. White spray paint only, hand-sprayed with a rattle can on metal: soft overspray
> mist at the edges, one or two thin paint drips running down. Same hand and same line weight as the reference
> tag. Top left: X eyes and a grin with a tongue dripping. Top right: one eye is a round rubber-stamp ring with
> bars inside, the other eye an X, grin. Bottom left: X eyes, mouth a flat straight line. Bottom right: one eye an
> X, one eye a plain open dot, sly grin. Punk, defiant, crude. No letters, no numbers, no words, no colour, no
> background texture, no frame, no drop shadow.

**B. Smiley moods 5-8** (`smiley-moods-b.png`, same layout):
> Same sheet, same hand. Top left: grin of bared stitched teeth. Top right: X eyes, grin, with icicles hanging
> from the circle where drips would be. Bottom left: each eye is a tally gate of five (four strokes and a slash),
> flat grin. Bottom right: X eyes, grin, paint running heavily down from both eyes like tears.

**C. Faction marks** (`assets/background/punk/faction-marks.png`, 1536 x 1024, 3 x 2):
> A 3 by 2 grid of six flat stencil marks, white on pure flat black, each centred in its cell with black margin.
> Cut-stencil look with bridges in the cut, slightly chipped paint edges. Row one: square custody brackets around
> a single dot; a straight ledger line orbited by an open ring; a boarding hook like a grappling claw. Row two: a
> single drill tooth; an eye with a horizontal bar covering its pupil; a jagged weld seam scar. Industrial,
> neon-clockwork crew marks, not fantasy runes, not occult sigils. No letters, no numbers.

**D. Hand marks** (`assets/background/punk/hand-marks.png`, 1024 x 1024, 2 x 2):
> A 2 by 2 grid on pure flat black, white paint. Top left: one single vertical hand-painted brush stroke, tapered
> ends, slightly dry. Top right: twenty tally gates of five in four rows, with one long diagonal slash through
> all of them. Bottom left: a wide flat roller patch of paint with uneven edges, translucent enough that a faint
> ghost of an older spray tag shows beneath it. Bottom right: a dense tileable field of fine paint chips and
> scuffs for stencil wear, edge to edge. No letters, no numbers.

Negative for every sheet: no fantasy runes, no torches, no steampunk valves, no cyberpunk city glow, no holograms,
no text, no green background, no gradient background, no vignette.

## 5. The twenty places that look cheapest today, and the fix

| # | Where | What is cheap | Fix (row) |
|---|---|---|---|
| 1 | Foundry, patched start piles | a red primitive X on plate reads as a placeholder crate | the X becomes two sprayed `tally-stroke` marks, and PANEL SECURED / FOR NOW beside it (Changes: FX-R-REFVID-06; FX-PUNK-FOUNDRY-ANSWERS) |
| 2 | Foundry door mouths | KEEP CLEAR is ochre mush | one-line Impact, `0x8f6c30` (FX-PUNK-DECAL-KIT) |
| 3 | Foundry bays | every number clean; no one lives here | BAY 07 struck, 13 sprayed (FX-PUNK-FOUNDRY-ANSWERS) |
| 4 | Foundry tags | one smiley, mirrored | grin and flatline (FX-PUNK-FOUNDRY-ANSWERS) |
| 5 | Kiln's board | lamp dots, no kills | the Pit tally (FX-PUNK-PIT-TALLY) |
| 6 | Gatehouse roof | a flat navy slab | DAYS WITHOUT INCIDENT 0 / INCIDENT: YOU, and the tally (FX-PUNK-FOUNDRY-ANSWERS, FX-PUNK-PIT-TALLY) |
| 7 | Foundry gate apron | zebra bars read as a pedestrian crossing | already FX-FOUNDRY-FLOOR-PAINT (tape) |
| 8 | Lagrange sills | a numeral on bare steel | INTERDICTION ZONE / IT FOLLOWED and two more (FX-PUNK-ROOM-ANSWERS) |
| 9 | Lagrange ship | orange key and orange rim: the hull melts into the sun | cool rim `0x7cc4ff` (FX-PUNK-LAGRANGE-RIM) |
| 10 | Cryo sills | a numeral on bare steel | frost-scratched answers (FX-PUNK-ROOM-ANSWERS) |
| 11 | Cryo hall | a ship on black; nothing says a hundred ships died here | still cheap after this job: needs a set-dressing row (Disagreements) |
| 12 | Run Over | dark rounded card, the same smiley on every ending | the smiley's mood is the verdict (FX-PUNK-RUN-OVER-MOOD); plate skin (Changes: FX-53) |
| 13 | Station industry screen | dark rounded SaaS cards | riveted plate, radius 0 (Changes: FX-53) |
| 14 | Helios first frame | black and a white crate | FX-HELIOS-FIRST-FRAME; then the berth board's answers (Changes: FX-STATION-LIFE) |
| 15 | Helios Directorate Tower | a pasted cream skyscraper | FX-SECTOR-WONDER (already) |
| 16 | Helios station | every window row lit: a toy city | one window in three lit (Changes: DIRECT-STATION-FACES) |
| 17 | Tethys freight | bare boxes on lit rails | TARE 40 / 41 (FX-PUNK-TETHYS-YARD) |
| 18 | Ceres yard station | every face glows orange | glow only at hopper mouths and docks (Changes: FX-YARD-IS-A-PLACE) |
| 19 | Markings atlas | 32 marks built, shown nowhere | deleted (STRUCT-PUNK-MARKINGS-DELETE) |
| 20 | Spill crate (incoming) | hand-drawn circle smiley, sans-serif | shared smiley and stencil font (Changes: FX-SPILL-CRATE-LOOK) |

## 6. Tradeoffs, settled

- **One 2048 atlas (16 MB of GPU memory, 21 with mips) against three systems.** It replaces a 4 MB atlas and a
  canvas path, and every place samples one texture with one program. The Intel iGPU budget holds: one new draw in the
  Foundry (the roof paint), none in the rooms, one shared material across all freight cars.
- **Teaching against discovery.** The answers are never explained, never captioned, never on the HUD. A pilot who
  reads them gets the world; one who does not loses nothing.
- **Novelty now against later.** Ceres and the Helios station body go through their owners' rows; the first hour
  gets Foundry, Lagrange, Cryo, Helios underlay and Tethys first.
- **Generated against code-drawn.** Faces and marks are generated (a hand); words are code-drawn (exact,
  editable, voice-checked). The two meet only in the atlas tool.

## 7. The jobs (group `punk-layer`)

| Id | Board | p | Builds |
|---|---|---|---|
| FX-PUNK-SMILEY-SHEETS | art | 16 | sheets A and B |
| FX-PUNK-MARK-SHEETS | art | 16 | sheets C and D |
| FX-PUNK-DECAL-ATLAS | art | 17 | library JSON, atlas tool, atlas, cell table, the voice test over every word |
| FX-PUNK-DECAL-KIT | art | 18 | the kit; the Foundry deck and room sills move to it |
| FX-PUNK-SMILEY-KIT | art | 18 | the hull smiley moves to it in moods (Reach bares teeth); old atlas deleted |
| FX-PUNK-FOUNDRY-ANSWERS | art | 19 | §3.1 |
| FX-PUNK-PIT-TALLY | art | 20 | §3.2 (roof paint, O5/R5 and the tally) |
| FX-PUNK-ROOM-ANSWERS | art | 21 | §3.3 |
| FX-PUNK-LAGRANGE-RIM | art | 22 | the cool rim |
| FX-PUNK-RUN-OVER-MOOD | ui | 23 | mood smiley on Run Over |
| FX-PUNK-TETHYS-YARD | art | 29 | §3.5 |
| STRUCT-PUNK-MARKINGS-DELETE | ember | 33 | delete the unused markings atlas |

## Changes to existing rows (the lead applies these)

- **FX-53** (results and industry layouts): the plate skin is `border-radius: 0`, a 2 px riveted border in
  `#3a3631` with 4 px rivets at the corners, and each section heading set as a stencil (letter-spacing 0.12em,
  uppercase, bone `#e9e2cf`). No dark rounded cards remain in `src/ui/orrery/crucibleResultsLayouts.js` or
  `station-industryLayouts.js`.
- **FX-R-REFVID-06-FOUNDRY-LANDSCAPE** (foundryLevelArchitecture.js): the patched piles' red X is drawn as two
  `tally-stroke` decals from `src/render/punkDecals.js` in magenta `0xd22f78`, crossed at 70 degrees, not as
  primitive bars. Depends on FX-PUNK-DECAL-KIT.
- **FX-SPILL-CRATE-LOOK**: draw the crate's smiley with `drawSmileyCell(ctx, 196, 196, 70, 0xff2bd6)` from
  src/render/smileyMark.js instead of the hand-drawn circle, and set its words in
  `'bold 26px Impact, "Bahnschrift", sans-serif'`.
- **FX-MILL-HALVES-LOOK**: after FX-PUNK-DECAL-KIT lands, the Mill's two vault faces carry O19/R19 plus F4 and its
  hopper lips carry O20/R20 (§3.6), built with `buildPunkDecalGeometry`, official slate `0xa8b0a8`, answer gold
  `0xd9a23a`.
- **DIRECT-STATION-FACES**: Helios's station body carries only `patch-paintover` patches (grey `0x8a8d90`, two to
  four per face, never with words), and one window in three is lit.
- **FX-YARD-IS-A-PLACE**: the Ceres yard station keeps emissive only on hopper mouths and dock lips (Ceres glow
  budget, §2); window rows drop to one in four lit.
- **CONTENT-KILN-LINE-BANK**: add the line Kiln says when the Pit tally completes its first hundred: "You've
  outdrawn the house."
- **FX-STATION-LIFE** item 5 (the berth signboard): add dependsOn FX-PUNK-DECAL-KIT. The board's words are
  atlas cells built with `buildPunkDecalGeometry` and `punkDecalMaterial({ lit: true })` from
  src/render/punkDecals.js, not canvas text. At Helios (`sector_helios_prime`) the board shows O13, O14 and O15 in
  turn (one per 90 s), each with its answer from `answeredPair` in `PUNK_PAINT.helios` (official `0xe8dcc0`,
  answer `0x2fb7c9`) on the board's lower lip, F1 beside O14, and `smiley-crying` (size 0.6 x the board height) at
  the lip's right end. Other stations show the official alone: graffiti is a Helios-lip and crew-place thing.

## Disagreements (building on the call anyway)

- docs/worldbuilding ART-PROMPTS.md puts "neon cyberpunk" in its global negative; the house style is neon
  clockwork, so these prompts negate "cyberpunk city glow" and "holograms" instead, never neon.
- Canon says the kill feed never aggregates (+1 each). The Pit tally collapses each hundred into one mark: it is
  the hand's record, not the log's, and below a hundred every stroke stands alone.
- "Every official sign has one answer" is taken per sign type, on the copy met first, not on every copy (§0).
- Cryo still reads as a ship on black after this job; decals cannot carry a hall of dead ships. It needs its own
  set-dressing row; this brief does not invent one.
