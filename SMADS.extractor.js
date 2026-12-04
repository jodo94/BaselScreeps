/**
 * SMADS_Event - Simple Moving Average of Distance from Storage/Spawn (Event-Driven)
 * Records a creep's path distance from the room's terminal and mineral upon invocation,
 * maintaining a bounded moving average in Room Memory.
 */

const DEFAULT_HISTORY_LENGTH = 600;
const DEFAULT_DENOMINATOR = 13;

module.exports = {
    /**
     * Records a single creep's current distance to the room's history.
     * Safely aborts if the creep, room, or terminal is unavailable.
     * @param {Creep} creep The creep instance to measure.
     */
    push: function(creep) {
        // 1. Input and Environment Validation
        if (!creep || !creep.pos || !creep.room) {
            return;
        }

        const room = creep.room;
        const roomName = room.name;

        // 2. Resolve Terminal Reference Safely (O(1) property lookup with fallback)
        const terminal = (room.terminal && room.terminal.my)
            ? room.terminal
            : creep.pos.findClosestByPath(FIND_MY_STRUCTURES, {
                filter: (s) => s.structureType === STRUCTURE_TERMINAL
            });

        // Abort gracefully if no owned terminal exists in the room
        if (!terminal || !terminal.pos) {
            return;
        }

        // 3. Memory Initialization
        if (!Memory.rooms) {
            Memory.rooms = {};
        }
        if (!Memory.rooms[roomName]) {
            Memory.rooms[roomName] = {};
        }
        if (!Array.isArray(Memory.rooms[roomName].edfsHistory)) {
            Memory.rooms[roomName].edfsHistory = [];
        }

        const roomMemory = Memory.rooms[roomName];
        const history = roomMemory.edfsHistory;

        // 4. Pathed Distance Calculation
        const pathToTerminal = creep.pos.findPathTo(terminal.pos);
        const pathTerminalLength = Array.isArray(pathToTerminal) ? pathToTerminal.length : 0;

        // Locate mineral via path first; fall back to room-level lookup if path is blocked
        const mineral = creep.pos.findClosestByPath(FIND_MINERALS) || room.find(FIND_MINERALS)[0];
        let pathMineralLength = 0;

        if (mineral && mineral.pos) {
            const pathMineral = creep.pos.findPathTo(mineral.pos);
            if (Array.isArray(pathMineral)) {
                roomMemory.pathMineral = pathMineral;
                pathMineralLength = pathMineral.length;
            }
        } else if (Array.isArray(roomMemory.pathMineral)) {
            pathMineralLength = roomMemory.pathMineral.length;
        }

        const currentDistance = pathTerminalLength + pathMineralLength;

        // 5. Moving Average Weight Calculation
        let denominator = DEFAULT_DENOMINATOR;
        if (history.length >= 2) {
            const sum = _.sum(history);
            denominator = ((sum / (1.65 * history.length)) + DEFAULT_DENOMINATOR) / 2;
        }

        // Guard against division by zero, negative denominators, or NaN
        if (denominator > 0 && Number.isFinite(denominator)) {
            const iterations = Math.ceil(currentDistance / denominator);
            for (let i = 0; i < iterations; i++) {
                history.push(currentDistance);
            }
        }

        // 6. Enforce History Length Cap
        if (history.length > DEFAULT_HISTORY_LENGTH) {
            history.splice(0, history.length - DEFAULT_HISTORY_LENGTH);
        }
    },

    /**
     * Computes the current Simple Moving Average (SMA) of logged distances for a room.
     * @param {string} roomName The name of the room to query.
     * @returns {number} The moving average of event-triggered distances, or 0 if no history exists.
     */
    get: function(roomName) {
        if (!roomName) {
            return 0;
        }

        const history = _.get(Memory, ['rooms', roomName, 'edfsHistory']);
        if (!Array.isArray(history) || history.length === 0) {
            return 0;
        }

        const sum = _.sum(history);
        return sum / history.length;
    }
};