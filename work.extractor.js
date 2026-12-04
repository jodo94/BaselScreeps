module.exports = {
    work: function(creep, roomName, mineral) {
        
        // 1. Prioritize the terminal, fall back to storage
        let target = creep.room.terminal;
        if (!target) {
            target = creep.room.storage;
        }

        if (target) {
            // 2. The Universal Mineral Trick: Loop through the creep's inventory keys
            for (const resourceType in creep.store) {
                
                // 3. Transfer whatever resource type is currently in the loop
                if (creep.transfer(target, resourceType) == ERR_NOT_IN_RANGE) {
                    creep.moveTo(target, {visualizePathStyle: {stroke: '#00ff00'}});
                }
            }
        } else {
            // If no storage or terminal exists, let the user know
            creep.say('No Depot!');
        }
    }
};