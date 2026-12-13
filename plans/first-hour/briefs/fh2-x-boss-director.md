# Bosses announce their turns again and Iron Maw calls its screen

**Player today.** Commit e1d5427edb8 ("on the shared helm") re-recorded replays that showed four of six boss fights no longer
issuing a single encounter phase, and Iron Maw no longer scheduling reinforcements (ai:encounterCommand 2 -> none,
ai:encounterPhase 1 -> none, ai:reinforcementScheduled 1 -> none, entity:killed 2 -> 1, swarm:announce 2 -> 1,
run:waveMaterialized 5 -> 4). All six boss goldens now carry no encounterPhase; swarm-r12-tape and adventure sector traffic still do.
The motor port dropped the boss encounter director's hook.

**Design call.** Restore the encounter director on the shared helm: each boss gets its phase decisions back (one director phase
line per boss, e.g. "Screen ships inbound!"), Iron Maw schedules its reinforcements, and the boss fights land the kills they used
to. Do not resurrect the deleted stack; wire the director's phase/command output into the current helm/brain path.
**Acceptance:** the mustHappen floors the replay-floors job lists for boss replays (encounterPhase >= 1 per boss replay,
reinforcementScheduled >= 1 for iron_maw) pass. MEANT to move boss replays: report them; the director re-records.
**Files:** find the encounter director and the helm hook (git grep -n "encounterPhase\|reinforcementScheduled" -- src), the
boss replay specs, a focused test through the live boss route. · tier 3 · sim · 90 min
