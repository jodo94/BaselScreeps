// Basel
const LAB_REAGENTS = [
    RESOURCE_ZYNTHIUM, RESOURCE_KEANIUM, RESOURCE_UTRIUM, RESOURCE_LEMERGIUM,
    RESOURCE_OXYGEN, RESOURCE_HYDROGEN, RESOURCE_GHODIUM, RESOURCE_GHODIUM_ACID,
    RESOURCE_CATALYST, RESOURCE_CATALYZED_GHODIUM_ACID
];

module.exports = {
    getLabTask: function(room, creepCapacity) {
        // Sort by ID to guarantee consistent array indexing every tick
        const labs = room.find(FIND_MY_STRUCTURES, { 
            filter: s => s.structureType === STRUCTURE_LAB 
        }).sort((a, b) => a.id.localeCompare(b.id));

        if (labs.length < 10) return null;

        for (let i = 0; i < 10; i++) {
            const lab = labs[i];
            const reagent = LAB_REAGENTS[i];
            const currentAmount = lab.store[reagent] || 0;

            // Condition 2: Reagent reaches 3000 (Purge to Terminal)
            if (currentAmount >= 3000) {
                return { action: 'purge', labId: lab.id, reagent: reagent };
            }
            
            // Condition 1: Reagent below 1500 (Fill from Terminal)
            if (currentAmount < 1500) {
                const terminal = room.terminal;
                // Ensure terminal has more than the creep's capacity before dispatching
                if (terminal && terminal.store[reagent] > creepCapacity) { 
                    return { action: 'fill', labId: lab.id, reagent: reagent };
                }
            }
        }
        return null;
    }
};