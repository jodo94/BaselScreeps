
# BaselScreeps

Modular JavaScript AI and economic/resource-allocation simulation for Screeps.

## Architecture Overview

`BaselScreeps` is organized as a collection of flat-root JavaScript modules grouped by runtime responsibility:

- **Entry Point & Tick Orchestration:** `main.js`, `logic.room.js`, `logic.creep.js`, `ticker.js`, `shard.ticker.js`, `tick.Epoch.js`, and `tick.Era.js` drive per-tick execution, time/epoch progression, and room/creep dispatch.
- **CPU, Bucket & Resolution Control:** `bucketTracker.js`, `codeTracker.js`, `costAnalyzer.js`, `tick.resolutionManagement.js`, and `tick.isHarvestingExhaustingCPU.js` monitor execution cost and adaptively manage work under CPU/bucket constraints.
- **Treasury, Valuation & Market Subsystems:**
  - `Treasury.js`, `Treasury.WealthCalculator.js`, `Treasury.EnergyWealthCalculator.js`, `Treasury.MarketPriceIndex.js`, `Treasury.TraderLedger.js`, `Treasury.quickYearlyInflation.js`, `CharlieScore.js`, and `MarketData.js` handle accounting, valuation, ledger tracking, and economic metrics.
  - `SMAWTH.js`, `SMADS.js`, `SMADS.extractor.js`, `SMAminerals.js`, `tick.isLocalMineralProfitable.js`, `dynamicCommMarket.js`, `arbitrage.access.js`, `arbitrage.cpu.js`, and `arbitrage.pixel.js` handle mineral/resource allocation, profitability checks, and market/arbitrage logic.
- **Room Infrastructure, Energy & Defense:**
  - `prototype.spawn.js`, `run.Midwife.js`, `creepNames.js`, `structure.terminal.js`, and `structure.tower.js` coordinate spawning, creep lifecycle support, terminal transfers, and tower actions.
  - `tick.linkManagement.js`, `tick.spawnEnergyManagement.js`, `tick.storageEnergyManagement.js`, `tick.terminalEnergyManagement.js`, `tick.towerEnergyManagement.js`, `tick.factoryManagement.js`, `tick.NukerManagement.js`, and `tick.NukerEnergyManagement.js` manage energy and structure flows.
  - `autoRebuilder.js`, `tick.constructionManagement.js`, `tick.repairManagement.js`, `tick.rampartManagement.js`, `tick.defenseMode.js`, `tick.decayAnalyzer.js`, `TowerTool.js`, `threatAnalyzer.js`, `showDamage.js`, `friendlyManagement.js`, `CODEmemberManager.js`, `segmentManager.js`, `basel.js`, and `branch.stargate.js` handle maintenance, defense, room state, and strategic branches.
- **Creep Roles, Harvesting & Work Execution:**
  - `role.*.js` and `decoy.guard.js` define specialized behaviors (economy, claiming/reserving, expansion/vanguard, union/recon, and defense/decoy roles).
  - `harvest.*.js` and `work.*.js` implement underlying harvesting, feeding, and labor routines.

## Repository Notes & Legacy/Meta Files

- `Todo.js`, `CHANGELOG.js`, and `METHODS OF OPTIMIZATION.js` contain notes, change history, or optimization notes alongside the runtime scripts.
- `harvest.retired.js` and `role.retired.js` represent retired routines retained in the codebase.

## Setup & Deployment

1. Obtain the codebase and place the JavaScript modules in your Screeps client, private server, or automated upload pipeline with `main.js` as the entry point.
2. Ensure no API tokens, account credentials, or local environment overrides are committed to the repository.
3. Verify tick execution and `Memory` initialization in a sandbox or private server before deploying changes to live rooms.
