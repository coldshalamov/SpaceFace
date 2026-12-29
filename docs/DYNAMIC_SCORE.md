# Recording the SpaceFace score

Start with one flight in Helios Prime. The test is whether you can hear the pilot leave home, get to work, notice something beautiful, and realize someone is following them. The same background should still be recognizable after the fight.

The game already supplies the players, the bar clock and the big stops. No account or network music service runs in the game. The [music direction](../design/bible/areas/music.md) calls for an exact machine underneath slightly unruly human playing. Spend the first takes on textures that are hard to make with the existing band.

## What plays now

[Orbit](../src/audio/orbitScore.js) adds four original parts to the band. A detuned pad swells around the beat. A stereo sequencer comes forward under load. Kick and offbeat bass build with danger. A bowed synth answers on discoveries and big hauls. The sheet supplies the meter, swing and mode. Helios Prime, Ceres, Tethys and all three Swarm rooms have separate eight-bar arrangements. Other sectors borrow the Helios figure in their local key, mode and tempo.

The audio worker draws one stereo part at a time, at 24 kHz. At 76 BPM the four loops use about 18.5 MiB of PCM. The band can start immediately. Once the entire group is ready it joins at the current bar and the band's lead and rhythm section make room for it. No sound files are required. If a worker fails, the band continues at its ordinary levels. A recording in `SCORE_PACKS` replaces the four Orbit parts in that place. The recording catalogue starts empty.

The bench traces report `source: orbit` for synthesized layers and `source: wav` for a recording. A scheduled start may be in the future. Check the audio as well as the trace. Run `npm test -- src/audio/orbitScore.js test/orbit-score.test.mjs` for duration, channel, level, seam, fallback and sector-change checks.

## Playing the tether

With a wreck attached, hold a steady tow, swing it faster, then reverse. The rope sound still follows tension. The extra synth reads angular speed from the current latch and glides up to two octaves in the local scale. The phaser sweeps once per turn, following the wreck's bearing. It affects the sequencer and the rising voice only. Release leaves the beat and the loop positions intact.

Run `node scripts/fleet/game-lock.mjs run -- node scripts/sound-bench.mjs --only=bed_spin,fight_rope_throw` to hear it. The first scene holds load at 80%, accelerates at 4 s, turns around at 13 s and lets go at 17 s. The second includes the rope, engine and impact. The score trace's `spinHz` gives the pitch target, with zero for inactive. Tune the speed curve and sweep in [spinPhaser.js](../src/audio/spinPhaser.js).

## First recording session

**Helios Prime** uses A Dorian, 92 BPM, straight 4/4. Eight bars last 20.869565 seconds. Cut each part to **1,001,739 frames at 48 kHz**, starting at the same downbeat. Ask for handles beyond both ends to allow a clean edit. The game's clean guitar changes roots every two bars, moving up 0, 5, 10 and 7 semitones from A. Check against the actual band even if a model reports the right key and tempo.

| Part | What to record | Where it comes forward |
| --- | --- | --- |
| bed | Bowed metal and the air of a big room, with a soft A pedal, no drum attacks or prominent tune | Common ground across travel, work, danger and recovery, filtered at dock |
| motion | Muted wire and small mechanical movements, leaving room for the bass and the tool sounds | Working a rock, moving a load, increasing the Swarm haul |
| danger | Dry, irregular metal percussion in the spaces between the band's kick and snare | One hunter starts it quietly, a second brings it forward |
| lift | A distant, narrow-band reply with space between phrases, no drum kit | Discovery, arrival, boss, Swarm chain and full haul |

Prefer isolated exports of **one performance** with the same first sample and tail wrap. If only a stereo mix is available, use one sparse bed and the game instruments first. Separately generated full mixes have no guaranteed common downbeat, chord changes or groove. Don't stack them. Keep generator output and source sessions outside the shipped assets until edited and cleared for the intended uses, including streaming.

### Spending the estimated 30–60 minutes

Treat these as proposed minutes of generated audio, including rejects. Confirm actual billing and export options before a paid request. Four accepted eight-bar Helios parts contain about 84 seconds of audio. Generating a longer source, extracting stems or making revisions can cost a different amount.

| Allocation | First 30 minutes | Extra if 60 are available |
| --- | ---: | ---: |
| Helios pilot and retries | 4 | 0 |
| Foundry pilot and retries | 4 | 0 |
| Ceres and Tethys | 6 | 4 |
| Lagrange and Cryo | 5 | 3 |
| Longer replacements for the most repeated places | 4 | 9 |
| Additional sectors chosen from actual play time | 0 | 9 |
| Reserve for failed takes, seams and mix revisions | 7 | 5 |

Stop after the first usable Helios bed and audition it. Add motion next. Only spend on more layers if a blind listen can distinguish the events and the score still leaves warnings, radio and the Massline audible. A single place currently takes one pack. A longer edit replaces the short one. The other sectors keep playing procedurally.

## Deliver and check a pack

1. Run `node scripts/audio/score-pack.mjs --template sector_helios_prime 8` from the repository root. Save the JSON as a local candidate. The same command takes any authored sector or arena ID. The key is semitones relative to A. Preserve meter, subdivisions and swing as printed. The other primary sheets live in [scoreSheet.js](../src/data/scoreSheet.js).
2. Export loop-ready PCM WAV, 48 kHz mono or stereo. Wrap reverb tails, trim encoder padding and listen across at least three seams. Keep the bed and remove any unused roles from the JSON. Initial gain trims are starting points. Leave headroom for all four parts and the existing instruments playing together.
3. Run `node scripts/audio/score-pack.mjs --check candidate.json`. It checks the grid, frame count, level, true peak and seam. A seam warning needs listening. A pass cannot tell whether a bass note is in tune, the first beat is in the right place, or the groove drifts within the file.
4. Put the accepted entry inside `SCORE_PACKS` in [scoreStems.js](../src/audio/scoreStems.js). Run `node scripts/audio/score-pack.mjs` to audit every installed pack. Check the assets in the packaged build too. Don't put credentials in the manifest.
5. Run the following one at a time. The first uses cancelling test signals in Chromium. The second writes WAV previews and a timestamped score trace to the indicated local folder.

```sh
node scripts/fleet/game-lock.mjs run -- node scripts/sound-bench.mjs --check-sync
node scripts/fleet/game-lock.mjs run -- node scripts/sound-bench.mjs --only=music_sector_helios_prime,music_helios_core --out=.devshots/score-audition
```

**Adventure listening marks** are arrival, mining at 14 s, discovery at 27 s, one hunter at 40 s, two at 52 s, clear at 72 s, dock at 84 s and departure at 90 s. A threat has a short confirmation delay. Check that the clear goes directly to aftermath. In travel the radio still takes four quiet bars out of twenty. The sector ambience has its own bus.

**Swarm listening marks** are the first wreck at 8 s, all eight at 27 s, release at 34 s, clear at 64 s and victory at 71 s. The hit should leave a hole and then bass alone. Test a miss separately in play. Also try a pause during that hole, a boss interruption, death, mute, changing sectors while loading and restoring a save. Audition with effects and dialogue on before judging the mix.

## Runtime boundaries

[bandScore.js](../src/audio/bandScore.js) reads player mining, loaded tether, salvage, discoveries, dock, sector and Swarm events. [scoreDirector.js](../src/audio/scoreDirector.js) supplies crew activity, departure and recovery. [band.js](../src/audio/band.js) schedules the band and the recorded parts on the same AudioContext. A new pack starts on a bar at the current position in the loop. Rises start on beats, lead entrances and releases on bars. Gain envelopes avoid abrupt changes. The deliberate hard stops keep their own timing.

[scoreLayerPlayer.js](../src/audio/scoreLayerPlayer.js) loads only the selected pack, one file at a time. The stereo float estimate is capped at 48 MiB per pack at the device rate. An outgoing pack may overlap briefly. There is no whole-catalogue preload. A missing, incompatible or over-budget pack leaves the procedural arrangement intact. Inspect `state.audioRuntime.band.recordings` for status and target levels. The bench reports target changes, not a measurement of what reached the speakers.
