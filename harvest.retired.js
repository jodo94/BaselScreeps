/*
 * This module defines the behavior for a creep, specifically focusing on energy management.
 */
var storageEnergyManagement = require('tick.storageEnergyManagement');
module.exports = {
    // The 'run' function contains the main logic for the creep.
    run: function(creep,roomName, source) {

        let defenseMode = Memory.rooms[roomName].defenseMode;
        let storageState = Memory.rooms[roomName].storageState;
        let usedContainer = creep.pos.findClosestByPath(FIND_STRUCTURES, {
            filter: (s) => (
                (s.structureType === STRUCTURE_LINK )
                && s.store.getUsedCapacity(RESOURCE_ENERGY) > 0
                && s.pos.getRangeTo(creep.room.controller) <= 4)
        });

        
        let storage = creep.pos.findClosestByPath(FIND_MY_STRUCTURES, {
                    filter: (s) => (
                    s.structureType == STRUCTURE_STORAGE  && s.store.getUsedCapacity(RESOURCE_ENERGY) > 0)
        });
        // Note: Ensure roomName is defined in your scope (e.g., creep.room.name)
        const spawnState = Memory.rooms[creep.room.name].spawnState;
        
         if ( usedContainer){ 
                    if (creep.withdraw(usedContainer, RESOURCE_ENERGY) == ERR_NOT_IN_RANGE) {
                        creep.moveTo(usedContainer);
                    }
        }
       
        else if( storage){
                

                if(storage){
                    if (creep.withdraw(storage, RESOURCE_ENERGY) == ERR_NOT_IN_RANGE) {
                        creep.moveTo(storage);
                    }
                }
        }

        
        
        
        else if (source){
            if (creep.harvest(source) == ERR_NOT_IN_RANGE ) {
            creep.moveTo(source, {visualizePathStyle: {stroke: '#ffff00'}});
            }
        }
        else{creep.memory.working == true;}
        


     
    }
};