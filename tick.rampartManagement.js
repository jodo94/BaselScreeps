/**
 * Toggles rampart public status based on hostile proximity.
 * @param {Room} room - The room object to run the logic in.
 */
function manageRamparts(room) {
    // 1. Fetch all ramparts in the room
    const ramparts = room.find(FIND_MY_STRUCTURES, {
        filter: (s) => s.structureType === STRUCTURE_RAMPART
    });

    if (ramparts.length === 0) return;

    // 2. Fetch all hostile creeps
    // Note: If you have allies, you'll want to filter them out of this array using their usernames.
    const hostiles = room.find(FIND_HOSTILE_CREEPS);

    // 3. Fast Path: If the room is safe, ensure all ramparts are private
    if (hostiles.length === 0) {
        for (let i = 0; i < ramparts.length; i++) {
            const rampart = ramparts[i];
            if (rampart.isPublic) {
                rampart.setPublic(false);
            }
        }
        return;
    }

    // 4. Threat Path: Evaluate distance for each rampart
    else  { //else if (Memory.rooms[room.name].defenseMode > 5){
            for (let i = 0; i < ramparts.length; i++) {
            const rampart = ramparts[i];
            let isThreatened = false;
    
            // Iterate through hostiles using cheap getRangeTo checks
            for (let j = 0; j < hostiles.length; j++) {
                if (rampart.pos.getRangeTo(hostiles[j]) <= 8) {
                    isThreatened = true;
                    break; // Break early to save CPU once a threat is confirmed
                }
            }
    
            // Apply state changes only if necessary to save intent cost
            if (isThreatened && rampart.isPublic) {
                rampart.setPublic(false);
            } else if (!isThreatened && !rampart.isPublic) {
                rampart.setPublic(true);
            }
        }
        
    }
}

module.exports = {
    manageRamparts
};