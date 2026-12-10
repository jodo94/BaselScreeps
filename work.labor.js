var terminalManagement = require('tick.terminalEnergyManagement');
var constructionManagement = require('tick.constructionManagement');
const SMADS = require('SMADS');
var repairManagement = require('tick.repairManagement');
var storageEnergyManagement = require('tick.storageEnergyManagement');
var SMAWTH = require('SMAWTH');
const resolutionManagement = require('tick.resolutionManagement');
const towerEnergyManagement = require('tick.towerEnergyManagement');
const MOVE_OPTS = resolutionManagement.getMoveOpts();

module.exports = {
    // Runs the ordered energy-allocation and fallback action selection for `creep` in `roomName`.
    work: function(creep, roomName, source) {
        // Snapshot room memory flags and tick-level manager states for this evaluation pass.
        const epoch = Memory.rooms[roomName].Epoch || 0;
        const defenseMode = Memory.rooms[roomName].defenseMode;
        const spawnState = Memory.rooms[roomName].spawnState;
        const towerState = towerEnergyManagement.get(roomName);
        const storageState = storageEnergyManagement.get(roomName);
        const siteState = constructionManagement.get(roomName);
        const repairState = repairManagement.get(roomName);
        const currentRCL = Memory.rooms[roomName].currentRCL;
        let terminalState = terminalManagement.get(roomName);
        let SMAWTHDeltaEra = SMAWTH.DeltaEra(roomName);

        // Pre-query nearest non-full container in case the source-linked container check runs.
        let container = creep.pos.findClosestByRange(FIND_STRUCTURES, {
            filter: (s) => s.structureType === STRUCTURE_CONTAINER && s.store.getFreeCapacity(RESOURCE_ENERGY) > 0
        });

        // Stage 1: Above RCL 4, route energy to an open link within 5 tiles that sits more than 4 tiles from the controller, then exit early.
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

        // Stage 2: Deliver to container when `source` is provided; uses a standalone `if` rather than `else if` before the main chain.
        if (source && container) {
            if (creep.transfer(container, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                creep.say('📦');
                creep.moveTo(container, MOVE_OPTS);
            }
        }

        // Stage 3: Top up spawns and extensions while spawnState is 1; reset spawnState to 0 once all are full.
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

        // Stage 4: Build nearest construction site when siteState is non-zero; tick constructionManagement if no sites remain.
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

        // Stage 5: When towerState is non-zero, feed the lowest-energy tower under 90% fill, or tick towerEnergyManagement if none qualify.
        else if (towerState != 0) {
            const towers = creep.room.find(FIND_MY_STRUCTURES, {
                filter: (s) => s.structureType === STRUCTURE_TOWER && (s.store.getUsedCapacity(RESOURCE_ENERGY) / s.store.getCapacity(RESOURCE_ENERGY)) < 0.9
            });
            const lowEnergyTower = towers.reduce((lowest, tower) => (!lowest || tower.store.getUsedCapacity(RESOURCE_ENERGY) < lowest.store.getUsedCapacity(RESOURCE_ENERGY)) ? tower : lowest, null);

            if (!lowEnergyTower) {
                towerEnergyManagement.tick(roomName);
            } else if (creep.transfer(lowEnergyTower, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                creep.moveTo(lowEnergyTower, MOVE_OPTS);
            }
        }

        // Stage 6: Outside defense mode with repairState > 1, repair lowest-ratio roads/containers and lock onto the target for up to 40 ticks.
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

        // Stage 7: Send energy to the room terminal when terminalState is 2 or higher.
        else if (terminalState >= 2) {
            let terminal = creep.room.terminal;
            if (terminal && creep.transfer(terminal, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                creep.moveTo(terminal, MOVE_OPTS);
            }
        }

        // Stage 8: Reinforce damaged ramparts/walls below scaled hit caps when peaceful/idle or at RCL 8; return early if a target is acted on.
        else if ((defenseMode == 0 && repairState < 2 && siteState == 0) || currentRCL === 8) {
            let lowRampart = creep.pos.findClosestByRange(FIND_STRUCTURES, {
                filter: (s) => (s.structureType === STRUCTURE_RAMPART || s.structureType === STRUCTURE_WALL) && s.hits < 500 * epoch && s.hits < s.hitsMax
            });

            if (currentRCL === 8) {
                lowRampart = creep.pos.findClosestByRange(FIND_STRUCTURES, {
                    filter: (s) => (s.structureType === STRUCTURE_RAMPART || s.structureType === STRUCTURE_WALL) && s.hits < 2000 * epoch && s.hits < s.hitsMax
                });
            }
            if (lowRampart) {
                creep.say('GM');
                if (creep.repair(lowRampart) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(lowRampart, MOVE_OPTS);
                }
                return;
            }
        }

        // Stage 9: When storageState is 1 or room is RCL 8, stage at soonest-respawning depleted sources (outside controller range 2) or upgrade if regen exceeds SMADS.
        else if (storageState == 1 || currentRCL == 8) {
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

        // Stage 10: Default fallback to upgrade the controller while below RCL 8.
        else if (creep.room.controller && currentRCL < 8 && creep.upgradeController(creep.room.controller) === ERR_NOT_IN_RANGE) {
            creep.moveTo(creep.room.controller, MOVE_OPTS);
        }
    }
};