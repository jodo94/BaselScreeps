/*
 * CALLED IN: 
 * logic.room
 * ticker/tocker
 * tick.factoryManagement.js
 */

module.exports = {

    tick: function(roomName, gameTime) {
        // --- 1. VISION CHECK FIRST ---
        const room = Game.rooms[roomName];
        if (!room) return; 

        // --- 2. MINIMAL MEMORY INIT ---
        if (!Memory.rooms) Memory.rooms = {};
        if (!Memory.rooms[roomName]) Memory.rooms[roomName] = {};

        // --- 3. FACTORY & TERMINAL CHECK ---
        const factory = room.factory || room.find(FIND_MY_STRUCTURES, { filter: s => s.structureType === STRUCTURE_FACTORY })[0];
   
        if (!factory) {
            // Write-on-change: Only update memory if it isn't ALREADY 0
            if (Memory.rooms[roomName].factoryState !== -1) {
                Memory.rooms[roomName].factoryState = -1;
            }
            return;
        }

        // --- 4. ENERGY MANAGEMENT LOGIC ---
        const factoryEnergy = factory.store.getUsedCapacity(RESOURCE_ENERGY);
        const factoryBattery = factory.store.getUsedCapacity(RESOURCE_BATTERY);
        const freeSpace = factory.store.getFreeCapacity();
        let newState = 0;
        let impliedEnergyCap = 30000;
        let impliedBatteryCap = 2000;

        // Determine Factory State
        if (freeSpace > 0 && factoryBattery < impliedBatteryCap && factoryEnergy < impliedEnergyCap){
            newState = 3; // Fill w/ batteries and convert battery to energy
        } else if (freeSpace == 0) {
            newState = 0; // Full, no operation.
        } else if (freeSpace > 800 && factoryBattery < impliedBatteryCap ) {
            newState = 1; // State 1: Fill w/ battery
        } else if (freeSpace > 0 && factoryEnergy < impliedEnergyCap ) {
            newState = 2; // State 2: Convert Battery -> Energy
        }
        
        // --- 5. WRITE-ON-CHANGE ---
        if (Memory.rooms[roomName].factoryState !== newState) {
            Memory.rooms[roomName].factoryState = newState;
        }

        // --- 6. UNCOMPRESS BATTERIES (States 2 & 3) ---
        // If the factory settles into state 2 or 3, has cooled down, and holds at least 50 batteries, execute decompression.
        this.run(roomName);
    },

    get: function(roomName) {
        // --- 7. ONE-LINE SHORT-CIRCUIT ---
        if (Memory.rooms && Memory.rooms[roomName] && Memory.rooms[roomName].factoryState !== undefined) {
            return Memory.rooms[roomName].factoryState;
        }
        return 0;
    },

    run: function(roomName) {
        // 1. Check cached state first (O(1) short-circuit)
        const newState = this.get(roomName);
        if (newState !== 2 && newState !== 3) return;

        // 2. Validate room & factory readiness
        const room = Game.rooms[roomName];
        if (!room) return;

        const factory = room.factory || room.find(FIND_MY_STRUCTURES, { filter: s => s.structureType === STRUCTURE_FACTORY })[0];
        if (!factory || factory.cooldown !== 0) return;

        const factoryBattery = factory.store.getUsedCapacity(RESOURCE_BATTERY);
        if (factoryBattery < 50) return;

     
        const result = factory.produce(RESOURCE_ENERGY);
        if (result === OK) {
                console.log(`🏭 [Factory ${roomName}] Decompressing 50 batteries into 500 energy (Active State: ${newState}).`);
        }
    
    }
};