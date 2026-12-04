// --- CHANGELOG ---
// SMADS.js (CPU Optimization):
// * Added state-conditional logic to the `push` method to evaluate infrastructure stability prior to distance calculations.
// * The module now verifies if a room has reached Controller Level 8, possesses a mature `dfsHistory` array (>= 600 indices), and registers a `siteState` of 0.
// * Impact: Halts execution early for fully established rooms, successfully preventing unnecessary and computationally expensive pathfinding executions in static environments.
//
// tick.linkManagement.js (New Module & Logistics Optimization):
// * Created a dedicated module to centralize all link networking logic, decoupling it from individual creep modules.
// * Dynamically identifies the 'Master Link' by calculating the geometric center of all room sources and finding the closest link positioned > 4 tiles from the controller.
// * Assigns the 'RCL Link' by identifying the link positioned <= 4 tiles from the controller.
// * Automatically cascades energy transfers: peripheral sender links attempt to fill the RCL Link first, then route overflow to the Master Link.
// * Network topology recalibrates every 100 ticks to conserve CPU.
//
// logic.room.js (Cleanup):
// * Removed the redundant `_manageLinks` loop, delegating all structure communication strictly to the new `tick.linkManagement.js` module.
//
// harvest.feed.js (Pathfinding Bypass):
// * Inserted a top-level `Game.getObjectById` check against the newly cached `masterLinkId`.
// * If the Master Link contains energy, the feeder bypasses the standard container proximity searches entirely and routes directly to the link, drastically reducing retrieval time.
//
// run.Midwife.js (CPU Optimization):
// * Implemented a multi-spawn cooldown guard array check to immediately abort logic if all spawns in a room are busy.
// * Consolidated container mapping into a single `FIND_STRUCTURES` pass utilizing native array filtering for fullness states.
// * Refactored creep census logic to use a single O(N) iteration over `Game.creeps`, eliminating redundant global `_.filter` searches per role.
// * Throttled console telemetry output to execute solely during debugging or modulo intervals (every 300 ticks) to reduce string formatting overhead.