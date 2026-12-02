# PRIORITIES: if Codex can finish only part of the library, finish these, in this order

The owner's priority order (2026-11-30 to 2026-12-01):
1. performance and stability;
2. nothing invisible or late;
3. Swarm's first 15 minutes as the hook;
4. Adventure's opening;
5. UX;
6. repo cleanliness.

The waves in `build_map.md` say what can run in parallel. **This list says what matters most.** Work top-down. Lower
items wait if a higher one is unfinished. Wave 1 tools come first because they make everything else measurable.

| # | Plan | Why it is here |
|---:|---|---|
| 0 | CX-000 triage, CX-109 PR integration | a clean base; the owner's PR rule |
| 1 | CX-007 bots, CX-006 gate, CX-080 scoreboard, CX-083 zero reds | everything else is measured by these |
| 1.5 | **POLISH-PROGRAM P1-P8** (frame pacing, stability, motion, image quality, game feel, audio, UI, boot), then P9-P12 continuously | the owner: "not nearly as polished as a game on steam would be". Polish of the SAME game outranks every new feature |
| 2 | CX-104 release discipline | no build may again ship from a dirty tree |
| 3 | CX-003 sim ≤ 8 ms/tick (busy Adventure is over budget today) | the root of the jarring feel |
| 4 | CX-004 nothing pops or vanishes | owner priority 2 |
| 5 | CX-001 60 fps on the laptop, CX-002 ten seconds to the title | owner priority 1 |
| 6 | CX-005 instant flight response, CX-153 flight feel, CX-177 the collision law, CX-178 shields and hull | the game is the fight, and the fight starts with flying |
| 7 | CX-106 the first five minutes, CX-054/131 the title | the hook |
| 8 | CX-114 the thirty rounds (1-10 first), CX-113 bosses (Iron Maw first) | Swarm's first 15 minutes |
| 9 | CX-010 the Line, CX-154 powers (decide V2), CX-052 the powers' look | the hero verbs |
| 10 | CX-012 the room is a weapon, CX-136 arenas (the Foundry first), CX-159 the crowd and the house lights | law 3, and the show arena |
| 11 | CX-018 impact, CX-013 the tumble, CX-135 the effects sheet | hits must land |
| 12 | CX-015 density and readability, CX-019 the camera | strangers must read the fight |
| 13 | CX-121/138/147 interface contracts, CX-055 one finish | owner priority 5 |
| 14 | CX-030 the first hour, CX-145 death and saves, CX-042 Helios | Adventure's opening |
| 15 | CX-057 teach by play, CX-144 the cards, CX-024 Again, CX-175 the Practice Yard | onboarding and the replay loop |
| 16 | CX-119 sound, CX-065 music, CX-174 the Pit keeps time | the room speakers at a show |
| 17 | CX-070 web, CX-071/140 phones, CX-072 controllers | the people who play after a show |
| 18 | CX-105 signature moments, CX-079 clips, CX-025 the Daily and run card | why it spreads |
| 19 | CX-020/123 Swarm economy and twists across all rounds, CX-022 builds, CX-045/116 the tree, CX-166 Kiln's wagers, CX-170 the Endless Ledger | replay value |
| 20 | CX-031/124 the road and towns, CX-099 jobs, CX-122 economy | Adventure's middle |
| 21 | CX-032/128 mining, CX-033/127 the asteroid works, CX-034 raids, CX-152 yards, CX-176 cargo has mass, CX-164 home | labour → capital |
| 22 | CX-108 story, CX-125 missions, CX-142 moments, CX-150 world progression | the long game |
| 23 | CX-107 Line mastery, CX-126 trials, CX-160 the Line in daily life, CX-167 the Ghost hears them, CX-161 space weather, CX-163 Pit champions loose | the mastery ceiling |
| 24 | everything else in wave order | — |
| 25 | CX-100 the acceptance, then stage two (CX-075/076/077) | the finish line |

**Rule:** every plan still passes DEFINITION-OF-DONE. Priority never excuses a half-done plan. Finish fewer, fully.
