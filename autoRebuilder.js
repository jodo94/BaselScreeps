const autoRebuilder = {
    /**
     * PHASE 1: THE SNAPSHOT
     * Takes a snapshot of all current structures and saves them to Memory.
     * Run this ONCE manually when your base layout is ready.
     * * @param {Room} room - The room object to snapshot.
     */
    snapshot: function(room) {
        if (!room) return;
        
        // Filter out natural structures that cannot be built by creeps
        const ignoredTypes = [
            STRUCTURE_CONTROLLER, 
            STRUCTURE_KEEPER_LAIR, 
            STRUCTURE_INVADER_CORE, 
            STRUCTURE_POWER_BANK
        ];
        
        const structures = room.find(FIND_STRUCTURES, {
            filter: s => !ignoredTypes.includes(s.structureType)
        });

        // Save just the essential data to keep Memory lightweight
        const layout = structures.map(s => ({
            x: s.pos.x,
            y: s.pos.y,
            type: s.structureType
        }));

        room.memory.savedLayout = layout;
        console.log(`📸 Snapshot taken for ${room.name}: ${layout.length} structures saved to Memory.`);
    },

    /**
     * PHASE 2: THE WATCHDOG
     * Checks the saved layout and places construction sites if anything is missing.
     * Put this in your main loop.
     * * @param {Room} room - The room object to check.
     */
    run: function(room) {
        if (!room.memory.savedLayout) return; // Exit if no snapshot exists

        // ⚠️ CPU REALITY CHECK: 
        // Checking every structure's coordinate every single tick will eat your CPU alive. 
        // Checking once every 10 ticks is practically "instant" in Screeps time, but saves 90% CPU.
        // Change the '10' to '1' if you truly want it to check every single tick.
        if (Game.time % 10 !== 0) return; 

        for (let savedStructure of room.memory.savedLayout) {
            const { x, y, type } = savedStructure;
            
            // Look at the specific position
            const structuresHere = room.lookForAt(LOOK_STRUCTURES, x, y);
            const sitesHere = room.lookForAt(LOOK_CONSTRUCTION_SITES, x, y);

            // Verify if our specific structure type is still there (or already being rebuilt)
            const hasStructure = structuresHere.some(s => s.structureType === type);
            const hasSite = sitesHere.some(s => s.structureType === type);

            if (!hasStructure && !hasSite) {
                // It is gone, and no site exists yet. Place one!
                let result = room.createConstructionSite(x, y, type);
                
                if (result === OK) {
                    console.log(`⚠️ Structure missing in ${room.name}! Placing ${type} site at ${x},${y}`);
                } else if (result === ERR_FULL) {
                    // Stop trying if we hit the 100 global construction site limit
                    break; 
                }
            }
        }
    }
};

module.exports = autoRebuilder;