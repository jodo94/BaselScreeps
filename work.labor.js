var terminalManagement = require('tick.terminalEnergyManagement');
var constructionManagement = require('tick.constructionManagement');
const SMADS = require('SMADS');
var repairManagement = require('tick.repairManagement');
var storageEnergyManagement = require('tick.storageEnergyManagement');
var SMAWTH = require('SMAWTH');
const resolutionManagement = require('tick.resolutionManagement');

const MOVE_OPTS = resolutionManagement.getMoveOpts();

module.exports = {
    work: function(creep, roomName, source) {
        const epoch = Memory.rooms[roomName].Epoch || 0;
        const defenseMode = Memory.rooms[roomName].defenseMode;
        const spawnState = Memory.rooms[roomName].spawnState;
        const towerState = Memory.rooms[roomName].towerState;
        const storageState = storageEnergyManagement.get(roomName);
        const siteState = constructionManagement.get(roomName);
        const repairState = repairManagement.get(roomName);
        const currentRCL = Memory.rooms[roomName].currentRCL;
        let terminalState = terminalManagement.get(roomName);
        let SMAWTHDeltaEra = SMAWTH.DeltaEra(roomName);
        let container = creep.pos.findClosestByRange(FIND_STRUCTURES, {
                filter: (s) => s.structureType === STRUCTURE_CONTAINER && s.store.getFreeCapacity(RESOURCE_ENERGY) > 0
            });
        // 1. Links (RCL > 4)
        if (currentRCL > 4) {
            let mt_links = creep.pos.findClosestByRange(FIND_MY_STRUCTURES, {
                filter: (s) => s.structureType === STRUCTURE_LINK &&
                               s.store.getFreeCapacity(RESOURCE_ENERGY) > 0 &&
                               s.pos.getRangeTo(creep.room.controller) > 4 &&
                               creep.pos.inRangeTo(s, 5)
            });
            if (mt_links) {
                if (creep.transfer(mt_links, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(mt_links, MOVE_OPTS);
                }
                return;
            }
        }

        // 2. Containers (Only evaluated if an active source exists)
        if (source && container) {
                if (creep.transfer(container, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                    creep.say('📦');
                    creep.moveTo(container, MOVE_OPTS);
                }
           
        }

        // 3. Spawns & Extensions
        else if (spawnState == 1) {
            let lowEnergyStructure = creep.pos.findClosestByRange(FIND_MY_STRUCTURES, {
                filter: (s) => (s.structureType === STRUCTURE_SPAWN || s.structureType === STRUCTURE_EXTENSION) && s.energy < s.energyCapacity
            });
            if (!lowEnergyStructure) {
                Memory.rooms[roomName].spawnState = 0;
            } else if (creep.transfer(lowEnergyStructure, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                creep.moveTo(lowEnergyStructure, MOVE_OPTS);
            }
        }
        // 4. Construction Sites
        else if (siteState != 0) {
            var constructionSite = creep.pos.findClosestByRange(FIND_CONSTRUCTION_SITES);
            if (constructionSite) {
                if (creep.build(constructionSite) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(constructionSite, MOVE_OPTS);
                }
            } else {
                constructionManagement.tick(roomName);
            }
        }
        // 5. Towers
        else if (towerState != 0) {
            const towers = creep.room.find(FIND_MY_STRUCTURES, { filter: { structureType: STRUCTURE_TOWER } });
            const lowEnergyTower = towers.reduce((lowest, tower) => (!lowest || tower.energy < lowest.energy) ? tower : lowest, null);

            if (!lowEnergyTower) {
                Memory.rooms[roomName].towerState = 0;
            } else if (creep.transfer(lowEnergyTower, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                creep.moveTo(lowEnergyTower, MOVE_OPTS);
            }
        }
        // 6. Low Ramparts / Walls (Lazy-evaluated)
        else if (defenseMode == 0 && repairState < 2 && siteState == 0 && SMAWTHDeltaEra > 4000000) {
            let lowRampart = creep.pos.findClosestByRange(FIND_STRUCTURES, {
                filter: (s) => (s.structureType === STRUCTURE_RAMPART || s.structureType === STRUCTURE_WALL) && s.hits < 500 * epoch && s.hits < s.hitsMax
            });
            if (lowRampart) {
                creep.say('GM');
                if (creep.repair(lowRampart) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(lowRampart, MOVE_OPTS);
                }
                return;
            }
        }
        // 7. Infrastructure Repair (40-tick target lock)
        else if (repairState > 1 && defenseMode < 1) {
            creep.say('🔧');
            let target = Game.getObjectById(creep.memory.repairTargetId);

            if (target && creep.memory.repairTimer > 0 && target.hits < target.hitsMax) {
                creep.memory.repairTimer--;
            } else {
                let targets = creep.room.find(FIND_STRUCTURES, {
                    filter: (s) => (s.structureType == STRUCTURE_ROAD || s.structureType == STRUCTURE_CONTAINER) && s.hits < s.hitsMax
                });
                if (targets.length > 0) {
                    targets.sort((a, b) => (a.hits / a.hitsMax) - (b.hits / b.hitsMax));
                    target = targets[0];
                    creep.memory.repairTargetId = target.id;
                    creep.memory.repairTimer = 40;
                } else {
                    repairManagement.tick(roomName);
                    delete creep.memory.repairTargetId;
                    creep.memory.repairTimer = 0;
                }
            }
            if (target && creep.repair(target) === ERR_NOT_IN_RANGE) {
                creep.moveTo(target, MOVE_OPTS);
            }
        }
        // 8. Terminal
        else if (terminalState >= 2) {
            let terminal = creep.room.terminal;
            if (terminal && creep.transfer(terminal, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                creep.moveTo(terminal, MOVE_OPTS);
            }
        }
        // 9. RCL 8 Wall/Rampart Maintenance (Lazy-evaluated)
        else if (currentRCL === 8) {
            let lowDefense = creep.pos.findClosestByRange(FIND_STRUCTURES, {
                filter: (s) => (s.structureType === STRUCTURE_RAMPART || s.structureType === STRUCTURE_WALL) && s.hits < 2000 * epoch && s.hits < s.hitsMax
            });
            if (lowDefense) {
                creep.say('GN');
                if (creep.repair(lowDefense) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(lowDefense, MOVE_OPTS);
                }
                return;
            }
        }
        // 10. Storage / Pre-positioning for Source Regeneration
        else if (storageState == 1) {
            let spentSources = creep.room.find(FIND_SOURCES).filter(s => s.energy === 0 && s.ticksToRegeneration !== undefined && s.pos.getRangeTo(creep.room.controller) > 2);
            if (spentSources.length > 0) {
                spentSources.sort((a, b) => a.ticksToRegeneration - b.ticksToRegeneration);
                let nextSource = spentSources[0];
                if (nextSource.ticksToRegeneration > SMADS.get(roomName)) {
                    if (creep.upgradeController(creep.room.controller) === ERR_NOT_IN_RANGE) {
                        creep.moveTo(creep.room.controller, MOVE_OPTS);
                    }
                } else {
                    creep.moveTo(nextSource, MOVE_OPTS);
                }
            }
        }
        // 11. Default Controller Upgrade
        else if (creep.room.controller && creep.room.controller.level < 8 && creep.upgradeController(creep.room.controller) === ERR_NOT_IN_RANGE) {
            creep.moveTo(creep.room.controller, MOVE_OPTS);
        }
    }
};