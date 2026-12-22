# Score brief · tempo, layers, figures, stings and the thirty hero sounds

> **21 December 2026.** The numbers, words and order in [the hit game](dir.hit-game.md) win over this sheet. The band follows the haul: bass at one aboard, drums at three, guitar at five, and only the bass for two bars after a burst.

**What the player gets.** Each place has its own music: the Foundry hammers in straight punk eighths, Lagrange
swings like something in orbit, Cryo plays a broken skating-rink waltz on glass. Helios sounds like a dock radio
at shift change, Ceres like a miners' dirge, Tethys like a freight train. Drums come in with danger and leave with
it. Every boss has four notes that come back upside down when it dies. A perfect Rope release rings in the
music's key. When a composer or licensed tracks arrive, they plug into an arrangement whose tempos, keys, layers
and stings are already decided, and the music fits on the first day.

**Files it touches.** New: `src/data/scoreSheet.js` (places: tempo, meter, key, stems), `src/audio/scoreKitPercussion.js`,
`src/audio/scoreKitTones.js`, `src/audio/scoreKitLeads.js` (the instruments), `src/audio/placePatterns.js` (what each
layer plays). Edited: `src/audio/audioSystem.js`, `src/audio/handlers/swarm.js`, `src/audio/handlers/world.js`,
`src/audio/handlers/combat.js`, `src/audio/handlers/ui.js`, `src/audio/elementaryVoices.js`, `src/data/audioRecipes.js`, `src/audio/recipeCaptions.js`.

**Check in play.** Foundry round 1 to round 6, with sound on, then muted. Then Lagrange round 1 and Cryo round 1, then
undock at Helios and get a hostile inside gun range. Listen for four things. The Foundry is in a minor key with a
half-step clank, A to B-flat. A perfect release rings the fifth, and a second one inside 4 s rings the tonic a fourth above. The
Maw's four notes fall a tritone. Muted, nothing is lost: every sting has a caption and a picture.

Designed by DIRECT-SCORE-BRIEF, 21 December 2026. Recipes: world recipe 9 (sound cue) and 10 (music) in
`docs/BUILD_RECIPES.md`. Sound plan: `design/overhaul/09_SOUND.md`. Owner rulings, `build_map.md` and the rows
FX-MUSIC-ARRANGEMENT, FX-ROUND-MUSIC, FX-BOSS-FIGURES, FX-BOSS-FIGURE-FALL, FX-VERB-SOUNDS-WHOLE and
FX-ROOM-SOUND-IDENTITY win over anything here except the changes listed under "Changes to existing rows".

---

## Part A · The sound of the game

**One line for the composer:** a punk band that broke into a clock factory and plays on what it found.

| Family | What it is | Where it is heard |
|---|---|---|
| Kick, "the anvil" | a sledge on a drop-forged plate: a 55 to 160 Hz thump with a 2.4 kHz clank on top | every place's pulse |
| Snare, "the brake" | a brake drum hit with a pipe: three inharmonic partials and a noise crack | Foundry, Lagrange, Helios, Ceres |
| Hi-hat, "the chain" | a short length of chain dropped on plate: three link clicks inside 25 ms | every place |
| The tick | a watch escapement, tick and tock at 3.9 and 3.3 kHz, very quiet | under every pulse, as the clock under the band |
| Brushes | a wire brush across cold plate | Cryo |
| Rail clack | a wheel over a rail joint, two hits 45 ms apart | Tethys |
| Guitar through a tin radio | power chords, band-limited to 400 to 3,600 Hz, hard-clipped, with a 7 ms spring slap | harmony everywhere; clean with tremolo for the Helios lead |
| Fuzz bass | square and saw through a cracked cabinet, low-passed at 900 Hz | bass everywhere except Cryo |
| Leads | tuned steel offcuts (Foundry), a bowed saw (Lagrange), a glass harmonica (Cryo), a clean tin-radio guitar (Helios), a harmonica through a bullhorn (Ceres), a lap steel (Tethys) | one per place |

**Never:** orchestral strings or brass, choirs, cinematic "braams", EDM supersaws or sidechain pumping, fantasy bells
or runes, steampunk valve hiss used as music. Today's synthesised score is progressive house (909 kicks, Am9 pads,
sidechain pump in `src/audio/scoreDirector.js` `buildStemVoices`); this brief replaces its palette, not its
architecture.

**Why the bass sits at 110 Hz, not 55 Hz.** The owner plays on a laptop whose speakers roll off under about 150 Hz. A fuzz
bass at A2 puts its fundamental near the speaker's floor and its harmonics in range. A composer may double it an
octave down for headphones. The game never depends on the low octave.

**The Foundry's clock is not the band's.** `dir.foundry-works.md` makes the Escapement's 3 s click-click-CLACK and the
presses' 2 s stamps the hall's own clock. The score runs on the audio clock and the machines on sim time, which stops
for telekinesis and hitstop, so the two can never be phase-locked. The call: keep them clearly unrelated. At 140 BPM,
3 s is exactly 7 beats, a cross-rhythm that sounds deliberate. A near-match such as 120 BPM would drift into flams.
The score's tick is a wristwatch at 3.9 kHz. The Escapement is a hall-sized CLACK under 400 Hz. They never sound alike.

---

## Part B · The six places

The three rooms share the tonic A. The Pit is one building under Helios, a Swarm run feels like one record, and every
boss figure (rooted on A in FX-BOSS-FIGURES) sits in every room. The rooms differ by mode, meter, tempo and lead. The
sectors keep the keys `SECTOR_SCORE_IDENTITY` already gives them (`src/audio/scoreDirector.js:70`). Each room's
(tonic, mode) pair is unused by any sector, so `scoreIdentitiesAreDistinct()` still holds.

| Place (id) | Tempo | Meter, steps per bar | Key | Lead | The feel |
|---|---|---|---|---|---|
| The Foundry (`helios_core`) | 140 | 4/4, 16 | A phrygian | tuned steel offcuts, struck | Downstroke punk in a working hall. The band hammers, the half-step A to B-flat clanks like a press, and the watch tick runs under it all. |
| Lagrange (`lagrange_crucible`) | 96 dotted-quarter | 12/8, 12 | A mixolydian | bowed saw, sliding | A slow swing, like something in orbit. Surf guitar through a tin radio, and a bass that walks round the core. The saw bends between long notes the way a slung body bends round the well. |
| Cryo (`cryo_drift`) | 168 | 3/4, 12 | A lydian | glass harmonica, with a music box | A broken skating-rink waltz. Oom-pah-pah on brushed plate, the raised fourth hanging in the cold, and everything slides. |
| Helios Prime (`sector_helios_prime`) | 92 | 4/4, 16 | A dorian | clean tin-radio guitar with tremolo | A dock radio at shift change. Unhurried, warm and working, with a station clock ticking on the quarter. |
| Ceres Belt (`sector_ceres_belt`) | 76 | 4/4, 16 | F# aeolian | harmonica through a bullhorn | A miners' dirge. Half-time and heavy, with a sludge bass a drill rig would be proud of. |
| Tethys Junction (`sector_tethys_junction`) | 116, shuffled (swing 0.62) | 4/4, 16 | C mixolydian | lap steel through a tin radio | A freight train: boom on the anvil, clack on the rail joint, and a slide guitar leaning on the flat seventh. |

**Stems and their lengths in bars** (the loop lengths a composer delivers; seconds are bar-exact):

| Place | Bar length | Pulse | Bass | Harmony | Lead |
|---|---|---|---|---|---|
| The Foundry | 1.7143 s | 2 bars · 3.429 s | 4 · 6.857 s | 8 · 13.714 s | 8 · 13.714 s |
| Lagrange | 2.5 s | 1 · 2.5 s | 4 · 10 s | 4 · 10 s | 8 · 20 s |
| Cryo | 1.0714 s | 2 · 2.143 s | 4 · 4.286 s | 8 · 8.571 s | 16 · 17.143 s |
| Helios Prime | 2.6087 s | 2 · 5.217 s | 4 · 10.435 s | 8 · 20.870 s | 8 · 20.870 s |
| Ceres Belt | 3.1579 s | 1 · 3.158 s | 2 · 6.316 s | 4 · 12.632 s | 8 · 25.263 s |
| Tethys Junction | 2.0690 s | 2 · 4.138 s | 4 · 8.276 s | 8 · 16.552 s | 8 · 16.552 s |

**What the layers mean in each door.** In a Swarm room the rules are FX-MUSIC-ARRANGEMENT's: pulse always, bass at half the cast
alive, harmony with two or more level-up cards, lead while a chain lives and for 4 bars after. FX-ROUND-MUSIC forces layers per round. In an
Adventure sector the same four layers read differently. Calm travel plays harmony and lead, like a radio in the cabin.
The danger layer is pulse and bass: they enter when the law is after the pilot or a hostile is inside gun range, and leave 8 s after.
Docked, the lead plays alone through the station's speaker, low-passed at 2.5 kHz. **In Adventure the drums are the danger.**
Title: the Foundry's harmony and lead, no drums, the band tuning up behind the door. Run Over: the last room's harmony alone.

A sector with no row here (every sector after version 1) plays Helios's patterns in its own `SECTOR_SCORE_IDENTITY` key, at
92 BPM plus twice the identity's `tempo` offset. There is one music engine and no second path.

---

## Part C · The stand-in score: what each layer plays

This is the synthesised score until real music arrives. It is also the composer's sketch: a composer keeps the tempo,
key, meter, layer lengths and each lead's hook rhythm, and replaces the sounds.

**Notation.** One character per step. `.` is a rest, `x` a hit at 0.7 times the track's `vel`, `X` a hit at full `vel`. `|` marks a bar
line and is stripped before reading. A pitched track gives either `notes` (one per hit, in order) or `roots` (one per bar; every hit
in that bar plays it). Numbers are semitones above the place's tonic. Frequency: `hz = 440 * 2 ** ((tonic + semis) / 12 + (octave - 4))`,
with `tonic` from Part B (A = 0, F# = -3, C = 3). `chord` adds every listed interval to each hit; `arp` adds one, cycling by hit
index. `len` is a note length in steps. `legato: true` holds a note until that track's next hit and wraps at the loop's end.
`swing` delays every odd step by `(swing - 0.5) * 2 * stepS`.

```js
export const PLACE_PATTERNS = {
  helios_core: {
    pulse: [
      { voice: 'anvil', vel: 1.0, steps: 'X.......X.x.....|X.......X.....x.' },
      { voice: 'brake', vel: 0.9, steps: '....X.......X...|....X.......X..X' },
      { voice: 'chain', vel: 0.6, steps: 'x.x.x.x.x.x.x.x.|x.x.x.x.x.x.X.x.' },
      { voice: 'tick', vel: 0.25, steps: 'xxxxxxxxxxxxxxxx|xxxxxxxxxxxxxxxx' },
    ],
    bass: [
      { voice: 'fuzz_bass', vel: 0.9, octave: 2, len: 2, steps: 'x.x.x.x.x.x.x.x.|x.x.x.x.x.x.x.x.|x.x.x.x.x.x.x.x.|x.x.x.x.x.x.X.X.',
        notes: [0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 3, 1, 0, 0, 0, 0, 0, 0, 1, 0, 8, 8, 7, 7, 5, 3, 1, 1] },
    ],
    harmony: [
      { voice: 'radio_guitar', vel: 0.8, octave: 3, len: 2, chord: [0, 7, 12], steps: 'X..x..x.X..x..x.|X..x..x.X..x..x.|X..x..x.X..x..x.|X..x..x.X..x..x.|X..x..x.X..x..x.|X..x..x.X..x..x.|X..x..x.X..x..x.|X..x..x.X..x..x.',
        roots: [0, 0, 1, 0, 8, 10, 1, 0] },
    ],
    lead: [
      { voice: 'plate', vel: 0.9, octave: 4, legato: true, steps: 'X...x.x.X.......|x.x.x.x.X.......|X...x.x.X.......|X.......x.x.x.x.|X...x.x.X.......|x.x.x.x.X.......|X.x.X.x.X.x.X.x.|X.......X.......',
        notes: [7, 8, 7, 0, 3, 1, 0, 1, 0, 7, 8, 10, 12, 13, 12, 10, 8, 7, 7, 8, 7, 0, 3, 1, 0, 1, 0, 12, 12, 10, 10, 8, 8, 7, 7, 1, 0] },
    ],
  },
  lagrange_crucible: {
    pulse: [
      { voice: 'anvil', vel: 1.0, steps: 'X.....x.....' },
      { voice: 'brake', vel: 0.85, steps: '...X.....X..' },
      { voice: 'chain', vel: 0.55, steps: 'x.xx.xx.xx.x' },
      { voice: 'tick', vel: 0.3, steps: 'x..x..x..x..' },
    ],
    bass: [
      { voice: 'fuzz_bass', vel: 0.85, octave: 2, legato: true, steps: 'X..x..X..x..|X..x..X..x..|X..x..X..x..|X..x..X..x..',
        notes: [0, 4, 7, 9, 10, 9, 7, 4, 5, 9, 12, 9, 7, 5, 4, 2] },
    ],
    harmony: [
      { voice: 'radio_guitar', vel: 0.7, octave: 3, len: 5, chord: [0, 7, 12], steps: 'X.....X.....|X.....X.....|X.....X.....|X.....X.....',
        roots: [0, 10, 5, 0] },
    ],
    lead: [
      { voice: 'saw_bow', vel: 0.9, octave: 3, legato: true, steps: 'X...........|X.....X.....|X...........|X.....X.....|X...........|X.....X.....|X...........|X...........',
        notes: [16, 14, 12, 9, 7, 10, 16, 19, 17, 14, 12] },
    ],
  },
  cryo_drift: {
    pulse: [
      { voice: 'anvil', vel: 0.9, steps: 'X...........|X...........' },
      { voice: 'brush', vel: 0.8, steps: '....x...x...|....x...x...' },
      { voice: 'chain', vel: 0.5, steps: '..x...x...x.|..x...x...X.' },
      { voice: 'tick', vel: 0.3, steps: 'x.x.x.x.x.x.|x.x.x.x.x.x.' },
    ],
    bass: [
      { voice: 'cable_bass', vel: 0.9, octave: 2, legato: true, steps: 'X.......x...|X.......x...|X.......x...|X.......x...',
        notes: [0, 7, -1, 7, -3, 4, 2, 6] },
    ],
    harmony: [
      { voice: 'music_box', vel: 0.7, octave: 5, len: 2, arp: [0, 4, 7, 11, 7], steps: '..x.x.x.x.x.|..x.x.x.x.x.|..x.x.x.x.x.|..x.x.x.x.x.|..x.x.x.x.x.|..x.x.x.x.x.|..x.x.x.x.x.|..x.x.x.x.x.',
        roots: [0, 0, -1, -1, -3, -3, 2, 6] },
    ],
    lead: [
      { voice: 'glass', vel: 0.85, octave: 4, legato: true, steps: 'X...x...x...|X...........|X...x...x...|X...........|X...x...x...|X...........|X...x...x...|X...........|X...x...x...|X...........|X...x...x...|X...........|X...x...x...|X...........|X...x...x...|X...........',
        notes: [4, 6, 7, 9, 7, 6, 4, 2, 4, 6, 11, 9, 7, 6, 2, 0, 16, 18, 19, 21, 19, 18, 16, 14, 16, 18, 23, 21, 18, 16, 14, 12] },
    ],
  },
  sector_helios_prime: {
    pulse: [
      { voice: 'anvil', vel: 0.85, steps: 'X.......X.......|X.......X...x...' },
      { voice: 'brake', vel: 0.75, steps: '....X.......X...|....X.......X...' },
      { voice: 'chain', vel: 0.45, steps: 'x.x.x.x.x.x.x.x.|x.x.x.x.x.x.x.x.' },
      { voice: 'tick', vel: 0.3, steps: 'x...x...x...x...|x...x...x...x...' },
    ],
    bass: [
      { voice: 'fuzz_bass', vel: 0.75, octave: 2, len: 3, steps: 'X...x...x...x...|X...x...x...x...|X...x...x...x...|X...x...x...x...',
        notes: [0, 0, 10, 10, 7, 7, 5, 5, 3, 3, 5, 5, 7, 7, 9, 10] },
    ],
    harmony: [
      { voice: 'radio_clean', vel: 0.6, octave: 3, len: 1, chord: [0, 7, 12], steps: '..x...x...x...x.|..x...x...x...x.|..x...x...x...x.|..x...x...x...x.|..x...x...x...x.|..x...x...x...x.|..x...x...x...x.|..x...x...x...x.',
        roots: [0, 0, 5, 5, 10, 10, 7, 7] },
    ],
    lead: [
      { voice: 'radio_clean', vel: 0.8, octave: 4, legato: true, steps: 'X...x...x.x.X...|X...............|X...x...x.x.X...|X.......x.......|X...x...x.x.X...|X.......x.......|x.x.x.x.X.......|X...............',
        notes: [7, 9, 10, 9, 7, 0, 3, 5, 7, 5, 3, 2, 0, 7, 9, 10, 9, 7, 12, 10, 9, 7, 5, 3, 2, 0] },
    ],
  },
  sector_ceres_belt: {
    pulse: [
      { voice: 'anvil', vel: 1.0, steps: 'X.........X.....' },
      { voice: 'brake', vel: 0.9, steps: '........X.......' },
      { voice: 'chain', vel: 0.5, steps: 'x...x...x...x...' },
      { voice: 'tick', vel: 0.2, steps: 'x.x.x.x.x.x.x.x.' },
    ],
    bass: [
      { voice: 'fuzz_bass', vel: 1.0, octave: 2, legato: true, steps: 'X.......X...x...|X...........x.x.',
        notes: [0, 0, -2, 0, 3, 2] },
    ],
    harmony: [
      { voice: 'radio_guitar', vel: 0.75, octave: 3, len: 14, chord: [0, 7, 12], steps: 'X...............|X...............|X...............|X...............',
        roots: [0, 8, 3, 10] },
    ],
    lead: [
      { voice: 'harmonica_horn', vel: 0.85, octave: 4, legato: true, steps: 'X.......X.......|X...............|X.......X.......|X...............|X.......X.......|X.......x.x.x...|X.......X.......|X...............',
        notes: [7, 8, 7, 3, 5, 0, 7, 10, 12, 10, 8, 7, 8, 7, 0] },
    ],
  },
  sector_tethys_junction: {
    pulse: [
      { voice: 'anvil', vel: 0.9, steps: 'X.......X.......|X.......X.......' },
      { voice: 'rail_clack', vel: 0.85, steps: '....X.......X...|....X.......X..X' },
      { voice: 'chain', vel: 0.5, steps: 'x.x.x.x.x.x.x.x.|x.x.x.x.x.x.x.x.' },
      { voice: 'tick', vel: 0.3, steps: 'x...x...x...x...|x...x...x...x...' },
    ],
    bass: [
      { voice: 'fuzz_bass', vel: 0.8, octave: 1, len: 3, steps: 'X...x...X...x...|X...x...X...x...|X...x...X...x...|X...x...X...x...',
        notes: [0, 7, 0, 7, 5, 12, 5, 12, 7, 14, 7, 14, 0, 7, 10, 7] },
    ],
    harmony: [
      { voice: 'radio_guitar', vel: 0.6, octave: 2, len: 1, chord: [0, 7, 12], steps: '..x...x...x...x.|..x...x...x...x.|..x...x...x...x.|..x...x...x...x.|..x...x...x...x.|..x...x...x...x.|..x...x...x...x.|..x...x...x...x.',
        roots: [0, 0, 5, 5, 7, 7, 10, 0] },
    ],
    lead: [
      { voice: 'lap_steel', vel: 0.8, octave: 3, legato: true, steps: 'X.......x...x...|X...............|X.......x...x...|X...............|X.......x...x...|X.......x.......|x...x...x...x...|X...............',
        notes: [4, 7, 9, 7, 10, 9, 7, 4, 4, 7, 12, 10, 9, 7, 5, 4, 2, 0] },
    ],
  },
};
```

Each track's step string is `stepsPerBar × bars` long, using the stem lengths in Part B. `notes` has one entry per hit and `roots`
one per bar. FX-PLACE-PATTERNS' test proves both for every track. The hooks to keep, in words: the Foundry lead's E-F-E-A answered by
C-B♭-A-B♭-A. Lagrange's saw falls a whole tone from C#. The Cryo waltz rises C#-D#-E to F# and returns. Helios walks E-F#-G-F#-E down
to A. Ceres's harmonica cries a semitone, C# to D. The Tethys steel climbs to the flat seventh and slides home.

---

## Part D · The instruments

Every voice is a function `(ctx, dest, t, opts) => sources[]` that starts its own nodes at audio time `t`, connects to `dest`,
clamps any length to 3.5 s (3.3 s for the leads, so glass's 0.6 s release still ends in time), stops every source by `t + 4` s at the latest, and returns the started source nodes. `opts.vel` (0..1) scales the peak. Pitched
voices take `opts.hz` and `opts.durS`. Gains below are peaks before `vel`. "exp decay to D s" means
`gain.setValueAtTime(peak, t)` then `exponentialRampToValueAtTime(0.0001, t + D)`. No voice uses `Math.random`: noise
comes from one shared buffer built once per context with a fixed LCG (seed 0x5EED), the way `test/helpers/audioOffline.mjs`
builds its noise.

**Percussion** (`src/audio/scoreKitPercussion.js`, export `PERCUSSION_VOICES`):

| Voice | Recipe |
|---|---|
| `anvil` | Sine 160 Hz with frequency exp ramp to 48 Hz over 0.09 s, attack 0.002 s, peak 0.9, exp decay to 0.32 s. Plus two square oscillators at 2,380 and 3,170 Hz into one band-pass at 2,600 Hz Q 6, peak 0.18, exp decay to 0.12 s. |
| `brake` | Three triangles at 330, 495 and 742 Hz, peaks 0.25, 0.15 and 0.08, exp decay to 0.25 s. Plus noise band-passed at 1,900 Hz Q 0.9, peak 0.35, exp decay to 0.09 s. |
| `chain` | Noise high-passed at 6,000 Hz, three bursts at +0, +0.011 and +0.023 s with peaks 0.22, 0.13 and 0.08, each with exp decay to 0.012 s. When `opts.accent` is true (an `X` step), the last burst decays to 0.18 s instead (open chain). |
| `tick` | One sine burst of 6 ms, peak 0.08, at 3,900 Hz, or 3,300 Hz when `opts.tock` is true (the player passes `tock` on odd hits). |
| `brush` | Noise band-passed at 3,500 Hz Q 0.7, attack 0.01 s, peak 0.12, exp decay to 0.14 s. |
| `rail_clack` | Two hits 0.045 s apart, each a square at 1,250 Hz into a band-pass at 1,400 Hz Q 3 (peak 0.22, exp decay to 0.06 s) plus noise (peak 0.1, exp decay to 0.02 s). |

**Chords and bass** (`src/audio/scoreKitTones.js`, export `TONE_VOICES`):

| Voice | Recipe |
|---|---|
| `plate` | Four sines at `hz` times 1, 2.32, 4.25 and 6.63, peaks 0.32, 0.16, 0.09 and 0.045, exp decay to `max(0.6, durS)`, then 0.5, 0.33 and 0.25 of that for the upper three. Plus a 4 ms noise strike high-passed at 2,000 Hz, peak 0.12. |
| `radio_guitar` | Two sawtooths at `hz` detuned -7 and +7 cents, into a WaveShaper with curve `tanh(4x)` (1,024 points), then a band-pass at 1,600 Hz Q 0.55, then a high-pass at 380 Hz. A spring slap: a DelayNode of 0.007 s with feedback 0.35 in parallel. Envelope: attack 0.004 s, peak 0.16, hold to `durS`, linear release over 0.08 s. |
| `radio_clean` | As `radio_guitar`, with the shaper curve `tanh(1.5x)` and a tremolo: a 5.5 Hz sine LFO at depth 0.35 on the output gain. |
| `fuzz_bass` | A square and a sawtooth at `hz` into the curve `tanh(3x)`, then a low-pass at 900 Hz Q 0.9. Attack 0.005 s, peak 0.3, hold to `0.9 * durS`, linear release over 0.06 s. |
| `cable_bass` | A triangle at `hz` (peak 0.3) and a sine at `2 * hz` (peak 0.09). A low-pass starts at 1,200 Hz and exp-ramps to 300 Hz over 0.4 s. Attack 0.002 s, exp decay to `max(1.4, durS)`. |

**Leads** (`src/audio/scoreKitLeads.js`, export `LEAD_VOICES`):

| Voice | Recipe |
|---|---|
| `saw_bow` | A sine at `hz`. When `opts.fromHz` is given, the frequency starts there and exp-ramps to `hz` over 0.12 s. Vibrato: a 5.2 Hz LFO whose depth ramps from 0 to 9 cents (as detune) over 0.3 s. Bow hair: a sawtooth at `hz` into a band-pass at `3 * hz` Q 4, peak 0.02. Attack 0.12 s, peak 0.22, hold to `durS`, release over 0.25 s. |
| `glass` | Sines at `hz`, `2 * hz` and `3 * hz`, peaks 0.2, 0.036 and 0.012. A 4 Hz tremolo at depth 0.1. Attack 0.09 s, hold to `durS`, release over 0.6 s. |
| `music_box` | A sine at `hz` (peak 0.14) and a sine at `5.4 * hz` (peak 0.017). Attack 0.001 s, exp decay to 1.1 s. |
| `harmonica_horn` | A sawtooth and a square at `hz`, into a band-pass at 1,100 Hz Q 1.2, the curve `tanh(2.5x)`, a high-pass at 500 Hz and a low-pass at 3,000 Hz (the bullhorn). Pitch starts 80 cents flat (detune -80) and ramps to 0 over 0.09 s. A 6 Hz vibrato at 12 cents starts at +0.25 s. Attack 0.03 s, peak 0.18, hold to `durS`, release over 0.12 s. |
| `lap_steel` | A triangle (peak 0.18) and a sawtooth (peak 0.07) at `hz`. When `opts.fromHz` is given, both slide from it over 0.09 s. Then a low-pass at 2,400 Hz, a band-pass at 1,600 Hz Q 0.55 (the radio) and the same 7 ms spring slap as `radio_guitar`. Attack 0.003 s, exp decay to 0.3 times peak over 0.5 s, hold to `durS`, release over 0.15 s. |

---

## Part E · Boss figures

The figures are FX-BOSS-FIGURES' to build, and FX-BOSS-FIGURE-FALL's to play falling. Roots and timbres are in `dir.bosses.md` D3.
The Maw changes, as written under "Changes to existing rows". Pitches are given as semitones from the root. The steps between notes follow, and then the
inversion, which plays as the boss dies.

| Boss | Root, timbre | Figure | Steps between notes | Inversion (the fall) | Lengths |
|---|---|---|---|---|---|
| Iron Maw | A2, struck | 0, 0, −6, −5 | unison, down a tritone, up a semitone, hold | 0, 0, +6, +5 | long, long, short, held |
| Tidal Engine | A3, bowed | 0, +7, +12, +7 | up a fifth, up a fourth, down a fourth | 0, −7, −12, −7 | long ×4 |
| Manifold Warden | A3, glass | 0, +1, 0, −11 | up a semitone, back, down a major seventh | 0, −1, 0, +11 | short ×3, held |
| Corsair Wing | A3, struck | 0, +3, +5, +10 | up a minor third, a tone, a fourth | 0, −3, −5, −10 | short ×3, long |
| Mirrorjaw Foreman | A3, struck | 0, +4, −4, 0 | up a major third, down a minor sixth, up a major third | 0, −4, +4, 0 | short ×3, held |
| The Yardmaster | A3, struck | 0, +5, 0, +5 | up a fourth, down, up | 0, −5, 0, −5 | long, short, long, short |
| The Anvil | A2, struck | 0, 0, 0, −1 | unison, unison, down a semitone | 0, 0, 0, +1 | long ×3, held |
| The Forge Regent | A2, struck | 0, +6, +11, +12 | up a tritone, a fourth, a semitone | 0, −6, −11, −12 | long ×3, held |

The Maw's tritone and the Regent's are the same interval on purpose. The champion of round 5 and the boss of round 30 hold the
same building, and a pilot who reaches the Regent hears the Maw's fall turned into a climb. The Maw's figure in A phrygian, A A
E♭ E, resolves the tritone into the fifth and holds there unresolved. The Foreman's figure is its own mirror: its inversion
is its retrograde.

---

## Part F · Stings

| Sting | Event (producer) | Length | What it is | Key | Caption | Picture | Owner |
|---|---|---|---|---|---|---|---|
| Round clear | `swarm.clearResolve` cue (`src/systems/swarmJuice.js` `SWARM_MOMENT_CUES`) | 0.5 s chord, then the harmony layer holds the room's chord through the breath | Today's chord is C major (C4, E4, G4, C5), which clashes with Lagrange's and Cryo's C#. It is played down three semitones, as A major (A3, C#4, E4, A4): at home in mixolydian and lydian, and a bright major ending over the Foundry's minor phrygian, the way punk ends a dark song on a major chord. The composer's version is an A power chord on struck plates, with a chain dropped on top. | A major | "Round clear." (kept) | the tally closing | FX-STINGS-PIT (the key); FX-MUSIC-ARRANGEMENT (fill and hold) |
| Level up | `run:levelUp` (`src/systems/runSession.js:648`) | 0.45 s | Click, click, CLACK: two watch ticks 0.12 s apart, then a plate struck on E5. The run's clock moves a tooth, the Escapement's rhythm made small. | the place's fifth | "Level up." | the level readout on the run display (`src/ui/survivalHud.js` already listens to `run:levelUp`) | FX-STINGS-PIT |
| A card taken | `run:primitiveRanked` (`sfx_swarm_rank_pick`) | 0.25 s | kept as built | — | kept | the card stamped | — |
| A boss arriving | `swarm.bossIntro` cue | 1 bar of silence, then the figure (about 1.3 s), then the boss stem | The music cuts on the bar before the figure. This is the planned silence before a boss enters (09 §6). | the figure's root | the figure's caption | the entrance plate | FX-BOSS-FIGURES, PLAY-BOSS-ENTRANCE |
| Death | `player:death` (`sfx_death_sting`, `src/audio/handlers/combat.js:764`) | 0.9 s, then silence until Run Over | Kept as built: the tape stops (the 220 to 34 Hz slide). The music cuts to silence on the death (FX-MUSIC-ARRANGEMENT); the composer's version adds a snapped string and a dropped plate. | A | "Your ship is lost." (kept) | the hull breaking | — |
| Relic found | `relic:fitted` (`src/data/relics.js:60`) | 3.2 s | It weighs wrong. A sine at 41 Hz bends up a fourth while a struck plate chord bends down a fourth over 2.4 s, so they meet in the middle like two pieces pulling together. A glass shimmer runs over the top. | the place's tonic | "The relic hums wrong." | the relic's reveal | FX-STINGS-ROAD |
| "Lost them." | `heat:escaped` (`src/systems/heat.js:910`) | 1.8 s | The danger layer's drums stop on the bar (FX-MUSIC-ARRANGEMENT). After the relief chirp that already plays (0.35 s), a tin-radio dial is turned off the police band: a band-passed noise wobbling round 1,500 Hz like a dial being turned, a guitar slide down a fourth and back, and a chain settling. | the place's tonic | none: heat.js already says "Lost them." on the glass | the Wanted marks going out | FX-STINGS-ROAD |
| Docking | `dock:docked` (`onDocked`, `src/audio/handlers/world.js:519`) | about 0.7 s | kept as built: the clamp clunk, the lock chime and the station's three-note ident in the sector key | sector | kept | the clamps | — |

Stings that belong to the room (round clear, death) are written in A. Stings on the road are pitched to the place: `rate =
host._noteFreq('A', 4) / 440`, which `scoreNoteHz` maps to the place's tonic. Level up uses the place's fifth:
`host._noteFreq('E', 5) / 659.26`.

---

## Part G · Loudness, and where music gets out of the way

**Delivery and in-game targets.** These are consistent with the bus gains in `src/audio/audioSystem.js` (`_applySettings`):
combat −12 dB, comms −16, engine −18, ui −20, ambient −24 and music −26, before the sliders.

| Measure | Target |
|---|---|
| The whole game, over a 3-minute Swarm round at default sliders | −18 LUFS integrated, true peak −1 dBTP (the master limiter at −6 dB threshold holds the ceiling) |
| A delivered place mix (all four stems summed) | −16 LUFS integrated, true peak −1 dBTP, no stem alone above −3 dBTP |
| A delivered sting | −14 LUFS short-term at its loudest point, true peak −1 dBTP, a tail that decays to silence inside its stated length |
| Music in a full fight | 8 to 10 dB under the combat bus, measured short-term over 10 s |
| Stems | bar-exact loops, no pre-roll, the tail of the last bar written into the first bar so the loop is seamless; Ogg Opus 48 kHz stereo at 96 kbps |

**Where music steps aside** (owner rows in brackets; values that exist in code are kept):

| Moment | What the music does |
|---|---|
| A hero cue (a boss arriving, a relic found) | ducks 9 dB, holds 0.6 s, releases over 0.8 s (built; FX-R-GAP-MUSIC-DIRECTOR checks the tags) |
| A spoken line: Kiln, the radio or a clerk | the comms duck already bows the world mix to 0.58 for the phrase; the pilot's own cues never dip (09 §1) |
| Telekinesis stops time | a low-pass over everything except the pilot's cues; resuming snaps it back (FX-VERB-SOUNDS-WHOLE) |
| The last kill of a round, a boss's death | everything except the impact ducks for the length of the hold (FX-LAST-KILL-BEAT) |
| A boss's entrance | one bar of silence before the figure (FX-BOSS-FIGURES, PLAY-BOSS-ENTRANCE) |
| The breath | harmony alone holds the round-clear chord; pulse picks up on the next round's downbeat (FX-MUSIC-ARRANGEMENT) |
| The first second inside a deep place | no music at all; the place's air comes in first (FX-DEEP-PLACE-AIR) |
| Pause, the title-to-launch load | music silent on pause (built); title music fades over 1.2 s on Launch |
| Death | silence after the death sting until Run Over's harmony fades in over 1.2 s (the built `pitFadeSeconds` value) |

---

## Part H · The thirty hero sounds

Layers are written as transient / body / tail. "Pitched by" names the physics fact that moves the pitch. The picture is
the visual twin R8 requires. "Today" is the recipe id that plays now, and "Owner" is the row that builds or rebuilds it.

| # | Sound | Transient / body / tail | Pitched by | Picture | Today | Owner |
|---|---|---|---|---|---|---|
| 1 | Rope latch clack | shackle snap 2 to 4 kHz, 8 ms / steel ring 1.1 kHz, 120 ms / a thump at 60 Hz for heavy catches | mass caught (lower for heavier) | the hook biting, cable colour flips | `sfx_tether_latch_lock` + `_body` + `_wave` | built |
| 2 | Tension creak | — / a rope-on-bollard creak, grain rate rising with load / — | tension | cable colour, blue to red | `sfx_tether_strain_creak` | built |
| 3 | Release twang | pawl click / a cable twang at the stored launch / an air whoosh scaled by launch | stored launch | the release flash | `sfx_tether_twang`, `sfx_rope_release_snap` | FX-VERB-SOUNDS-WHOLE |
| 4 | Perfect-release overtone | — / a bell partial on the place's fifth (a second one inside 4 s rings the tonic a fourth above, E6 then A6) / 1.1 s ring | the place's key | the release flash, gold | `sfx_core_bell` at rate 1.5 | FX-ROPE-OVERTONE-IN-KEY |
| 5 | Thrown-body impact | crack / crunch by class (light, medium, heavy) / debris patter | victim mass | sparks and dent on the struck hull | `sfx_throw_impact_light/medium/heavy` | built |
| 6 | Hero wallop | sub thump 45 Hz / plate slam / a 60 ms world hold of silence | — | the hero beat hold | `sfx_hero_wallop` | built |
| 7 | Shield shatter | glass crack / crystal shards falling / a fizz | shield size | the shield breaking into panes | `sfx_shield_break_crystal` + `_crack` | built |
| 8 | Hull breach | metal tear / air rushing out / a whistle that thins | hull size | venting plume | `sfx_hull_decompress` | built |
| 9 | Explosion with sub-drop | crack / roar / sub sweep 58 to 34 Hz | mass | the blast and its shockwave on the deck | `sfx_explosion_large` | built |
| 10 | Boost ignition | igniter tick / burner whump / roar under the plume | thrust | plume length | `sfx_engine_boost` | built |
| 11 | Hose family body | motor whine that winds up over 0.3 s / — / spin-down | rate of fire | the tracer stream | the gun's own voice (`wpn_flak_turret_s`, `wpn_bank_stream_m`) | FX-GUN-FAMILY-BODIES |
| 12 | Pew family body | a hard snap / a short buzz / — | — | the bolt | the gun's own voice (`wpn_pulse_laser_s`, `wpn_autocannon_s`) | FX-GUN-FAMILY-BODIES |
| 13 | Thump family body | breech clank / a deep cough 70 Hz / a round rolling off | — | the muzzle bloom and the shove on the target | the gun's own voice (`wpn_concussion_cannon_s`, `wpn_mass_driver`) | FX-GUN-FAMILY-BODIES |
| 14 | Needle family body | a capacitor tick / a supersonic crack / a ringing rail | — | the line of the shot | the gun's own voice (`wpn_railgun_m`, `wpn_siege_lance_l`) | FX-GUN-FAMILY-BODIES |
| 15 | Missile launch | ignition pop / rocket hiss / — | — | the smoke trail | `sfx_wpn_missile` | built |
| 16 | Missile inbound | — / a rising tone from its bearing / peaks in the roll window | time to impact | the red edge tick | none | FX-VERB-SOUNDS-WHOLE |
| 17 | Freight horn | — / a two-reed horn on a fifth / a breath | hauler size | the lane lights | `sfx_hauler_horn_fund` + `_fifth` + `_breath` | built |
| 18 | Crusher bite | hydraulic hiss / jaws closing on steel / a grind | — | the jaws | `crusher_bite` | built |
| 19 | Press slam | — / a sheet-metal thud, 90 ms / — | — | the press bed landing | `press_slam` | built |
| 20 | Furnace swallow | — / a low roar rising / cut off dead | — | the furnace throat | `furnace_swallow` | built |
| 21 | Telekinesis stop | — / a half-second downward sweep / the low-pass settling | — | the box, the held outlines | none | FX-VERB-SOUNDS-WHOLE |
| 22 | Held body hum | — / a hum, lower for heavier / — | held mass | the held outline | none | FX-VERB-SOUNDS-WHOLE |
| 23 | The throw's whip | — / a whip crack / air | throw speed | the trail | `sfx_whip_snap` | built |
| 24 | Pull onset | a suction pop / the well's tone / — | field strength | the well's shape | field voices (`src/audio/fieldAudio.js`) | FX-BEND-SOUNDS-A |
| 25 | Shove onset | a shove thump / a wind gust / — | field strength | the cone | field voices | FX-BEND-SOUNDS-A |
| 26 | Pin bite | a stake driven / a held buzz / — | — | the pin | field voices | FX-BEND-SOUNDS-B |
| 27 | Bomb blast | an arming click / the blast / sub-drop | — | the blast ring on the surfaces | `src/audio/bombAudio.js` | FX-BEND-SOUNDS-B |
| 28 | Wall scrape | — / a grind for as long as the contact lasts / — | contact speed | sparks along the wall | `sfx_hull_scrape` | FX-VERB-SOUNDS-WHOLE |
| 29 | Gate jump | the arms closing with a clack / a one-second wind / the throw, then an arrival crack | — | the ribs of the lane | `sfx_jump_charge`, `sfx_jump_arrive` | FX-GATE-TRANSIT |
| 30 | Dock clamps | guide lamps ticking / two clamps closing with a clack / the hull settling | — | the clamps | `sfx_dock_clunk`, `sfx_dock_capture` | FX-DOCK-APPROACH, built |

**The gun family bodies** (FX-GUN-FAMILY-BODIES). Each of the pilot's guns keeps its own voice. Under it, a quiet layer that
every gun in its family shares tells the ear the family. The ear learns the families the way the eye learns tracers.
Hose: a sawtooth at 180 Hz rising to 260 Hz over 0.3 s, low-passed at 1,200 Hz, peak gain 0.25, 0.32 s. Pew: a
square snap, 1,800 to 900 Hz over 0.03 s, peak 0.3, 0.05 s. Thump: a sine at 70 Hz falling to 45 Hz over 0.12 s, plus
noise band-passed at 400 Hz, peak 0.5, 0.25 s. Needle: noise high-passed at 5,000 Hz for 0.015 s, then a sine at 2,960 Hz
decaying over 0.4 s (the ringing rail), peak 0.2. The family comes from `gunFamilyOf(weaponId)` in `src/data/gunFamilies.js`.
Hose, Pew, Thump and Needle are the struck, repeating guns a pilot fires all round long, where the family is the thing to hear.
Burn and Flame are sustained beams with their own loop, Boom is heard through its explosion, and each Trick tool already has
its own voice, so those four get no body layer. The tradeoff is one more voice per shot, at most four a second per family.

**Sourcing.** Plan step 2 (09) calls for library takes. A take replaces a synthesised body through `SAMPLE_BINDINGS`
(`src/data/audioRecipes.js`) without changing the layer plan above. Good free sources for commercial use are the yearly
Sonniss GDC bundles, for chains, plates, brake drums, cable twangs, hydraulic presses and rail joints.

**Size.** Today `assets/audio` holds 135 MB of WAV in 1,590 files, against a 20 MB target. Encoded as Ogg Opus, the one-shots
come to about 9.5 MB (1,590 files at about 1 s each, 48 kbps mono, about 6 KB/s). The score in Part B, with each stem
delivered in two variations and the lead in three, is about 10 minutes of stereo at 96 kbps, about 7 MB. The total is about
17 MB. No row owns 09 step 1, the Opus encode; see "For the lead" below.

---

## Part I · For the owner: the one decision

**The question.** The music in the game is synthesised. Should a composer write it, or should we license tracks? The game
does not wait for the answer. The arrangement, the tempos, the keys and the stand-in score in this brief are built either way.

| | Commission a composer | License library tracks |
|---|---|---|
| What you get | music written for this game. Six places, each in four stems that come in and drop out with the fight, plus the boss figures, the stings and a title theme, all built from the hooks in Part C | finished tracks someone else wrote, each picked to fit one place's tempo and feel |
| What the work is | about 10 minutes of music: 6 places × 4 stems, each in 2 or 3 versions; 8 stings; 8 boss figures; a title | 6 tracks, ideally sold with stems (drums, bass, music, lead) at our tempos, give or take 3 BPM |
| What it needs from you | this brief, one listening session at the start and one at the end, and a contract for full commercial rights that covers streaming and video | a licence for commercial games that covers streaming and video, so streamers do not get copyright claims |
| How well it follows the fight | fully: every layer comes in with the fight, the figures and stings are in key, and the music stays inside the game's style | partly: most library stems split into drums plus the rest, so the music changes in two steps instead of four. Boss figures and stings stay synthesised, because no library has them |
| Typical cost and time | indie rates usually run about $500 to $1,500 per finished minute: roughly $5,000 to $15,000, over 6 to 10 weeks | usually $50 to $300 per track with stems: roughly $300 to $2,000, in days |
| The risk | it costs more and takes longer, and the result depends on picking the right person | it can sound like other games, and the drums-only split makes it feel less alive |

**The director's recommendation: commission a composer.** Music that follows the fight is the bar this game is held to
(DOOM's music). The boss figures, the Maw's fall and the perfect release ringing in key only work if one person writes all
of it. Licensed tracks are the fallback if the budget will not stretch. On the day you decide, one engineering job, FX-SCORE-STEM-FILES,
is cut. It lets each place's sheet row name its stem files, the layer player plays a file instead of the stand-in pattern, and
nothing else in the arrangement changes.

---

## Changes to existing rows (the lead applies these)

- **FX-MUSIC-ARRANGEMENT:** add `dependsOn` FX-SCORE-SHEET, FX-PLACE-PATTERNS. Add as its first design item: "Each
  place's four layers are played by `playPlaceStep` from `src/audio/placePatterns.js`, on the place's grid from
  `placeTiming(id)` in `src/data/scoreSheet.js` (bpm, steps per bar, swing). This row composes no notes and picks no
  instruments." Add: "Adventure: calm travel plays harmony and lead. The danger layer is pulse and bass. Docked plays lead alone,
  low-passed at 2.5 kHz. Title plays the Foundry's harmony and lead. Run Over plays the last room's harmony alone. A sector with
  no sheet row plays `sector_helios_prime`'s patterns in its own `SECTOR_SCORE_IDENTITY` key, at 92 + 2 × identity.tempo BPM.
  Once every place plays its patterns, delete the progressive-house sequencers (`_seqCalm`, `_seqTense`, `_seqCombat`,
  `_seqDocked`, `_seqBoss` in `src/audio/scoreDirector.js`, and the per-key tempos in `buildStemVoices`; keep `STEM_BPM`, which `src/audio/stuntScore.js` reads for its grid) and the `layers` instrument lists in `MUSIC_STEMS`, with the tests
  that pin them, in the same change. `_stuntGridTime` still quantises on-grid stingers to `STEM_BPM` (122 to 128); move it to the
  current place's step from `placeTiming`, or the stingers land off the beat of 140, 96 and 168." Item 3's held chord is the harmony layer's bar root, played as `chord: [0, 7, 12]` and
  held for the breath.
- **FX-BOSS-FIGURES:** Iron Maw's semitones become `0, 0, −6, −5` (long, long, short, held; 110 Hz; struck), and its
  `_fall` becomes `0, 0, +6, +5`. The lead's seed for this brief is a figure that "falls a tritone, climbs a semitone, and
  holds". It keeps `dir.bosses.md`'s two hammer blows and rhythm. The test's frequency-ratio case for `iron_maw` uses
  these numbers. Its caption is unchanged.
- **PLAY-OUTLAW-HOUR:** item 3's sting is FX-STINGS-ROAD's (`sfx_lost_them` on `heat:escaped`, already emitted by
  `src/systems/heat.js:910` with the glass line "Lost them."). PLAY-OUTLAW-HOUR writes no audio.
- **FX-ROOM-SOUND-IDENTITY:** add one line to `design`: "The Foundry's Escapement CLACK stays a low hall sound under 400 Hz; the
  score's watch tick (3.9 kHz, `scoreKitPercussion.js` `tick`) is the band's. Never tune one toward the other."

## For the lead

- 09 steps 1 and 4 have no row: the Opus encode (135 MB of WAV to about 17 MB; `ffmpeg` is installed on this machine) and
  convolution impulse responses for hangars, corridors and the tunnels below the lane (`src/audio/environmentMix.js`). Both are
  engine rows. The encode serves speed, because a smaller install loads faster.
- The break roll's "tear of air" (09's hero list) has no sound owner. It belongs in FX-VERB-SOUNDS-WHOLE beside the
  telekinesis sweep, or in a small sound row of its own.
- The packet's checks `fh2-status.mjs --lint` and `fnd-next.mjs 6 --explain` read the live work list, so they see these rows
  only after the lead adds the spec. Run them then.

## Disagreements

- The seed puts the Maw's figure on a tritone. `dir.bosses.md` and FX-BOSS-FIGURES had 0, 0, −5, −12. Kept the seed,
  merged with that sheet's hammer blows and rhythm. The exact row change is above.
- 09 §3 says "a bed per sector, plus a danger layer". This brief keeps that and decides what the danger layer is: the pulse and the bass.
- The packet asks for the sting "a boss arriving" and the sting "docking". Both already exist (FX-BOSS-FIGURES; `onDocked`).
  They are specified here, and no job rebuilds them.
