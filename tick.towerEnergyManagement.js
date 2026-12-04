module.exports = {
    tick: function(roomName) {

        // --- Memory Management ---
        if (!Memory.rooms) {
            Memory.rooms = {};
        }
        if (!Memory.rooms[roomName]) {
            Memory.rooms[roomName] = {};
        }
        if (!Memory.rooms[roomName].towerState) {
            Memory.rooms[roomName].towerState = 0;
        }
		let defenseMode = Memory.rooms[roomName].defenseMode;
        // .find() returns an array, so we must check its length.
        
  
        let towers = Game.rooms[roomName].find(FIND_MY_STRUCTURES, {
                filter: (s) => s.structureType === STRUCTURE_TOWER
        });
        if (defenseMode > 0){
            var emptyGoalPost = 0.85;
        }
        else {
            var emptyGoalPost = 0.33
        }
        
        
        let emptyTowers = Game.rooms[roomName].find(FIND_MY_STRUCTURES, {
                filter: (s) => s.structureType === STRUCTURE_TOWER && s.store.getUsedCapacity(RESOURCE_ENERGY) < (s.store.getCapacity(RESOURCE_ENERGY) *emptyGoalPost)
        });
        
        let lowEnergyTowers = Game.rooms[roomName].find(FIND_MY_STRUCTURES, {
            filter: (s) => s.structureType === STRUCTURE_TOWER && s.store.getUsedCapacity(RESOURCE_ENERGY) < (s.store.getCapacity(RESOURCE_ENERGY)*0.90)
        });

        // If there are any empty towers and state is 0 (not filling)
        if (emptyTowers.length > 0 && Memory.rooms[roomName].towerState == 0) {
            Memory.rooms[roomName].towerState = 1; // sets the state to focus on filling up the towers
        }
        // If there are NO low-energy towers and state is 1 (filling)
        else if (lowEnergyTowers.length == 0 && Memory.rooms[roomName].towerState == 1) {
            // Corrected typo from Memory.room to Memory.rooms
            Memory.rooms[roomName].towerState = 0; // stop filling
        }
    },

    get: function(roomName) {

        // It's good practice to ensure memory is initialized here too
        if (!Memory.rooms || !Memory.rooms[roomName] || Memory.rooms[roomName].towerState === undefined) {
                Memory.rooms[roomName].towerState = 0;
                return 0; // Return a default value if memory isn't set
        }

        // Corrected typo from Memory.room to Memory.rooms
        return  Memory.rooms[roomName].towerState;

    }
};