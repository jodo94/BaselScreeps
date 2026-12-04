var harvesting = require('harvest.builder');
var constructionManagement = require('tick.constructionManagement');
var SMAWTH = require('SMAWTH');
module.exports = {
    repair: function(creep, roomName){
                        let epoch = Memory.rooms[roomName].Epoch || 0;
                        let lowDefense = creep.pos.findClosestByRange(FIND_STRUCTURES, {
                            filter: (s) => (s.structureType === STRUCTURE_RAMPART || s.structureType === STRUCTURE_WALL) && s.hits < 1000* epoch && s.hits < s.hitsMax
                        });
                        if (creep.repair(lowDefense) == ERR_NOT_IN_RANGE) {
                            creep.moveTo(lowDefense);
                        }
    },
    run: function(creep, roomName) {
            let source = creep.pos.findClosestByPath(FIND_SOURCES_ACTIVE);
            const hasLinks  = Memory.rooms[roomName].hasLinks || 0;
            let siteState = constructionManagement.get(roomName);
        // ===================================================================================
        // =============== --- Step 0: The Boosting Override --- =============================
        // ===================================================================================
        if (creep.spawning) return;
         if ( !creep.memory.boosted) {
            const targetBoost = RESOURCE_CATALYZED_LEMERGIUM_ACID;
            let boostLab = creep.room.find(FIND_MY_STRUCTURES, {
                filter: (s) => s.structureType === STRUCTURE_LAB &&
                               s.store[targetBoost] >= 30 &&
                               s.store[RESOURCE_ENERGY] >= 20
            })[0];

            if (boostLab) {
                creep.say('💉 Boost');
                let result = boostLab.boostCreep(creep);
                
                if (result === ERR_NOT_IN_RANGE) {
                    creep.moveTo(boostLab, {visualizePathStyle: {stroke: '#ff00ff'}});
                } else {
                    creep.memory.boosted = true; // Mark as done whether it succeeds or fails
                }
                return; // Stop the script here so it focuses entirely on boosting
            } else {
                // If no lab has the compound, flag it as boosted to skip this check in the future
                creep.memory.boosted = true;
            }
        } 

        // ===================================================================================
        // =============== --- Step 1: Normal Role Logic Starts Here --- =====================
        // ===================================================================================

    
            else if (creep.memory.working == true && creep.store.getUsedCapacity(RESOURCE_ENERGY) < 1) {
                creep.memory.working = false;
            }
            else if (creep.memory.working == false && creep.store.getFreeCapacity(RESOURCE_ENERGY) < 1) {
                creep.memory.working = true;
            }
            if (siteState == 0) {
                if (SMAWTH.isMaxed(roomName)){
                    let upgraderExists = creep.room.find(FIND_MY_CREEPS, {
                        filter: (c) => c.memory.role === 'upgrader'
                    }).length > 0;
                    
                    if (!upgraderExists) {
                        creep.memory.role = 'upgrader';
                    }else { creep.memory.role = 'harvester';}
                }else{
                    this.repair(creep,roomName);

                }
            }
    
            if (creep.memory.working == true && siteState != 0) {
                var constructionSite = creep.pos.findClosestByRange(FIND_CONSTRUCTION_SITES);
                if (constructionSite) {
                    if (creep.build(constructionSite) == ERR_NOT_IN_RANGE) {
                        creep.moveTo(constructionSite);
                    }
                } else {
                        this.repair(creep,roomName);
                      
                        
                }        
            }
            else if (creep.memory.working == false){
                harvesting.run(creep, roomName, source);
            }
        
    }
};