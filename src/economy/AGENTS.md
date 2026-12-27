# Economy

`src/systems/economy.js` writes credits and stock. These helpers calculate quotes and trade intents.

For customs estimates, `runScan` uses `customsRisk` and rounds once after summing line items.
`economyResources` leases measure work in seconds, separate from cargo.
