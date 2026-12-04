/*
 * Module code goes here. Use 'module.exports' to export things:
 * module.exports.thing = 'a thing';
 *
 * You can import it from another modules like this:
 * var mod = require('tick.constructionManagement');
 * mod.thing == 'a thing'; // true
 */

module.exports = {
    tick: function(roomName) {
        // --- Your memory init code is good ---
        if (!Memory.rooms) {
            Memory.rooms = {};
        }
        if (!Memory.rooms[roomName]) {
            Memory.rooms[roomName] = {};
        }
        if (!Memory.rooms[roomName].repairState) {
            Memory.rooms[roomName].repairState = 0;
        }

        // --- HERE IS THE FIX ---

        // 1. Get the actual room object from the room's name
        const room = Game.rooms[roomName];

        // 2. CRITICAL: Check if you have vision in the room.
        // If not, 'room' will be undefined.
        if (!room) {
            // No vision, so we can't know the state.
            // Setting to 0 is a safe default.
            Memory.rooms[roomName].repairState = 0;
            return; // Stop running the function
        }
        
        // 3. Now you can safely use the 'room' object.
        // I also recommend using FIND_MY_CONSTRUCTION_SITES
        var damagedInfrastructure = room.find(FIND_STRUCTURES, {
            filter: (structure) => (structure.structureType === STRUCTURE_ROAD || structure.structureType === STRUCTURE_CONTAINER) 
                            && structure.hits < structure.hitsMax*0.9  + ((Game.time % 10000)/100000)
        });
        
        var austerityInfrastructure = room.find(FIND_STRUCTURES, {
            filter: (structure) => (structure.structureType === STRUCTURE_ROAD || structure.structureType === STRUCTURE_CONTAINER) 
                            && structure.hits < structure.hitsMax*0.66  + ((Game.time % 10000)/100000)
        });
        

        if (Memory.rooms[roomName].repairState > 0){
            damagedInfrastructure = room.find(FIND_STRUCTURES, {
            filter: (structure) => (structure.structureType === STRUCTURE_ROAD || structure.structureType === STRUCTURE_CONTAINER) 
                            && structure.hits < structure.hitsMax - ((Game.time % 1200)/12000)
        });
        }
        if (damagedInfrastructure.length > 0) {
            Memory.rooms[roomName].repairState = 1 + austerityInfrastructure.length;
        }
        else {
            Memory.rooms[roomName].repairState = 0;
        }
    },
    
    get: function(roomName) {

        // It's good practice to ensure memory is initialized here too
        if (!Memory.rooms || !Memory.rooms[roomName] || Memory.rooms[roomName].repairState === undefined) {
                Memory.rooms[roomName].repairState = 0;
                return 0; // Return a default value if memory isn't set
        }

        // Corrected typo from Memory.room to Memory.rooms
        let repairState = Memory.rooms[roomName].repairState;
        return repairState;
    }
};