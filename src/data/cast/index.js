import kael from './kael.js';
import kessler from './kessler.js';
import heliosDockmaster from './helios_dockmaster.js';

export const CAST_DEED_KEYS = Object.freeze(['relics', 'wanted', 'claims', 'hulls', 'deaths', 'pitBosses']);

export const CAST_NOTICE_PRIORITY = Object.freeze(['relics', 'pitBosses', 'claims', 'hulls', 'wanted', 'deaths']);

export const CAST = Object.freeze({
  [kael.key]: kael,
  [kessler.key]: kessler,
  [heliosDockmaster.key]: heliosDockmaster,
});

export const CAST_BY_FENCE = Object.freeze(
  Object.fromEntries(
    [kael, kessler, heliosDockmaster]
      .filter((person) => typeof person.fenceId === 'string')
      .map((person) => [person.fenceId, person]),
  ),
);
