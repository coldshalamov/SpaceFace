import kael from './kael.js';
import kessler from './kessler.js';
import heliosDockmaster from './helios_dockmaster.js';
import wex from './wex.js';
import marenVell from './maren_vell.js';
import hale from './hale.js';
import kiln from './kiln.js';
import theStatic from './static.js';
import sulaDree from './sula_dree.js';
import slate from './slate.js';
import drift from './drift.js';

export const CAST_DEED_KEYS = Object.freeze(['relics', 'wanted', 'claims', 'hulls', 'deaths', 'pitBosses']);

export const CAST_NOTICE_PRIORITY = Object.freeze(['relics', 'pitBosses', 'claims', 'hulls', 'wanted', 'deaths']);

export const CAST = Object.freeze({
  [kael.key]: kael,
  [kessler.key]: kessler,
  [heliosDockmaster.key]: heliosDockmaster,
  [wex.key]: wex,
  [marenVell.key]: marenVell,
  [hale.key]: hale,
  [kiln.key]: kiln,
  [theStatic.key]: theStatic,
  [sulaDree.key]: sulaDree,
  [slate.key]: slate,
  [drift.key]: drift,
});

export const CAST_BY_FENCE = Object.freeze(
  Object.fromEntries(
    [kael, kessler, heliosDockmaster, wex, marenVell, hale]
      .filter((person) => typeof person.fenceId === 'string')
      .map((person) => [person.fenceId, person]),
  ),
);
