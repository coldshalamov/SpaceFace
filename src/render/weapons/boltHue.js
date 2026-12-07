// ONE faction -> bolt-hue rule for every projectile presenter. Shape and trail stay per
// weapon; the hue family is the player's read of who is shooting. Warm = the hostile teams
// (1 Vael, 3 bounty hunters); cool = player, allies (2) and neutral/no team.
export const BOLT_HUE_COOL = Object.freeze({ family: 'cool', core: '#d8f4ff', sheath: '#3a9bff', tail: '#0a3a66' });
export const BOLT_HUE_WARM = Object.freeze({ family: 'warm', core: '#ffc08a', sheath: '#ff4a1e', tail: '#7a1c08' });
const HOSTILE_BOLT_TEAMS = Object.freeze([1, 3]);
export function boltHueFamily(team) { return HOSTILE_BOLT_TEAMS.includes(team) ? 'warm' : 'cool'; }
export function boltHueFor(team) { return boltHueFamily(team) === 'warm' ? BOLT_HUE_WARM : BOLT_HUE_COOL; }
