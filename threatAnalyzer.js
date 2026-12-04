// ThreatAnalyzer.js
module.exports = {
    /**
     * Calculates the collective threat of an array of creeps.
     * @param {Creep[]} creeps 
     */
    calculateCollectiveThreat(creeps) {
        return creeps.reduce((total, creep) => {
            const workParts = creep.getActiveBodyparts(WORK)
            const attackParts = creep.getActiveBodyparts(ATTACK);
            const rangedParts = creep.getActiveBodyparts(RANGED_ATTACK);
            const healParts = creep.getActiveBodyparts(HEAL);

            const dps = (workParts* 30) + (attackParts * 30) + (rangedParts * 10);
            const heal = (healParts * 12);
            
            return total + Math.max(0, dps - heal);
        }, 0);
    },

getTowerCapacity(room) {
        // Fix: Check if it's actually an object and has the find property
        if (!room || typeof room.find !== 'function') {
            console.log(`[ThreatAnalyzer] Invalid room object provided: ${room}`);
            return 0; // Return 0 capacity if we can't see the room
        }

        const towers = room.find(FIND_MY_STRUCTURES, { 
            filter: s => s.structureType === STRUCTURE_TOWER 
        });
        return towers.length * 150;
    },
};