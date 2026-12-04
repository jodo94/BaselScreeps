const harvesting = require('harvest.upgrader');
const resolutionManagement = require('tick.resolutionManagement');

// Heap cache for room Lab IDs to avoid FIND_MY_STRUCTURES scans on unboosted creeps
if (!global.roomLabs) global.roomLabs = {};

module.exports = {
    run: function(creep, roomName) {
        if (creep.spawning) return;

        const moveOpts = resolutionManagement.getMoveOpts();
        const mem = creep.memory;

        // ===================================================================================
        // =============== --- Step 0: The Boosting Override --- =============================
        // ===================================================================================
        if (!mem.boosted) {
            const rName = roomName || creep.room.name;
            let labIds = global.roomLabs[rName];

            // Populate or refresh lab ID cache in heap if missing
            if (!labIds) {
                const labs = creep.room.find(FIND_MY_STRUCTURES, {
                    filter: (s) => s.structureType === STRUCTURE_LAB
                });
                labIds = new Array(labs.length);
                for (let i = 0; i < labs.length; i++) {
                    labIds[i] = labs[i].id;
                }
                global.roomLabs[rName] = labIds;
            }

            let boostLab = null;
            for (let i = 0; i < labIds.length; i++) {
                const lab = Game.getObjectById(labIds[i]);
                if (!lab) {
                    // Structure destroyed; invalidate cache for next tick
                    delete global.roomLabs[rName];
                    continue;
                }
                if (lab.store[RESOURCE_CATALYZED_GHODIUM_ACID] >= 30 && lab.store[RESOURCE_ENERGY] >= 20) {
                    boostLab = lab;
                    break;
                }
            }

            if (boostLab) {
                creep.say('💉 Boost');
                if (boostLab.boostCreep(creep) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(boostLab, moveOpts);
                } else {
                    mem.boosted = true;
                }
                return; // Focus entirely on boosting while a lab is ready
            } else {
                // No lab ready; mark boosted and immediately continue to normal logic this tick
                mem.boosted = true;
            }
        }

        // ===================================================================================
        // =============== --- Step 1: Normal Role Logic Starts Here --- =====================
        // ===================================================================================
        let isWorking = Boolean(mem.working);

        if (isWorking && creep.store[RESOURCE_ENERGY] === 0) {
            isWorking = false;
            mem.working = false;
        } else if (!isWorking && creep.store.getFreeCapacity(RESOURCE_ENERGY) === 0) {
            isWorking = true;
            mem.working = true;
        } else if (mem.working === undefined) {
            mem.working = false;
        }

        if (isWorking) {
            const controller = creep.room.controller;
            if (creep.upgradeController(controller) === ERR_NOT_IN_RANGE) {
                creep.moveTo(controller, moveOpts);
            }
        } else {
            harvesting.run(creep, roomName, moveOpts);
        }
    }
};