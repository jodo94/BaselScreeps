/*
 * Refactored for flat predictive branching and CPU Optimization.
 * Logic flows from "Full/Working" -> "Special Actions" -> "Withdrawal" -> "Fallback".
 */
var constructionManagement = require('tick.constructionManagement');
const SMADS = require('SMADS');
var storageEnergyManagement = require('tick.storageEnergyManagement');
var terminalManagement = require('tick.terminalEnergyManagement');

// 1. Create a quick helper to format the moveTo options (Flag avoidance removed)
const getMoveOpts = (hexColor) => {
    let opts = {}; 
    if (hexColor) {
        opts.visualizePathStyle = { stroke: hexColor };
    }
    return opts;
};

module.exports = {
    run: function(creep, roomName, source) {
        const siteState = constructionManagement.get(roomName);
        const storageState = Memory.rooms[roomName].storageState;
        const spawnState = Memory.rooms[roomName].spawnState;
        const repairState = Memory.rooms[roomName].repairState;
        
        const isEmpty = creep.store.getUsedCapacity(RESOURCE_ENERGY) === 0;
        
        // NATIVE OPTIMIZATION: Use built-in references instead of FIND_MY_STRUCTURES
        const storage = creep.room.storage;
        const terminal = creep.room.terminal;

        let usedContainer = creep.pos.findClosestByRange(FIND_STRUCTURES, {
            filter: (s) => (
                (s.structureType === STRUCTURE_LINK || s.structureType === STRUCTURE_CONTAINER || s.structureType === STRUCTURE_STORAGE)
                && s.store.getUsedCapacity(RESOURCE_ENERGY) > 0
            )
        });

        if (usedContainer) {
            if (creep.withdraw(usedContainer, RESOURCE_ENERGY) == ERR_NOT_IN_RANGE) {
                creep.moveTo(usedContainer, getMoveOpts());
            }
        }
        
        // 2. Primary Action: Harvest 
        else if (source) {
            if (creep.harvest(source) == ERR_NOT_IN_RANGE) {
                creep.moveTo(source, getMoveOpts('#ffff00'));
            }
        }

        // NOTE: The entire Link Management block was deleted here. 
        // logic.room.js already handles readyLink.transferEnergy(), so having 
        // the creep do it was wasting CPU and skipping the creep's actual turn!

        else if (terminalManagement.get(roomName) == 1 && terminal && terminal.store[RESOURCE_ENERGY] > 0) {
            if (creep.withdraw(terminal, RESOURCE_ENERGY) == ERR_NOT_IN_RANGE) {
                creep.moveTo(terminal, getMoveOpts('#ffaa00'));
            }
        }
        
        // 6. Fallback: Move to regenerating sources if empty and no energy found
        else if (isEmpty) {
            let spentSources = creep.room.find(FIND_SOURCES).filter(s => s.energy === 0 && s.ticksToRegeneration !== undefined);
            if (spentSources.length > 0) {
                spentSources.sort((a, b) => a.ticksToRegeneration - b.ticksToRegeneration);
                creep.moveTo(spentSources[0], getMoveOpts());
            }
        }
        else { 
            creep.memory.working = true;
        }
    }
};