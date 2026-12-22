// Sixty named pilots stuck to your haul, and what they say about it.
// Pure data + deterministic picks: no clock, no Math.random, everything frozen.
// PLAY-FREIGHT-TALKS shows the lines; CONTENT-CHARGES prints the names.
import { hash32, mulberry32 } from "../core/rng.js";

export const FREIGHT_NAMES = Object.freeze([
  "Dez", "Marge", "Little Dez", "Colin", "Big Colin", "Pru", "Nan", "Tibbs",
  "Spoon", "Gaz", "Yusuf", "Ama", "Priya", "Kofi", "Olga", "Mei", "Tomasz",
  "Ines", "Femi", "Sanjay", "Brenda", "Ray", "Nadia", "Ivo", "Mrs Okoro",
  "Sven", "Carmen", "Wei", "Dilys", "Keith", "Fatima", "Pavel", "Rosa",
  "Tam", "Hiro", "Zainab", "Owen", "Lupe", "Ravi", "Greta", "Moses",
  "Bettina", "Ali", "Shona", "Jun", "Esther", "Diego", "Norma", "Kasia",
  "Trev", "Amina", "Lars", "Winnie", "Samir", "Doreen", "Big Nan", "Hamish",
  "Leila", "Otto", "Phil",
]);

// One array per moment. An entry is a string (one pilot speaks) or a pair of
// strings (one speaks, another answers). {them} is the other pilot's name:
// in the first half of a pair the one who will answer, in the second half
// the one who asked, and in a single line any other pilot aboard.
const SAYINGS = {
  first: [
    "I've got a meeting.",
    "This is a company ship.",
    "I only came in for parts.",
    "Right. What's this, then?",
    "Is this going to take long?",
    "I'd just had it cleaned.",
    "My shift ends at six.",
    "I've left the kettle on.",
    "Excuse me. I'm attached to something.",
  ],
  joined: [
    "Budge up.",
    "Oh good, there's two of us.",
    "Sorry. Sorry. Was that your wing?",
    "Mind the paintwork.",
    "I said turn left, {them}.",
    "Is this seat taken?",
    "You as well, {them}?",
    "That's my good side, {them}.",
    ["Is that {them}?", "Hi, {them}."],
    ["Who's driving?", "Nobody's driving."],
    ["Come here often?", "First time."],
    ["Do we tip?", "I wouldn't."],
    ["Where does this go?", "Round, so far."],
    ["Was that your lunch?", "It was."],
    ["Are you insured?", "Not for this."],
    ["Did you signal?", "Did you?"],
    ["Can you reach the radio?", "I am the radio."],
    ["Is this yours?", "It was a door."],
  ],
  five: [
    "Enough of us for a union.",
    "Who's got the register?",
    "That's five. Somebody take the minutes.",
    "Everyone breathe in.",
    "We should share a cab next time.",
    "I'll do a rota.",
    ["All those in favour of stopping?", "Carried."],
    ["Has anyone got a biscuit?", "Only the one."],
    ["Who's in charge?", "Not us."],
  ],
  wall: [
    "Wall.",
    "That's a wall.",
    "Wall. Wall. Wall.",
    "Could we go round?",
    "I've seen this wall before.",
    "Brace, everybody.",
    "Not the left side again.",
  ],
  press: [
    "That's a press. That's a PRESS.",
    "Does that come down?",
    "It goes up. Then it comes down.",
    "I don't like the stripes.",
    "Somebody stand on the brake.",
    "Is that thing on a timer?",
  ],
  maw: [
    "Oh, it's got a mouth.",
    "It's looking at us.",
    "Is it open? It's open.",
    "That's a lot of teeth.",
    "I'm not going in there.",
    ["Can it see us?", "It can now."],
  ],
  held: [
    "I think I live here now.",
    "Has anyone got the time?",
    "I can't feel my landing gear.",
    "My post comes here now.",
    "What day is it?",
    "I've stopped minding, actually.",
    ["Are we nearly there?", "Nearly where?"],
  ],
  breath: [
    "Quiet, isn't it?",
    ["So. What do you do?", "This, mostly."],
    ["Got any kids?", "Two. They think I'm in sales."],
    ["Nice ship, that was.", "It was, wasn't it."],
    ["You from round here?", "Eight laps now."],
    ["Do they do sandwiches?", "Not for us."],
    ["Did you bring a book?", "I'm sitting on it."],
    ["Is that my wing?", "It's ours now."],
  ],
  letGo: [
    "Finally.",
    "Tell my mum.",
    "Oh, this is worse.",
    "Wait. Wait. Not like this.",
    "I take it back.",
    "I can see my house.",
    "Nobody said fly.",
    ["Are we free?", "In a sense."],
  ],
  shaken: [
    "Save yourself, {them}.",
    "Go on without me.",
    "My stop. Bye.",
    "That's me, then.",
    "Thank you, driver.",
    "I'll get the next one.",
    "Cheerio, {them}.",
  ],
  boss: [
    "Is that one with you?",
    "Don't look at it.",
    "That's not a ship. That's premises.",
    "It's bigger than the poster.",
    "Somebody apologise to it.",
    ["Is it cross?", "It is now."],
  ],
  ball: [
    "We're tied to what?",
    "That's hers. We shouldn't touch that.",
    "Oh, that's a proper one.",
    "That's heavier than my house.",
    "Someone's going to miss that.",
    "Is that real?",
    ["What's that?", "That's the big one."],
  ],
};

for (const entries of Object.values(SAYINGS)) {
  for (const entry of entries) {
    if (Array.isArray(entry)) Object.freeze(entry);
  }
  Object.freeze(entries);
}

export const FREIGHT_SAYINGS = Object.freeze(SAYINGS);

function seed32(seed) {
  return typeof seed === "number" && Number.isFinite(seed) ? seed >>> 0 : 0;
}

/**
 * The name of the n-th wreck stuck in this run (n from 1). Names shuffle in
 * blocks of sixty per seed, so no name comes twice in the first sixty.
 * A seed or an n that is not a number counts as 0 and 1.
 */
export function freightNameFor(seed, n) {
  const s = seed32(seed);
  let idx = typeof n === "number" && Number.isFinite(n) ? Math.floor(n) : 1;
  if (idx < 1) idx = 1;
  const block = Math.floor((idx - 1) / 60);
  const rng = mulberry32(hash32("freight-name", s, block));
  const names = [...FREIGHT_NAMES];
  for (let i = names.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const t = names[i];
    names[i] = names[j];
    names[j] = t;
  }
  return names[(idx - 1) % 60];
}

/**
 * Pick a saying for a moment. used is a Set of saying ids the caller owns
 * (this never writes to it); aboard is how many pilots are on the lump.
 * A pair, or a line with {them}, needs aboard of 2 or more.
 * Returns { id, lines } with raw lines, or null when nothing fits.
 */
export function pickFreightSaying({ seed, moment, used, aboard } = {}) {
  if (!Object.hasOwn(FREIGHT_SAYINGS, moment)) return null;
  const entries = FREIGHT_SAYINGS[moment];
  if (!Array.isArray(entries) || entries.length === 0) return null;
  const hasUsed = used && typeof used.has === "function";
  const together =
    typeof aboard === "number" && Number.isFinite(aboard) ? aboard >= 2 : false;
  const start = hash32("freight-say", seed32(seed), moment) % entries.length;
  for (let k = 0; k < entries.length; k += 1) {
    const i = (start + k) % entries.length;
    const id = moment + ":" + i;
    if (hasUsed && used.has(id)) continue;
    const entry = entries[i];
    const isPair = Array.isArray(entry);
    if (!together && (isPair || entry.includes("{them}"))) continue;
    return { id, lines: isPair ? [entry[0], entry[1]] : [entry] };
  }
  return null;
}

/** Replace every {them} in a line with the other pilot's name. */
export function fillFreightLine(text, them) {
  if (typeof text !== "string") return text;
  return text.split("{them}").join(them == null ? "" : String(them));
}
