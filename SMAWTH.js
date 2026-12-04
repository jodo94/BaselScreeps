/* SMAWTH.js== Small Moving Average, Walls: Total Health */

module.exports = {
    
    update: function(roomName) {
        if (!roomName) {
            return "Error: Please provide a room name. Example: require('wall_counter').update('W1N1')";
        }
    
        const room = Game.rooms[roomName];
        if (!Memory.rooms) {
            Memory.rooms = {};
        }
        if (!Memory.rooms[roomName]) {
            Memory.rooms[roomName] = {};
        }
        if (!Memory.rooms[roomName].wallHistory) {
            Memory.rooms[roomName].wallHistory = [];
        }

        if (!room) {
            return `Error: Room ${roomName} is not visible. Ensure you have a creep or structure there to provide vision.`;
        }
    
        const walls = room.find(FIND_STRUCTURES, {
            filter: (structure) => 
                (structure.structureType === STRUCTURE_WALL || structure.structureType === STRUCTURE_RAMPART) && 
                structure.hits !== undefined 
        });
    
        let totalHits = 0;
        let minHits = Infinity;
        let maxHits = 0;
    
        if (walls.length > 0) {
            for (let wall of walls) {
                totalHits += wall.hits;
                if (wall.hits < minHits) minHits = wall.hits;
                if (wall.hits > maxHits) maxHits = wall.hits;
            }
        } else {
            minHits = 0;
        }
        
        // Cache the structural count in Memory for O(1) retrieval
        Memory.rooms[roomName].SMAWTHCount = walls.length;
        
        const wallHistory = Memory.rooms[roomName].wallHistory;
        
        // 1 Era = 16 Epochs. N+1 data points required to measure N intervals.
        const historyLength = 17; 
        
        wallHistory.push(totalHits);
    
        for (let i = 0; i < (wallHistory.length - historyLength); i++) {
            wallHistory.shift();
        }
        
        const format = (num) => num.toLocaleString();
        
        return `
        --- Wall Report for ${roomName} ---
        Count:      ${walls.length} walls
        Total Hits: ${format(totalHits)}
        Lowest:     ${format(minHits)}
        Highest:    ${format(maxHits)}
        `;
    },
    
    count: function(roomName) {
        // Retrieves the cached count, defaulting to 0 if undefined
        return _.get(Memory.rooms, [roomName, 'SMAWTHCount'], 0);
    },
    
    latest: function(roomName) {
        const history = _.get(Memory.rooms, [roomName, 'wallHistory']);
        if (!history || history.length === 0) return 0;
        
        return history[history.length - 1]; 
    },

    get: function(roomName) {
        const history = _.get(Memory.rooms, [roomName, 'wallHistory']);
        if (!history || history.length === 0) {
            return 0; 
        }

        const sum = _.sum(history);
        return sum / history.length;
    },
    
    deltaEra: function(roomName) {
        const history = _.get(Memory.rooms, [roomName, 'wallHistory']);
        
        if (!history || history.length < 2) return 0;

        let eraAgo = history[0]; 
        let latest = history[history.length - 1];
        let change = latest - eraAgo;
        
        if (!Memory.rooms[roomName]) {
            Memory.rooms[roomName] = {};
        }
        Memory.rooms[roomName].SMAWTHDeltaEra = change;
        // Check if SMADS is negative AND if the current tick is exactly on the 3600-tick Epoch boundary
        if (change < 0 && Game.time % 3600 === 0) {
            const alertMsg = `⚠️  GAME TIME ${Game.time} ALERT: SMADS is negative (${change.toFixed(2)}) in room ${roomName}!`;
            
            // Sends an email to your Screeps account (throttled by the 3600 tick check)
            Game.notify(alertMsg);
            
            // Optional: Also print to the console for live monitoring
            console.log(alertMsg);
        }
        return change;
    },
    
    DeltaEra: function(roomName) {
        const history = _.get(Memory.rooms, [roomName, 'wallHistory']);
        
        if (!history || history.length < 2) return 0;

        let eraAgo = history[0]; 
        let latest = history[history.length - 1];
        let change = latest - eraAgo;
        
        if (!Memory.rooms[roomName]) {
            Memory.rooms[roomName] = {};
        }
        Memory.rooms[roomName].SMAWTHDeltaEra = change;
        // Check if SMADS is negative AND if the current tick is exactly on the 3600-tick Epoch boundary
        if (change < 0 && Game.time % 3600 === 0) {
            const alertMsg = `⚠️  GAME TIME ${Game.time} ALERT: SMADS is negative (${change.toFixed(2)}) in room ${roomName}!`;
            
            // Sends an email to your Screeps account (throttled by the 3600 tick check)
            Game.notify(alertMsg);
            
            // Optional: Also print to the console for live monitoring
            console.log(alertMsg);
        }
        return change;
    },
    
    
    delta3: function(roomName) {
        const history = _.get(Memory.rooms, [roomName, 'wallHistory']);
        
        if (!history || history.length < 2) return 0;

        let epochago = history[history.length - 2];
        let latest = history[history.length - 1];
        let change = latest - epochago;
        
        return change;
    },
    deltaEraPerWall: function(roomName) {
        const delta = this.DeltaEra(roomName);
        const count = this.count(roomName);

        // Guard clause: Prevent division by zero if the room has no defenses
        if (count === 0) return 0;

        // Algebraic simplification: 
        // Original: (delta / 1000000) / count * 1000
        // Simplified: delta / (count * 1000)
        const perWallThousands = delta / (count * 1000);

        // Return as a float with 2 decimal places
        return parseFloat(perWallThousands.toFixed(2));
    },
    DeltaEraPerWall: function(roomName) {
        const delta = this.DeltaEra(roomName);
        const count = this.count(roomName);

        // Guard clause: Prevent division by zero if the room has no defenses
        if (count === 0) return 0;

        // Algebraic simplification: 
        // Original: (delta / 1000000) / count * 1000
        // Simplified: delta / (count * 1000)
        const perWallThousands = delta / (count * 1000);

        // Return as a float with 2 decimal places
        return parseFloat(perWallThousands.toFixed(2));
    },
/**
     * Heavy evaluation function. Run this periodically (e.g., during Epochs or Eras).
     * Performs the room search and caches the boolean result in Memory.
     */
    setIsMaxed: function(roomName) {
        const room = Game.rooms[roomName];
        
        // Failsafe: Set to false if the room lacks vision
        if (!room) {
            if (Memory.rooms && Memory.rooms[roomName]) {
                Memory.rooms[roomName].SMAWTHIsMaxed = false;
            }
            return false;
        }

        // Fetch the total count to ensure empty rooms aren't flagged as maxed
        const totalDefenses = this.count(roomName);
        if (totalDefenses === 0) {
            Memory.rooms[roomName].SMAWTHIsMaxed = false;
            return false;
        }

        // Find any wall or rampart that has fewer hits than its maximum capacity
        const unmaxedDefenses = room.find(FIND_STRUCTURES, {
            filter: (structure) => 
                (structure.structureType === STRUCTURE_WALL || structure.structureType === STRUCTURE_RAMPART) && 
                structure.hits !== undefined && 
                structure.hits < structure.hitsMax
        });

        // Evaluate to true if the unmaxed array is empty
        const isMaxed = (unmaxedDefenses.length === 0);

        // Ensure memory path exists and cache the result
        if (!Memory.rooms[roomName]) {
            Memory.rooms[roomName] = {};
        }
        Memory.rooms[roomName].SMAWTHIsMaxed = isMaxed;

        return isMaxed;
    },

    /**
     * O(1) CPU retrieval function. Run this every tick in your creep logic.
     * Simply reads the boolean cached by setIsMaxed().
     */
    isMaxed: function(roomName) {
        // Retrieves the cached boolean, defaulting to false if undefined
        return _.get(Memory.rooms, [roomName, 'SMAWTHIsMaxed'], false);
    }
};