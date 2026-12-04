var SMADS = require('SMADS.extractor');
var extract = require('harvest.extractor');
var deposit = require('work.extractor');

module.exports = {
    /**
     * @param {Creep} creep The creep object to run the logic for.
     * @param {string} roomName The name of the room.
     */
    run: function(creep, roomName) {
        
        // ===================================================================================
        // =============== --- Step 1: Cache and retrieve the mineral node --- ===============
        // ===================================================================================
        if (!creep.memory.mineralId) {
            let foundMineral = creep.pos.findClosestByRange(FIND_MINERALS);
            if (foundMineral) {
                creep.memory.mineralId = foundMineral.id;
            }
        }
        
        let mineral = Game.getObjectById(creep.memory.mineralId);

        // Fallback for edge cases where the mineral object is completely missing or lacks vision
        if (!mineral) {
            if (creep.store.getUsedCapacity() > 0) {
                deposit.work(creep, roomName, mineral);
            } else {
                creep.memory.role = 'harvester';
            }
            return;
        }

        // ===================================================================================
        // =============== --- Step 2: Manage the creep's working state ---===================
        // ===================================================================================
        
        // Logic for transitioning to deposit (working = true)
        if (creep.memory.working === false) {
            // Trigger deposit if full, dying soon, or if the mineral is empty and we hold resources
            if (creep.store.getFreeCapacity() === 0 || 
                creep.ticksToLive < 75 || 
                (mineral.mineralAmount === 0 && creep.store.getUsedCapacity() > 0)) {
                
                creep.memory.working = true;
                if (creep.memory.dfsToken == 0) {
                    creep.say('😏');
                    creep.memory.dfsToken = 1;
                }
            } 
            // Trigger role reassignment if the mineral is empty and the creep holds no resources
            else if (mineral.mineralAmount === 0 && creep.store.getUsedCapacity() === 0) {
                creep.memory.role = 'harvester';
                return;
            }
        }
        // Logic for transitioning to extraction (working = false)
        else if (creep.memory.working === true) {
            // Trigger extraction if empty and the mineral node has available yield
            if (creep.store.getUsedCapacity() === 0 && creep.ticksToLive >= 75) {
                creep.memory.working = false;
                if (creep.memory.dfsToken == 1) {
                    creep.say('😩');
                    creep.memory.dfsToken = 0;
                    SMADS.push(creep);
                }
            }
        }

        // ===================================================================================
        // ======== --- Step 3: Execute the creep's tasks based on its state ---==============
        // ===================================================================================
        
        if (creep.memory.working === true) {
            deposit.work(creep, roomName, mineral);
        } else {
            extract.run(creep, roomName, mineral);
        }
    }
};