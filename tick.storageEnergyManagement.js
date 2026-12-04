/*
 * CALLED IN: 
 * logic.room
 * task.harvesting
 */

module.exports = {
tick: function(roomName) {

        // --- Memory Management ---
        if (!Memory.rooms) {
            Memory.rooms = {};
        }
        if (!Memory.rooms[roomName]) {
            Memory.rooms[roomName] = {};
        }
        if (Memory.rooms[roomName].storageState == undefined) { // Check for undefined is safer
            Memory.rooms[roomName].storageState = 0;
        }

        // *** FIX 1: ADD A "GUARD CLAUSE" FOR VISION ***
        // Get the room object from the roomName
        const room = Game.rooms[roomName];
        if (!room) {
            // We have no vision in this room. We can't do anything.
            // Exit the function immediately to prevent a crash.
            return; 
        }

        // *** FIX 2: USE room.storage (WAY MORE EFFICIENT) ***
        // Get this room's storage structure directly
        const storage = room.storage;
        if (!storage) {
            // This room has no storage structure. Nothing to manage.
            // We can also set the state to 0 as a default.
            Memory.rooms[roomName].storageState = 0;
            return;
        }

        // --- Now we know we have vision AND we have a storage ---

        let defenseMode = Memory.rooms[roomName].defenseMode; //change to get methods
    
     

        var emptyGoalPost = 0.8 + ((Game.time % 10000)/100000); // Default
        var upperLimit =  0.89999 + ((Game.time % 10000)/100000); // Default
        
        if (defenseMode > 5) {
            emptyGoalPost = 0.001;
            upperLimit = 0.1;
        }
        
        // Get the current energy and total capacity
        const storageEnergy = storage.store.getUsedCapacity(RESOURCE_ENERGY);
        const storageCapacity = storage.store.getCapacity(RESOURCE_ENERGY);

        // Check if we are below the "empty" threshold
        if (storageEnergy < (storageCapacity * emptyGoalPost)) {
            // We are "empty". If state is 0 (not filling), set it to 1 (filling)
            if (Memory.rooms[roomName].storageState == 0) {
                Memory.rooms[roomName].storageState = 1;
            }
        } 
        // Check if we are *above* the "upper" threshold (i.e., full)
        else if (storageEnergy >= (storageCapacity * upperLimit)) {
            // We are "full". If state is 1 (filling), set it to 0 (not filling)
            if (Memory.rooms[roomName].storageState == 1) {
                Memory.rooms[roomName].storageState = 0;
            }
        }
        // Note: If energy is between emptyGoalPost and upperLimit, 
        // the state just stays what it was, which is correct.
    },

get: function(roomName) {

        // It's good practice to ensure memory is initialized here too
        if (!Memory.rooms || !Memory.rooms[roomName] || Memory.rooms[roomName].storageState == undefined) {
                Memory.rooms[roomName].storageState = 0;
                return 0; // Return a default value if memory isn't set
        }

        // Corrected typo from Memory.room to Memory.rooms
        let storageState = Memory.rooms[roomName].storageState;
        return storageState;
    }
};