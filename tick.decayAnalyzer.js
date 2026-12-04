module.exports = {
    /**
     * Retrieves the cached maintenance cost from Memory.
     * Calculates and caches the value if it doesn't exist.
     * @param {string} roomName - The name of the room.
     * @returns {number} The total energy cost per tick.
     */
    get: function(roomName) {
        if (!roomName) return 0;

        // Ensure room memory object exists to prevent undefined errors
        if (!Memory.rooms[roomName]) {
            Memory.rooms[roomName] = {};
        }

        // If the cache is empty, calculate and store it
        if (Memory.rooms[roomName].decayCost === undefined) {
            Memory.rooms[roomName].decayCost = this.getCostPerTick(roomName);
        }

        // Return the cached value
        return Memory.rooms[roomName].decayCost;
    },

    /**
     * Calculates the total energy cost per tick to maintain all decayable structures.
     * Assumes towers are operating at maximum range penalty (>= 20).
     * @param {string} roomName - The name of the room to analyze.
     * @returns {number} The total energy cost per tick.
     */
    getCostPerTick: function(roomName) {
        const room = Game.rooms[roomName];
        
        // If we don't have vision of the room, return 0
        if (!room) return 0;

        const decayableTypes = [STRUCTURE_ROAD, STRUCTURE_CONTAINER, STRUCTURE_RAMPART];
        const decayables = room.find(FIND_STRUCTURES, {
            filter: (s) => decayableTypes.includes(s.structureType)
        });

        // getRoomTerrain naturally accepts a string
        const terrain = Game.map.getRoomTerrain(roomName);
        const isOwned = room.controller && room.controller.my;

        let totalDecayPerTick = 0;

        for (let i = 0; i < decayables.length; i++) {
            const structure = decayables[i];

            switch (structure.structureType) {
                case STRUCTURE_ROAD:
                    const tileTerrain = terrain.get(structure.pos.x, structure.pos.y);
                    if (tileTerrain === TERRAIN_MASK_SWAMP) {
                        totalDecayPerTick += (ROAD_DECAY_AMOUNT * 5) / ROAD_DECAY_TIME; 
                    } else if (tileTerrain === TERRAIN_MASK_WALL) {
                        totalDecayPerTick += (ROAD_DECAY_AMOUNT * 150) / ROAD_DECAY_TIME; 
                    } else {
                        totalDecayPerTick += ROAD_DECAY_AMOUNT / ROAD_DECAY_TIME; 
                    }
                    break;
                case STRUCTURE_CONTAINER:
                    const decayTime = isOwned ? CONTAINER_DECAY_TIME_OWNED : CONTAINER_DECAY_TIME;
                    totalDecayPerTick += CONTAINER_DECAY / decayTime; 
                    break;
                case STRUCTURE_RAMPART:
                    totalDecayPerTick += RAMPART_DECAY_AMOUNT / RAMPART_DECAY_TIME; 
                    break;
            }
        }

        const minRepairPower = TOWER_POWER_REPAIR * (1 - TOWER_FALLOFF); // as of writing == 200.
        const energyPerHit = TOWER_ENERGY_COST / minRepairPower; 
        Memory.rooms[roomName].decayCost = totalDecayPerTick * energyPerHit;
        return totalDecayPerTick * energyPerHit; //decayrate in energy lost per tick
    }
};