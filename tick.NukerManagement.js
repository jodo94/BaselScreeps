/*
 * CALLED IN: 
 * logic.room
 * task.nukerFilling (or similar)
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
        if (Memory.rooms[roomName].NukerState === undefined) {
            Memory.rooms[roomName].NukerState = 0;
        }

        // *** FIX 1: ADD A "GUARD CLAUSE" FOR VISION ***
        // Get the room object from the roomName
        const room = Game.rooms[roomName];
        if (!room) {
            // We have no vision in this room. We can't do anything.
            // Exit the function immediately to prevent a crash.
            return; 
        }

        // *** FIX 2: GET THE NUKER ***
        // Find the room's nuker. (Assuming a max of 1 per room)
        const nukers = room.find(FIND_MY_STRUCTURES, {
            filter: (s) => s.structureType === STRUCTURE_NUKER
        });
        const nuker = nukers.length > 0 ? nukers[0] : null;

        if (!nuker) {
            // This room has no nuker. Nothing to manage.
            // Ensure state is set to 0.
            Memory.rooms[roomName].NukerState = 0;
            return;
        }

        // --- Now we know we have vision AND we have a Nuker ---

        // Check purely via booleans if there is any free capacity for either resource
        const missingGhodium = nuker.store.getFreeCapacity(RESOURCE_GHODIUM) > 0;
        
        // If it is missing ghodium, evaluate as true (1), else false (0)
        Memory.rooms[roomName].NukerState = (missingGhodium) ? 1 : 0;
    },

    get: function(roomName) {

        // Ensure memory is initialized before attempting to read it
        if (!Memory.rooms || !Memory.rooms[roomName] || Memory.rooms[roomName].NukerState === undefined) {
            // If the room object doesn't exist yet, we can't write to memory without crashing,
            // so we just return the safe default assumption of 0.
            return 0; 
        }

        let nukerState = Memory.rooms[roomName].NukerState;
        return nukerState;
    }
};