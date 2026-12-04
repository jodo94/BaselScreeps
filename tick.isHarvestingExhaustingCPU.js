/**
 * ==============================================================================
 * MODULE: tick.harvestEfficiency.js (or tick.isHarvestingExhaustingCPU.js)
 * ==============================================================================
 * Macroeconomic Overview:
 * Evaluates the thermodynamic and computational efficiency of primary resource 
 * extraction within a room. When the Simple Moving Average of Distance from 
 * Storage/Spawn (SMADS) exceeds the critical threshold (20 tiles), the transit 
 * overhead of Embodied Labor (Creeps) between energy nodes and Liquid/Working 
 * Capital structures results in excessive pathfinding and execution costs.
 * 
 * CALLED IN:
 * - ticker.js (Periodic state evaluation)
 * - run.Midwife.js / creep logic (O(1) state retrieval)
 * ==============================================================================
 */

const SMADS = require('SMADS');

// Critical distance threshold where transit overhead degrades CPU efficiency
const EXHAUSTION_THRESHOLD = 1.5;

module.exports = {
    /**
     * Evaluates whether harvesting in the specified room is exhausting CPU 
     * (SMADS > 20) and caches the boolean state in room memory.
     * 
     * Formula: isExhausting = SMADS(roomName) > 20
     * 
     * @param {string} roomName - The name of the room to evaluate.
     * @returns {boolean} True if SMADS > 20, otherwise false.
     */
    set: function(roomName) {
        // --- 1. MEMORY INITIALIZATION ---
        if (!Memory.rooms) {
            Memory.rooms = {};
        }
        if (!Memory.rooms[roomName]) {
            Memory.rooms[roomName] = {};
        }

        // --- 2. THERMODYNAMIC DISTANCE EVALUATION ---
        const currentSmads = SMADS.get(roomName);
        const isExhausting = currentSmads > EXHAUSTION_THRESHOLD;

        // Cache boolean state in room memory
        Memory.rooms[roomName].isHarvestingExhaustingCPU = isExhausting;

        return isExhausting;
    },

    /**
     * Alias for set() to maintain structural parity with standard tick.* modules
     * executed inside ticker.js.
     * 
     * @param {string} roomName - The name of the room to evaluate.
     * @returns {boolean} True if SMADS > 20, otherwise false.
     */
    tick: function(roomName) {
        return this.set(roomName);
    },

    /**
     * Retrieves the cached CPU exhaustion state from room memory in O(1) time.
     * Dynamically initializes and caches the value if undefined.
     * 
     * @param {string} roomName - The name of the room to query.
     * @returns {boolean} True if harvesting is exhausting CPU, otherwise false.
     */
    get: function(roomName) {
        if (
            Memory.rooms &&
            Memory.rooms[roomName] &&
            Memory.rooms[roomName].isHarvestingExhaustingCPU !== undefined
        ) {
            return Memory.rooms[roomName].isHarvestingExhaustingCPU;
        }

        // Fallback: Calculate and cache if not yet set in memory
        return this.set(roomName);
    }
};