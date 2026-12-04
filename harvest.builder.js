/*
 * This module defines the behavior for a creep, specifically focusing on energy management.
 */
 var harvesting = require('harvest.retired');
var storageEnergyManagement = require('tick.storageEnergyManagement');
var terminalManagement = require('tick.terminalEnergyManagement');
module.exports = {
    // The 'run' function contains the main logic for the creep.
    run: function(creep,roomName, source) {
        let usedContainer = creep.pos.findClosestByPath(FIND_STRUCTURES, {
            filter: (s) => (
                ((s.structureType === STRUCTURE_CONTAINER || s.structureType === STRUCTURE_STORAGE || s.structureType === STRUCTURE_FACTORY)
                && s.store.getUsedCapacity(RESOURCE_ENERGY) > 0)
                || ( s.structureType === STRUCTURE_TERMINAL && s.store.getUsedCapacity(RESOURCE_ENERGY) > 30000 ))
        });

        
         if ( usedContainer){ 
                    if (creep.withdraw(usedContainer, RESOURCE_ENERGY) == ERR_NOT_IN_RANGE) {
                        creep.moveTo(usedContainer);
                    }
                    else{
                        creep.memory.working = true;
                    }
        }
       
        else if (source) {
            if (creep.harvest(source) == ERR_NOT_IN_RANGE) {
                creep.moveTo(source);
            }
        }
        else{
            let spentSources = creep.room.find(FIND_SOURCES).filter(s => s.energy === 0 && s.ticksToRegeneration !== undefined);
            if (spentSources.length > 0) {
                spentSources.sort((a, b) => a.ticksToRegeneration - b.ticksToRegeneration);
                creep.moveTo(spentSources[0]);
            }
        }
        
   
        


     
    }
};