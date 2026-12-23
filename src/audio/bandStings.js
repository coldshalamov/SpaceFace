// The short figures the band plays over itself. `at` and `len` are beats, `climb` is scale steps
// above the room's own A, so every one of them is in time and in tune wherever it lands.

const hit = (at, voice, vel, climb = null, octave = 4, len = 0) => ({ at, voice, vel, climb, octave, len });

export const BAND_STINGS = Object.freeze({
  // Everyone back in on one stroke after a big release.
  slam: [
    hit(-0.5, 'dead_string', 1.2), hit(-0.25, 'dead_string', 1.4),
    hit(0, 'crash', 1), hit(0, 'hammer', 1), hit(0, 'anvil', 1.1), hit(0, 'girder', 1), hit(0, 'chain_open', 1.4),
  ],
  // Once round the kit and into the bar.
  fill: [
    hit(-1, 'girder', 0.8), hit(-0.75, 'anvil', 0.7), hit(-0.5, 'brake', 0.9), hit(-0.25, 'girder', 0.9), hit(-0.125, 'anvil', 0.7),
    hit(0, 'crash', 0.6),
  ],
  // Round won: a roll, then the whole band says it in three, bom, bom, BAAAM, home. Each room
  // finishes in its own voice, and the clockwork runs down over it. The rack going over is kept for a won run.
  won: [
    hit(0, 'anvil', 0.8), hit(0.25, 'anvil', 0.8), hit(0.5, 'brake', 0.9), hit(0.75, 'brake', 1),
    hit(1, 'anvil', 1), hit(1, 'girder', 0.8), hit(1, 'radio_guitar', 1, 3, 3, 0.45), hit(1, 'fuzz_bass', 0.9, 3, 2, 0.45),
    hit(1.5, 'anvil', 1), hit(1.5, 'girder', 0.8), hit(1.5, 'radio_guitar', 1, 4, 3, 0.45), hit(1.5, 'fuzz_bass', 0.9, 4, 2, 0.45),
    hit(2, 'anvil', 1.1), hit(2, 'radio_guitar', 1, 0, 3, 1.5), hit(2, 'fuzz_bass', 1, 0, 2, 4),
    hit(4.5, 'tick', 0.9), hit(5.25, 'tock', 0.7), hit(6.5, 'tick', 0.45),
  ],
  won_foundry: [hit(2, 'hammer', 1.3), hit(2, 'girder', 1), hit(1, 'plate', 0.9, 7, 4, 1), hit(1.5, 'plate', 0.9, 9, 4, 1), hit(2, 'plate', 1, 7, 4, 4), hit(2, 'plate', 0.8, 11, 4, 4)],
  won_lagrange: [hit(2, 'hammer', 0.9), hit(1, 'saw_bow', 1.4, 4, 3, 1), hit(2, 'saw_bow', 1.5, 7, 3, 4), hit(2, 'saw_bow', 1.2, 2, 4, 4), hit(2, 'plate', 0.9, 0, 2, 5)],
  won_cryo: [
    hit(1, 'glass', 1.6, 4, 4, 1), hit(1.5, 'glass', 1.6, 6, 4, 1), hit(2, 'glass', 1.7, 7, 4, 4), hit(2.25, 'music_box', 1, 7, 4, 3), hit(2.5, 'music_box', 1, 9, 4, 3),
    hit(2.75, 'music_box', 1, 11, 4, 3), hit(3, 'music_box', 0.9, 14, 4, 3),
  ],
  // Round thirty won. Three strides up and a breath, the chord, a roll that will not stop, one last
  // stroke, and the works run down. The room sings its own last line over the chord.
  finale: [
    ...[[0, 0], [1, 2], [2, 4], [4, 6]].flatMap(([at, climb]) => [
      hit(at, 'anvil', 1), hit(at, 'girder', 0.9), hit(at, 'radio_guitar', 1, climb, 2, 0.7), hit(at, 'fuzz_bass', 1, climb, 2, 0.7),
    ]),
    hit(5, 'brake', 0.8), hit(5.5, 'brake', 1),
    hit(6, 'crash', 1), hit(6, 'hammer', 1), hit(6, 'anvil', 1.1), hit(6, 'fuzz_bass', 1.1, 0, 2, 5),
    hit(6, 'radio_guitar', 1, 0, 2, 5), hit(6, 'radio_guitar', 0.7, 0, 3, 5),
    ...[9, 9.5, 10, 10.5, 11, 11.25, 11.5, 11.75].map((at, i) => hit(at, i % 3 ? 'anvil' : 'brake', 0.45 + i * 0.08)),
    hit(12, 'crash', 1.2), hit(12, 'plate', 1, 0, 2, 8), hit(12, 'plate', 0.8, 0, 3, 8), hit(12, 'hammer', 1.3), hit(12, 'anvil', 1.2), hit(12, 'girder', 1.1),
    hit(12, 'fuzz_bass', 1.2, 0, 2, 7), hit(12, 'radio_guitar', 1.1, 0, 2, 7), hit(12, 'radio_guitar', 0.7, 0, 3, 7),
    hit(14, 'tick', 1.2), hit(14.75, 'tock', 1.1), hit(15.75, 'tick', 0.9), hit(17, 'tock', 0.75), hit(18.75, 'tick', 0.55),
  ],
  end_foundry: [
    hit(6, 'plate', 1, 4, 4, 1), hit(7, 'plate', 0.9, 5, 4, 0.5), hit(7.5, 'plate', 0.9, 4, 4, 1), hit(8.5, 'plate', 0.9, 2, 4, 1),
    hit(9.5, 'plate', 0.9, 1, 4, 2), hit(12, 'plate', 1, 0, 4, 6), hit(12, 'plate', 0.7, 7, 4, 6),
  ],
  end_lagrange: [
    hit(6, 'saw_bow', 1.5, 9, 3, 2), hit(8, 'saw_bow', 1.5, 8, 3, 1), hit(9, 'saw_bow', 1.5, 4, 3, 3), hit(12, 'saw_bow', 1.6, 7, 3, 6),
    hit(12, 'saw_bow', 1.1, 2, 4, 6),
  ],
  end_cryo: [
    hit(6, 'glass', 1.7, 10, 3, 1.5), hit(7.5, 'glass', 1.7, 9, 3, 1), hit(8.5, 'glass', 1.7, 6, 3, 3), hit(12, 'glass', 1.8, 7, 3, 6),
    ...[7, 9, 11, 14].map((step, i) => hit(12.5 + i * 0.5, 'music_box', 1, step, 4, 4)),
  ],
  // Level up: the run's clock moves a tooth. Tick, tock, CLACK.
  level: [hit(0, 'tick', 1.1), hit(0.25, 'tock', 1.1), hit(0.5, 'ratchet', 1.1), hit(0.5, 'plate', 0.7, 4, 4, 1.5)],
  // A best beaten: the same roll, but the plate runs off up the scale and grins at the top.
  best: [
    hit(0, 'plate', 0.7, 0, 4, 0.5), hit(0.25, 'plate', 0.7, 2, 4, 0.5), hit(0.5, 'plate', 0.75, 4, 4, 0.5), hit(0.75, 'plate', 0.8, 5, 4, 0.5),
    hit(1, 'plate', 0.85, 7, 4, 0.5), hit(1.5, 'plate', 0.8, 5, 4, 0.5), hit(1.75, 'plate', 0.9, 9, 4, 0.5), hit(2.25, 'plate', 1, 11, 4, 4),
    hit(2.25, 'anvil', 0.9), hit(2.25, 'brake', 0.8), hit(2.25, 'chain_open', 1.6), hit(2.25, 'radio_guitar', 1, 0, 3, 4),
    hit(3.75, 'tick', 0.8), hit(4, 'tock', 0.8),
  ],
  // Run over: one dropped plate in an empty hall.
  over: [hit(0, 'hammer', 0.9), hit(0, 'plate', 0.8, 0, 2, 6), hit(0, 'plate', 0.4, 4, 2, 6)],
});

const [SHORT, LONG, HELD] = [0.5, 1, 3];
const struck = { voices: [{ id: 'plate', vel: 1.1, up: 0 }, { id: 'plate', vel: 0.6, up: 12 }, { id: 'radio_guitar', vel: 0.9, up: 0 }], hammer: true };
const bowed = { voices: [{ id: 'saw_bow', vel: 1.7, up: 0 }, { id: 'fuzz_bass', vel: 0.8, up: -12 }] };
const rim = { voices: [{ id: 'glass', vel: 1.6, up: 0 }, { id: 'glass', vel: 0.8, up: 12 }, { id: 'music_box', vel: 0.9, up: 12 }] };

/** Each boss is four notes you can hum: semitones from A, and how long each is held. */
export const BOSS_FIGURES = Object.freeze({
  iron_maw: { octave: 2, semis: [0, 0, -6, -5], lengths: [LONG, LONG, SHORT, HELD], ...struck },
  tidal_engine: { octave: 3, semis: [0, 7, 12, 7], lengths: [LONG, LONG, LONG, LONG], ...bowed },
  manifold_warden: { octave: 3, semis: [0, 1, 0, -11], lengths: [SHORT, SHORT, SHORT, HELD], ...rim },
  corsair_wing: { octave: 3, semis: [0, 3, 5, 10], lengths: [SHORT, SHORT, SHORT, LONG], ...struck },
  mirrorjaw_foreman: { octave: 3, semis: [0, 4, -4, 0], lengths: [SHORT, SHORT, SHORT, HELD], ...struck },
  yardmaster: { octave: 3, semis: [0, 5, 0, 5], lengths: [LONG, SHORT, LONG, SHORT], ...struck },
  the_anvil: { octave: 2, semis: [0, 0, 0, -1], lengths: [LONG, LONG, LONG, HELD], ...struck },
  forge_regent: { octave: 2, semis: [0, 6, 11, 12], lengths: [LONG, LONG, LONG, HELD], ...struck },
});

/** A boss with no figure of its own is announced with the Maw's. It falls by the same steps, upside down. */
export function bossFigure(bossId, falling = false) {
  const row = Object.hasOwn(BOSS_FIGURES, bossId) ? BOSS_FIGURES[bossId] : BOSS_FIGURES.iron_maw;
  let at = 0;
  const notes = row.semis.map((semis, i) => {
    const len = row.lengths[i] * (falling ? 0.5 : 1);
    const out = { at, len, semis: falling ? -semis || 0 : semis };
    at += len;
    return out;
  });
  return { octave: row.octave, voices: row.voices, hammer: !!row.hammer && !falling, notes, beats: at };
}
