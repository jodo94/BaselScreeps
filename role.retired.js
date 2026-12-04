
var tharvesting = require('harvest.retired');
var SMADS = require('SMADS'); 
 
module.exports = {
    // a function to run the logic for this role
    run: function(creep,roomName) {

        const hasLinks  = Memory.rooms[roomName].hasLinks || 0;
        // A simple way to get the resource type the creep is carrying.
        let source = creep.pos.findClosestByPath(FIND_SOURCES_ACTIVE);
                


        if (creep.memory.working == true && creep.store.getUsedCapacity(RESOURCE_ENERGY) < 1) {
            creep.memory.working = false;
             if (creep.memory.dfsToken == 1 && hasLinks == 0) {
                creep.say('😩');
                creep.memory.dfsToken = 0;
                SMADS.push(creep);
            }
        }
                // Switch to working mode if the creep's energy store is full
        else if (creep.memory.working == false && creep.store.getFreeCapacity(RESOURCE_ENERGY) < 1) {
            creep.memory.working = true;
            if(creep.memory.dfsToken == 0 && hasLinks == 0){
                        creep.say('😏');
                        creep.memory.dfsToken = 1;
                        
            }
        }

        
        // if creep is supposed to transfer energy to the controller
        if (creep.memory.working == true) {
            
        
            if (creep.upgradeController(creep.room.controller) == ERR_NOT_IN_RANGE){ // || creep.signController(creep.room.controller, "I'm here to learn and build community.") === ERR_NOT_IN_RANGE) {
                // if not in range, move towards the controller
                creep.moveTo(creep.room.controller, {visualizePathStyle: {stroke: '#0000ff'}});
            }            

        // if creep is supposed to harvest energy from source
        }
        else if (creep.memory.working == false){
                tharvesting.run(creep,roomName, source);
            }
        
    }
};