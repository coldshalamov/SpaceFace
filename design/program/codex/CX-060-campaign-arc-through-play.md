# CX-060: The campaign arc, told through fights. From hired labour to owner, against the people who used to beat you

Chunk: J · Wave 5 · Owners: the mission and job systems, the cast (grep `Kiln`, `Yardmaster`, `Nessa Venn`, `Concord`,
`Solar Concord Navy`), and `05_ADVENTURE.md`

## The arc (01 §1, the owner's)
"you start as hired labour, become an owner of working asteroids, and spend what they earn on the monstrous ship and
weapons Swarm let you borrow — then go and use them on the people who used to beat you." There is a war, factions and a
story, and "you're immersed in it".

## The spine (the lead's structure, made; content details are the lead's or COPY-PENDING)
| Act | The player is | The fight that marks it | What changes in the world |
|---|---|---|---|
| I · First Shift | hired labour at Helios | the first-haul ambush (beat 11) and a pirate scout who escapes, becoming the first rival (CX-038) | you get a dock slot |
| II · Claim | a claim-holder on one rock | the first raid on your yard (CX-034): a named Swarm round on your ground | your rock appears on every map |
| III · Capital | an owner of three yards | the Concord's cargo audit turning into a fight | factions start treating you as a power |
| IV · The War | a player in the war | a carrier assault where you plough 25 rocks into it (the Avalanche, the owner's dream image) | a front line moves |
| V · The Payback | the monster ship | the rival from Act I, now a warlord, in a gravity-well arena | your name in the kill feeds of others |

## Build
1. **Mission chains** per act: 3-5 missions each, every one a fight or a physical job, never dialogue. They are built
   from the existing job and encounter systems, with no second mission system.
2. **Gates** by capital (yards owned, income), never by grind timers.
3. **Act transitions:** a lit set-piece moment, with no cutscene; the world changes in place (CX-038's sites).
4. **Copy:** every mission's briefing is one or two radio lines, from `CX-060-lines.md` (the lead's) or `COPY-PENDING`.

## Targets
| Target | Measure |
|---|---|
| The route bot reaches Act II's raid within 3 h of sim time on the default difficulty | the bot |
| Every mission is completable with at least two styles (e.g. Ghost and Bruiser) | the bot personas |
| 0 mission-fail flags: failure mutates (the job is lost, the world moves on) | a code grep plus tests |

## Don'ts
- No dialogue trees, no cutscenes longer than 5 s, no grind timers.
