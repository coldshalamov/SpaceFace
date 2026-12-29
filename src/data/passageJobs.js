// The chart can advertise the shift without disclosing a load or a receiver.
// Only a scanner pulse on location starts it and lights its actual destination.
const night = Object.freeze({ name: 'Night Dispatch', prompt: 'chase a moving echo' });
const jobs = Object.freeze({
  passage_nereid_shoal: night,
  vault_nereid_shoal: night,
  passage_hyperion_cut: Object.freeze({ name: 'Knock Test', prompt: 'throw a drill weight' }),
  passage_charon_expanse: Object.freeze({ name: 'Prime the Beds', prompt: 'test the pump' }),
});

export function passageJobFor(site) {
  return Object.hasOwn(jobs, site?.id) ? jobs[site.id] : null;
}
