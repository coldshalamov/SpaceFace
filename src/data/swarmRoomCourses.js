// STRUCT-ROOM-COURSE-TABLES — each Swarm room authors its own rounds.
//
// The Foundry's thirty rows live in SWARM_COURSE (src/data/swarmCourse.js).
// Lagrange and the Cryo Graveyard carry sparse per-round overrides here,
// merged onto the Foundry row by bindRound: any key present in an override
// replaces the base value for that room only, and keys a room does not name
// keep reading the Foundry row. Allowed override keys: name, twist, twistId,
// question, room, kiln, turnOn, flourish, music, crowd. A room override that needs
// a phase writes room: { phase, machines } as plain data; bindRound
// validates it through roomSpec.
//
// This module imports nothing from swarmCourse.js, so there is no cycle.

export const SWARM_ROUND_TURN_ON = Object.freeze(['twist', 'half', 'lastFive', 'bossHalf']);

export const SWARM_MUSIC_LAYERS = Object.freeze(['pulse', 'bass', 'harmony', 'lead']);

// The spill crate stands on the Foundry's floor only (FOUNDRY_SPILL_CRATE). Elsewhere round 1 is a rock.
// The big swarm's crowd does not come through one gate.
const NO_CRATE = Object.freeze({ twist: 'One gate. Rope a rock.', question: 'Rope a rock, swing it.',
  crowd: Object.freeze({ twist: 'Rope a rock.' }) });

// The sixteen room-true twist lines that used to live as
// SWARM_COURSE_ROOM_LINES in swarmCourse.js — Lagrange speaks of its core
// and rim, Cryo of its warm wreck and cold front.
export const SWARM_ROOM_COURSES = Object.freeze({
  lagrange_crucible: Object.freeze({
    1: NO_CRATE,
    10: Object.freeze({ twist: 'Break the wing. Then mind the core.', flourish: null }),
    12: Object.freeze({ twist: 'Cut it loose before the core pulls.' }),
    13: Object.freeze({ twist: 'Follow the rim lights. Fear the dark.' }),
    16: Object.freeze({ twist: 'Traffic rounds the core. Let it work.' }),
    19: Object.freeze({ twist: 'They stop at the rim. Bait them.' }),
    20: Object.freeze({ twist: "Watch the rim. They'll turn mid-fight." }),
    27: Object.freeze({ twist: 'It rides the core. Hit from the rim.' }),
    30: Object.freeze({ twist: 'Feed the core. Dodge. Kill Regent.' }),
  }),
  cryo_drift: Object.freeze({
    1: NO_CRATE,
    10: Object.freeze({ twist: 'Break the wing. Then mind the cold front.', flourish: null }),
    12: Object.freeze({ twist: 'Cut it loose before the front takes it.' }),
    13: Object.freeze({ twist: 'Follow the warm wreck. Fear the dark.' }),
    16: Object.freeze({ twist: 'Traffic rides the cold front. Let it.' }),
    19: Object.freeze({ twist: 'They stop at the warm wreck. Bait them.' }),
    20: Object.freeze({ twist: "Watch the cold front. They'll turn mid-fight." }),
    27: Object.freeze({ twist: 'It rides the front. Hit from the wreck.' }),
    30: Object.freeze({ twist: 'Feed the cold. Dodge. Kill Regent.' }),
  }),
});
