# Careers

`ladders/careerLadders.js` owns ladder progress and saves. Origins can coexist.

Missions enter through the authored-offer port. Rewards are intents, with heat handled elsewhere.
On load, a declined or abandoned step stays cleared. Completed hunters keep
`stepIndex === STEPS.length` so `stepDefAt` can't invent another step.
