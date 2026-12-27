const RAMPART_PROTECTED_TYPES = new Set([
    STRUCTURE_SPAWN,
    STRUCTURE_LINK,
    STRUCTURE_CONTAINER,
    STRUCTURE_TOWER,
    STRUCTURE_STORAGE,
    STRUCTURE_TERMINAL,
    STRUCTURE_FACTORY
]);

const autoRebuilder = {
    /**
     * PHASE 1: THE SNAPSHOT
     * Takes a snapshot of all current structures and saves them to Memory.
     * Run this ONCE manually when your base layout is ready.
     * @param {Room} room - The room object to snapshot.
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
        console.log(`Snapshot taken for ${room.name}: ${layout.length} structures saved to Memory.`);
    },

    /**
     * PHASE 2: THE WATCHDOG
     * Checks the saved layout and places construction sites if anything is missing,
     * including ramparts over critical structures.
     * Put this in your main loop.
     * @param {Room} room - The room object to check.
     */
    run: function(room) {
        if (!room || !room.memory.savedLayout) return;

        // Amortized polling interval to bound CPU overhead in the main loop
        if (Game.time % 10 !== 0) return;

        for (let savedStructure of room.memory.savedLayout) {
            const { x, y, type } = savedStructure;

            // Single look pass per coordinate for structures and construction sites
            const structuresHere = room.lookForAt(LOOK_STRUCTURES, x, y);
            const sitesHere = room.lookForAt(LOOK_CONSTRUCTION_SITES, x, y);

            const hasStructure = structuresHere.some(s => s.structureType === type);
            const hasSite = sitesHere.some(s => s.structureType === type);

            if (!hasStructure && !hasSite) {
                const result = room.createConstructionSite(x, y, type);

                if (result === OK) {
                    console.log(`Structure missing in ${room.name}: placed ${type} site at ${x},${y}.`);
                } else if (result === ERR_FULL) {
                    break;
                }
            }

            if (RAMPART_PROTECTED_TYPES.has(type)) {
                const hasRampart = structuresHere.some(s => s.structureType === STRUCTURE_RAMPART);
                const hasRampartSite = sitesHere.some(s => s.structureType === STRUCTURE_RAMPART);

                if (!hasRampart && !hasRampartSite) {
                    const rampartResult = room.createConstructionSite(x, y, STRUCTURE_RAMPART);

                    if (rampartResult === OK) {
                        console.log(`Rampart missing over ${type} in ${room.name}: placed rampart site at ${x},${y}.`);
                    } else if (rampartResult === ERR_FULL) {
                        break;
                    }
                }
            }
        }
    }
};

module.exports = autoRebuilder;