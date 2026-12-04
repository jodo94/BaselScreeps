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
        if (!Memory.rooms[roomName].siteState) {
            Memory.rooms[roomName].siteState = 0;
        }

        // --- HERE IS THE FIX ---

        // 1. Get the actual room object from the room's name
        const room = Game.rooms[roomName];

        // 2. CRITICAL: Check if you have vision in the room.
        // If not, 'room' will be undefined.
        if (!room) {
            // No vision, so we can't know the state.
            // Setting to 0 is a safe default.
            Memory.rooms[roomName].siteState = 1;
            return; // Stop running the function
        }

        // 3. Now you can safely use the 'room' object.
        // I also recommend using FIND_MY_CONSTRUCTION_SITES
        const sites = room.find(FIND_MY_CONSTRUCTION_SITES);

        if (sites.length > 0 && Memory.rooms[roomName].siteState == 0) {
            Memory.rooms[roomName].siteState = 1;
        } else if (sites.length == 0 && Memory.rooms[roomName].siteState ==1) {
            Memory.rooms[roomName].siteState = 0;
        }
    },
    
    get: function(roomName) {

        // It's good practice to ensure memory is initialized here too
        if (!Memory.rooms || !Memory.rooms[roomName] || Memory.rooms[roomName].siteState == undefined) {
                Memory.rooms[roomName].siteState = 0;
                return 0; // Return a default value if memory isn't set
        }

        // Corrected typo from Memory.room to Memory.rooms
        let siteState = Memory.rooms[roomName].siteState;
        return siteState;
    }
};