module.exports = {
    tick: function(roomName) {
        // --- Memory Management ---
        if (!Memory.rooms) {
            Memory.rooms = {};
        }
        if (!Memory.rooms[roomName]) {
            Memory.rooms[roomName] = {};
        }
        if (Memory.rooms[roomName].spawnState === undefined) {
            Memory.rooms[roomName].spawnState = 0;
        }

        // --- Spawn Existence Check ---
        // Find if any spawns exist in the room
        let spawns = Game.rooms[roomName].find(FIND_MY_STRUCTURES, {
            filter: { structureType: STRUCTURE_SPAWN }
        });

        // If no spawn exists, force state to 0 and exit early
        if (spawns.length === 0) {
            Memory.rooms[roomName].spawnState = 0;
            return; 
        }

        // --- Energy Logic ---
        let lowEnergyStructure = Game.rooms[roomName].find(FIND_MY_STRUCTURES, {
            filter: (s) => (
                (s.structureType === STRUCTURE_SPAWN || s.structureType === STRUCTURE_EXTENSION) && 
                s.store.getFreeCapacity(RESOURCE_ENERGY) > 0
            )
        });
        
        let spawnState = Memory.rooms[roomName].spawnState;

        // If there are structures needing energy and state is 0 (idle)
        if (lowEnergyStructure.length > 0 && spawnState == 0) {
            Memory.rooms[roomName].spawnState = 1; 
        }
        // If everything is full and state is 1 (filling)
        else if (lowEnergyStructure.length == 0 && spawnState == 1) {
            Memory.rooms[roomName].spawnState = 0; 
        }
    },

    get: function(roomName) {
        if (!Memory.rooms || !Memory.rooms[roomName] || Memory.rooms[roomName].spawnState === undefined) {
            return 0; 
        }
        return Memory.rooms[roomName].spawnState;
    }
};