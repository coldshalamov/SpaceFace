import test from 'node:test';
import { hotPotato, checkHotPotato } from './helpers/swarmHotPotato.mjs';

const fly = play => async () => checkHotPotato(play, await hotPotato(play));

test('a starter Kestrel sends the lead Dart into the file and gets the next Wasp from that same Shove',
  fly('direct'));

test('a later Shove reverses a second seed’s Dart and earns the collision as well as both blast kills',
  fly('double'));

test('a Wasp death blast cannot overwrite the returning Dart’s direct Shove with a new weapon hit',
  fly('cookoff'));

test('tracking each nearest ship with the starter gun does not claim a return',
  fly('gun'));
