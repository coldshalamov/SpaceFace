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

## Floors this job must satisfy (fh2:x-replay-floors, 12-13)

**What the replays show** (HEAD 36473813a0b, each boss replay run to 2400 ticks with its full event log). The director hook
is not gone: its first decision comes late, and the screens it calls never fly in.

| replay | first ai:encounterPhase | first ai:reinforcementScheduled | before e1d5427edb8 |
|---|---|---|---|
| boss-iron_maw | tick 1873 | 1897 | phase + reinforcement inside 800 |
| boss-mirrorjaw_foreman | 1873 | 1969 | phase inside 500 |
| boss-yardmaster | 577 | 685 | phase + reinforcement inside 500 |
| boss-forge_regent | 1051 | 1057 | phase inside 500 |
| boss-corsair_wing, boss-the_anvil | none in 2400 | none | none in 500 either: no floor |

- Iron Maw and Mirrorjaw both build at tick 1868. That is consistent with the maximum-respite timer (`respiteMaxTicks`
  600 calls, src/ai/director.js, at roughly 3 ticks a call), not a pressure decision: the director apparently never reads
  those fights as hot enough to build. Yardmaster
  and Forge Regent build on pressure, but later than they used to.
- No boss screen ever lands: no `ai:reinforcementSpawned` in any boss replay in 2400 ticks. Yardmaster's (1375) and Forge
  Regent's (1747) are cancelled for `budget_unavailable`. Iron Maw's and Mirrorjaw's are still pending when the replay ends.
  A director call has no banner of its own (aiEncounter._scheduleReinforcement), and the player's only line fires on arrival.
  So today the player never sees a screen.
- Authored reinforcements are refused while `state.run.kind === 'survival'` (aiEncounter._queueAuthoredReinforcements), so
  every Swarm boss screen has to come from the director's `reinforce` command. Nothing in src sets
  `authored.reinforcementPackageId` today: the request carries `packageId: null`, and the owner falls back to vael_wing_pair.

**Already live** (manifest `mustHappen`, landed with fh2:x-replay-floors). These four replays now run long enough to reach
today's first phase: iron_maw 2100, mirrorjaw_foreman 2200, yardmaster 900, forge_regent 1300. Each promises
`ai:encounterPhase >= 1` and `ai:reinforcementScheduled >= 1`. Leave those in place until the switch below.

**Acceptance: the floors to switch on.** The director must phase on the fight again inside the old windows.
In design/program/engine/replays/manifest.json, set each replay's `ticks` and replace its `mustHappen` with the values
below, then re-record. `behaviour-lock record` refuses to write while any floor is short. Today's code
fails every `ai:*` entry here:

```json
"boss-iron_maw":          { "ticks": 800, "mustHappen": { "swarm:announce": 1, "swarm:bossHp": 1, "run:waveMaterialized": 4, "combat:damage": 1, "entity:killed": 2, "ai:encounterPhase": 1, "ai:encounterCommand": 2, "ai:reinforcementScheduled": 1 } },
"boss-mirrorjaw_foreman": { "ticks": 500, "mustHappen": { "swarm:announce": 1, "swarm:bossHp": 1, "run:waveMaterialized": 3, "combat:damage": 1, "entity:killed": 1, "ai:encounterPhase": 1, "ai:encounterCommand": 1 } },
"boss-yardmaster":        { "ticks": 500, "mustHappen": { "swarm:announce": 1, "swarm:bossHp": 1, "run:waveMaterialized": 3, "combat:damage": 1, "entity:killed": 1, "ai:encounterPhase": 1, "ai:encounterCommand": 2, "ai:reinforcementScheduled": 1 } },
"boss-forge_regent":      { "ticks": 500, "mustHappen": { "swarm:announce": 1, "swarm:bossHp": 1, "run:waveMaterialized": 3, "combat:damage": 1, "ai:encounterPhase": 1, "ai:encounterCommand": 1 } }
```

- These are the counts the pre-e1d5427edb8 goldens had in those windows, except Iron Maw's `run:waveMaterialized`: it is
  4 (today's count; it was 5).
- **For the lead, not in the acceptance:** a landing screen (`ai:reinforcementSpawned`) is the only thing the player
  would see of a director call. It never happened before e1d5427edb8 either: the old Iron Maw golden scheduled a screen
  but spawned none in 800 ticks. The survival spawn budget may refuse every Swarm squad (both logged cancellations were
  `budget_unavailable`). Whether a Swarm boss screen should land at all is a design call. If it should, add
  `"ai:reinforcementSpawned": 1` to Iron Maw's list.
- To keep the long boss replays instead, put the same `ai:*` floors on the long replays and add a test proving the first
  phase lands inside the window. Either way, report the moved boss replays; the director re-records.
