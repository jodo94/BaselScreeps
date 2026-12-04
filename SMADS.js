/**
 * SMADS_Event - Simple Moving Average of Distance from Storage/Spawn (Event-Driven)
 * This module records a creep's distance from spawn only when explicitly told to,
 * allowing you to build a moving average based on specific events.
 */

module.exports = {
    /**
     * Records a single creep's current distance from the primary spawn to the room's history.
     * Call this from your creep logic when a specific event occurs.
     * @param {Creep} creep The creep instance to measure.
     */
     push: function(creep) {
        const roomName = creep.room.name;
 
        // --- CPU OPTIMIZATION: Early Exit for Established Rooms ---
        if (Memory.rooms[roomName] && Memory.rooms[roomName].dfsHistory && Memory.rooms[roomName].dfsHistory.length >= 600 && Game.time > 92785681) {
            const room = Game.rooms[roomName];
            
            // If room is RCL 8 and has no active construction sites, SMADS is established.
            if (room && room.controller && room.controller.level === 8 && Memory.rooms[roomName].siteState === 0) {
                // return; Abort push: Infrastructure is static, stop wasting CPU on findPathTo!
            }
        }
    
        // Basic validation
        var source = creep.pos.findClosestByPath(FIND_SOURCES);
        const storage = creep.pos.findClosestByPath(FIND_MY_STRUCTURES, { filter: (s) => (s.structureType === STRUCTURE_STORAGE) });
        const spawns = creep.room.find(FIND_MY_SPAWNS);
        const allSources = creep.room.find(FIND_SOURCES);
    
        // --- Dynamic Reference Position Calculation ---
        var referencePos;
        if (allSources.length >= 2) {
            // Find the walkable path between the two sources
            const pathBetween = allSources[0].pos.findPathTo(allSources[1].pos, { ignoreCreeps: true });
            
            if (pathBetween.length > 0) {
                // Select the exact midpoint tile of the path
                const midIndex = Math.floor(pathBetween.length / 2);
                referencePos = new RoomPosition(pathBetween[midIndex].x, pathBetween[midIndex].y, roomName);
            } else {
                // Fallback if the path is completely walled off
                if (!storage && spawns.length === 0) return; 
                referencePos = storage ? storage.pos : spawns[0].pos;
            }
        } else {
            // Only 1 source in the room, default to Storage or Spawn
            if (!storage && spawns.length === 0) return; 
            referencePos = storage ? storage.pos : spawns[0].pos;
        }
        
        const historyLength = 600;
        
        // --- Memory Management ---
        if (!Memory.rooms) Memory.rooms = {};
        if (!Memory.rooms[roomName]) Memory.rooms[roomName] = {};
        if (!Memory.rooms[roomName].dfsHistory) Memory.rooms[roomName].dfsHistory = [];
        
        // --- Pathed Distance Calculation ---
        const path = creep.pos.findPathTo(referencePos);
            
        // Safe PathSource evaluation
        var pathSource;
        if (source) {
            pathSource = creep.pos.findPathTo(source.pos); 
            Memory.rooms[roomName].pathSource = pathSource;
        } else {
            pathSource = Memory.rooms[roomName].pathSource;
        }
            
        // Safely extract lengths (defaults to 0 if pathSource is undefined)
        var pathSourceLen = pathSource ? pathSource.length : 0;
        var currentDistance =  Math.min(path.length + pathSourceLen, pathSourceLen);
        
        const history = Memory.rooms[roomName].dfsHistory;
            
        // 1. Get the local minimum (defaults to 0 if empty)
        let localMin = this.minVal(roomName);

        // 2. Calculate the dampened denominator
        let denominator = localMin === 0 ? 6 : (1.66 * localMin);

        // 3. Determine how many times to push
        let pushCount = Math.ceil(currentDistance / denominator);

        // 4. Push to history
        for (let i = 0; i < pushCount; i++) {
            history.push(currentDistance);
        }
            
        // 5. Trim the history safely using a while loop
        while (history.length > historyLength) {
            history.shift();
        }
    },

    /**
     * Gets the current Simple Moving Average (SMA) of all logged distances for a room.
     * @param {string} roomName The name of the room to get data for.
     * @returns {number} The moving average of event-triggered distances, or 0 if no history.
     */
    get: function(roomName) {
        const cached = _.get(Memory.rooms, [roomName, 'smads']);
        if (cached !== undefined) {
            return cached;
        }
        return this.set(roomName);
    },
    /**
     * Calculates the current Simple Moving Average (SMA) of all logged distances 
     * for a room and saves it to Memory.rooms[roomName].smads.
     * @param {string} roomName The name of the room to calculate and set data for.
     * @returns {number} The calculated moving average, or 0 if no history.
     */
    set: function(roomName) {
        if (!Memory.rooms) Memory.rooms = {};
        if (!Memory.rooms[roomName]) Memory.rooms[roomName] = {};

        const history = Memory.rooms[roomName].dfsHistory;

        if (!history || history.length === 0) {
            Memory.rooms[roomName].smads = 0;
            return 0; 
        }

        const sum = _.sum(history);
        const smads = sum / history.length;

        Memory.rooms[roomName].smads = smads;
        return smads;
    },
    maxVal: function(roomName) {
        const history = _.get(Memory.rooms, [roomName, 'dfsHistory']);
        
        if (!history || history.length === 0) {
            return 0; 
        }
        return _.max(history);
    },
    
    minVal: function(roomName) {
        const history = _.get(Memory.rooms, [roomName, 'dfsHistory']);
        
        if (!history || history.length === 0) {
            return 0; 
        }
        return _.min(history);
    },
    
/**
     * Retrieves the cached "Natural" SMADS from room memory in O(1) time.
     * Dynamically calculates and caches the value via setNaturalSMADS() if undefined.
     * @param {string} roomName The name of the room to query.
     * @returns {number} The constant baseline distance.
     */
    getNaturalSMADS: function(roomName) {
        const cached = _.get(Memory.rooms, [roomName, 'naturalSmads']);
        if (cached !== undefined) {
            return cached;
        }
        return this.setNaturalSMADS(roomName);
    },

    /**
     * Calculates the "Natural" SMADS: the baseline distance if a creep is perfectly
     * between the reference position (Storage/Spawn) and the room's sources, 
     * and saves it to Memory.rooms[roomName].naturalSmads.
     * @param {string} roomName The name of the room to calculate and set data for.
     * @returns {number} The calculated constant baseline distance, or 0 if unable to calculate.
     */
    setNaturalSMADS: function(roomName) {
        // --- 1. Memory Initialization ---
        if (!Memory.rooms) Memory.rooms = {};
        if (!Memory.rooms[roomName]) Memory.rooms[roomName] = {};

        // --- 2. Validation & Targeting ---
        const room = Game.rooms[roomName];
        if (!room) return 0; // Failsafe for lack of vision (do not cache 0 so it retries with vision)

        const storage = room.storage;
        const spawns = room.find(FIND_MY_SPAWNS);
        const sources = room.find(FIND_SOURCES);

        if (sources.length === 0) {
            Memory.rooms[roomName].naturalSmads = 0;
            return 0;
        }

        // --- 3. Dynamic Reference Position Calculation ---
        let referencePos;
        if (sources.length >= 2) {
            const pathBetween = sources[0].pos.findPathTo(sources[1].pos, { ignoreCreeps: true });
            
            if (pathBetween.length > 0) {
                const midIndex = Math.floor(pathBetween.length / 2);
                referencePos = new RoomPosition(pathBetween[midIndex].x, pathBetween[midIndex].y, roomName);
            } else {
                if (!storage && spawns.length === 0) return 0; // Missing required entities to fallback
                referencePos = storage ? storage.pos : spawns[0].pos;
            }
        } else {
            if (!storage && spawns.length === 0) return 0; // Missing required entities to fallback
            referencePos = storage ? storage.pos : spawns[0].pos;
        }

        // --- 4. Path Calculation ---
        let totalDistance = 0;

        for (let i = 0; i < sources.length; i++) {
            // Find the actual walkable path length, ignoring creeps so traffic doesn't distort it
            const path = referencePos.findPathTo(sources[i].pos, { ignoreCreeps: true });
            totalDistance += path.length;
        }

        // Calculate the average path length across all sources in the room
        const naturalSmads = totalDistance / sources.length;

        // Save to memory
        Memory.rooms[roomName].naturalSmads = naturalSmads;

        return naturalSmads;
    }
};