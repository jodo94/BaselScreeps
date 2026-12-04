/**
 * ==============================================================================
 * MODULE: tick.isLocalMineralProfitable.js
 * ==============================================================================
 * Evaluates whether a room's native mineral has a higher moving average price 
 * than RESOURCE_ENERGY using MarketData, caching the boolean result in room memory.
 * ==============================================================================
 */
const MarketData = require('MarketData');

module.exports = {
    /**
     * Checks if the room's local mineral price exceeds the price of energy
     * and caches the boolean result in Memory.rooms[roomName].
     * 
     * @param {string} roomName - The name of the room to evaluate.
     * @returns {boolean} True if local mineral avg price > energy avg price.
     */
    set: function(roomName) {
        if (!roomName) return false;

        // 1. Ensure room memory structure exists
        if (!Memory.rooms) {
            Memory.rooms = {};
        }
        if (!Memory.rooms[roomName]) {
            Memory.rooms[roomName] = {};
        }

        const room = Game.rooms[roomName];

        // 2. Cache the room's native mineralType in memory if not already stored
        if (!Memory.rooms[roomName].mineralType && room) {
            const localMinerals = room.find(FIND_MINERALS);
            if (localMinerals.length > 0) {
                Memory.rooms[roomName].mineralType = localMinerals[0].mineralType;
            }
        }

        const mineralType = Memory.rooms[roomName].mineralType;
        if (!mineralType) {
            Memory.rooms[roomName].isLocalMineralProfitable = false;
            if (room) room.isLocalMineralProfitable = false;
            return false;
        }

        // 3. Fetch dynamic moving average prices from MarketData
        const mineralPrice = MarketData.get(mineralType) || 0;
        const energyPrice = MarketData.get(RESOURCE_ENERGY) || 0;

        // 4. Compare and store in both persistent Memory and the live Room object
        const isProfitable = mineralPrice > energyPrice;
        Memory.rooms[roomName].isLocalMineralProfitable = isProfitable;
        
        if (room) {
            room.isLocalMineralProfitable = isProfitable;
        }

        return isProfitable;
    },

    /**
     * Retrieves the cached profitability status for the room's local mineral.
     * Lazily computes and caches the value if it hasn't been initialized yet.
     * 
     * @param {string} roomName - The name of the room.
     * @returns {boolean} True if the local mineral is more valuable than energy.
     */
    get: function(roomName) {
        if (!roomName) return false;

        if (
            !Memory.rooms ||
            !Memory.rooms[roomName] ||
            Memory.rooms[roomName].isLocalMineralProfitable === undefined
        ) {
            return this.set(roomName);
        }

        return Memory.rooms[roomName].isLocalMineralProfitable;
    }
};