const terminalManagement = require('tick.terminalEnergyManagement');
const constructionManagement = require('tick.constructionManagement');
const SMADS = require('SMADS');
const repairManagement = require('tick.repairManagement');
const storageEnergyManagement = require('tick.storageEnergyManagement');
const resolutionManagement = require('tick.resolutionManagement');
const towerEnergyManagement = require('tick.towerEnergyManagement');

const TOWER_FILL_RATIO_THRESHOLD = 0.9;
const REPAIR_LOCK_TICKS = 40;
const RAMPART_BASE_HITS_PER_EPOCH = 500;
const RAMPART_RCL8_HITS_PER_EPOCH = 2000;
const CONTROLLER_SAFE_SOURCE_RANGE = 2;

function sayOnce(creep, text) {
    if (!text || !creep.memory) {
        return;
    }
    if (creep.memory._lastSay !== text) {
        creep.say(text);
        creep.memory._lastSay = text;
    }
}

function findOpenContainer(creep) {
    return creep.pos.findClosestByRange(FIND_STRUCTURES, {
        filter: (s) =>
            s.structureType === STRUCTURE_CONTAINER &&
            s.store.getFreeCapacity(RESOURCE_ENERGY) > 0
    });
}

function findLowestEnergyTower(room) {
    const towers = room.find(FIND_MY_STRUCTURES, {
        filter: (s) => s.structureType === STRUCTURE_TOWER
    });

    let lowestTower = null;
    let lowestEnergy = Infinity;

    for (let i = 0; i < towers.length; i++) {
        const t = towers[i];
        const capacity = t.store.getCapacity(RESOURCE_ENERGY);
        if (!capacity) {
            continue;
        }
        const used = t.store.getUsedCapacity(RESOURCE_ENERGY);
        if (used / capacity < TOWER_FILL_RATIO_THRESHOLD && used < lowestEnergy) {
            lowestEnergy = used;
            lowestTower = t;
        }
    }

    return lowestTower;
}

function findLowestRatioRepairTarget(room) {
    const candidates = room.find(FIND_STRUCTURES, {
        filter: (s) =>
            (s.structureType === STRUCTURE_ROAD || s.structureType === STRUCTURE_CONTAINER) &&
            s.hits < s.hitsMax
    });

    let bestTarget = null;
    let lowestRatio = Infinity;

    for (let i = 0; i < candidates.length; i++) {
        const s = candidates[i];
        const ratio = s.hits / s.hitsMax;
        if (ratio < lowestRatio) {
            lowestRatio = ratio;
            bestTarget = s;
        }
    }

    return bestTarget;
}

function findSoonestRegeneratingSource(room) {
    const sources = room.find(FIND_SOURCES);
    let soonest = null;
    let minTicks = Infinity;

    for (let i = 0; i < sources.length; i++) {
        const s = sources[i];
        if (
            s.energy === 0 &&
            s.ticksToRegeneration !== undefined &&
            (!room.controller || s.pos.getRangeTo(room.controller) > CONTROLLER_SAFE_SOURCE_RANGE) &&
            s.ticksToRegeneration < minTicks
        ) {
            minTicks = s.ticksToRegeneration;
            soonest = s;
        }
    }

    return soonest;
}

function hasRoomUpgrader(room) {
    const creeps = room.find(FIND_MY_CREEPS);
    for (let i = 0; i < creeps.length; i++) {
        if (creeps[i].memory && creeps[i].memory.role === 'upgrader') {
            return true;
        }
    }
    return false;
}

module.exports = {
    work: function(creep, roomName, source) {
        if (!creep || !creep.room || !roomName || !creep.memory) {
            return;
        }

        const roomMemory = Memory.rooms && Memory.rooms[roomName];
        if (!roomMemory) {
            return;
        }

        const moveOpts = resolutionManagement.getMoveOpts();
        const epoch = roomMemory.Epoch || 0;
        const defenseMode = roomMemory.defenseMode || 0;
        const spawnState = roomMemory.spawnState;
        const currentRCL = roomMemory.currentRCL;
        const towerState = towerEnergyManagement.get(roomName);
        const storageState = storageEnergyManagement.get(roomName);
        const siteState = constructionManagement.get(roomName);
        const repairState = repairManagement.get(roomName);
        const terminalState = terminalManagement.get(roomName);

        // Stage 1: Route energy to an open link within 5 tiles that sits > 4 tiles from controller above RCL 4
        if (currentRCL > 4 && creep.room.controller) {
            const targetLink = creep.pos.findClosestByRange(FIND_MY_STRUCTURES, {
                filter: (s) =>
                    s.structureType === STRUCTURE_LINK &&
                    s.store.getFreeCapacity(RESOURCE_ENERGY) > 0 &&
                    s.pos.getRangeTo(creep.room.controller) > 4 &&
                    creep.pos.inRangeTo(s, 5)
            });

            if (targetLink) {
                if (creep.transfer(targetLink, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(targetLink, moveOpts);
                }
                return;
            }
        }

        // Stage 2: Deliver to open container when source is provided
        if (source) {
            const container = findOpenContainer(creep);
            if (container) {
                if (creep.transfer(container, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                    sayOnce(creep, '📦');
                    creep.moveTo(container, moveOpts);
                }
                return;
            }
        }

        // Stage 3: Top up spawns and extensions while spawnState === 1
        if (spawnState === 1) {
            const lowEnergyStructure = creep.pos.findClosestByRange(FIND_MY_STRUCTURES, {
                filter: (s) =>
                    (s.structureType === STRUCTURE_SPAWN || s.structureType === STRUCTURE_EXTENSION) &&
                    s.energy < s.energyCapacity
            });

            if (!lowEnergyStructure) {
                roomMemory.spawnState = 0;
            } else {
                if (creep.transfer(lowEnergyStructure, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(lowEnergyStructure, moveOpts);
                }
                return;
            }
        }

        // Stage 4: Build nearest construction site when siteState !== 0
        if (siteState !== 0) {
            const constructionSite = creep.pos.findClosestByRange(FIND_CONSTRUCTION_SITES);
            if (constructionSite) {
                if (creep.build(constructionSite) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(constructionSite, moveOpts);
                }
                return;
            }
            constructionManagement.tick(roomName);
        }

        // Stage 5: Feed lowest-energy tower below 90% fill when towerState !== 0
        if (towerState !== 0) {
            const lowEnergyTower = findLowestEnergyTower(creep.room);
            if (!lowEnergyTower) {
                towerEnergyManagement.tick(roomName);
            } else {
                if (creep.transfer(lowEnergyTower, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(lowEnergyTower, moveOpts);
                }
                return;
            }
        }

        // Stage 6: Repair lowest-ratio roads/containers with 40-tick lock when peaceful & repairState > 1
        if (repairState > 1 && defenseMode < 1) {
            sayOnce(creep, '🔧');
            let target = creep.memory.repairTargetId
                ? Game.getObjectById(creep.memory.repairTargetId)
                : null;

            if (target && creep.memory.repairTimer > 0 && target.hits < target.hitsMax) {
                creep.memory.repairTimer--;
            } else {
                target = findLowestRatioRepairTarget(creep.room);
                if (target) {
                    creep.memory.repairTargetId = target.id;
                    creep.memory.repairTimer = REPAIR_LOCK_TICKS;
                } else {
                    repairManagement.tick(roomName);
                    delete creep.memory.repairTargetId;
                    creep.memory.repairTimer = 0;
                }
            }

            if (target) {
                if (creep.repair(target) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(target, moveOpts);
                }
                return;
            }
        }

        // Stage 7: Send energy to terminal when terminalState >= 2
        if (terminalState >= 2 && creep.room.terminal) {
            if (creep.transfer(creep.room.terminal, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                creep.moveTo(creep.room.terminal, moveOpts);
            }
            return;
        }

        // Stage 8: Reinforce damaged ramparts/walls below scaled hit caps
        if ((defenseMode === 0 && repairState < 2 && siteState === 0) || currentRCL === 8) {
            const maxHitsCap = currentRCL === 8
                ? RAMPART_RCL8_HITS_PER_EPOCH * epoch
                : RAMPART_BASE_HITS_PER_EPOCH * epoch;

            const lowRampart = creep.pos.findClosestByRange(FIND_STRUCTURES, {
                filter: (s) =>
                    (s.structureType === STRUCTURE_RAMPART || s.structureType === STRUCTURE_WALL) &&
                    s.hits < maxHitsCap &&
                    s.hits < s.hitsMax
            });

            if (lowRampart) {
                sayOnce(creep, 'GM');
                if (creep.repair(lowRampart) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(lowRampart, moveOpts);
                }
                return;
            }
        }

        // Stage 9: Stage at soonest-respawning depleted source or upgrade when storageState === 1 or RCL 8
        if (storageState === 1) {
            const nextSource = findSoonestRegeneratingSource(creep.room);
            if (nextSource) {
                if (nextSource.ticksToRegeneration > SMADS.get(roomName)) {
                    if (creep.room.controller && creep.upgradeController(creep.room.controller) === ERR_NOT_IN_RANGE) {
                        creep.moveTo(creep.room.controller, moveOpts);
                    }
                } else {
                    creep.moveTo(nextSource, moveOpts);
                }
                return;
            }
        }

        // Stage 10: Fallback to upgrade controller when no owned creep in the room has role 'upgrader'
        if (creep.room.controller && (!hasRoomUpgrader(creep.room)  || currentRCL < 8)) {
            if (creep.upgradeController(creep.room.controller) === ERR_NOT_IN_RANGE) {
                creep.moveTo(creep.room.controller, moveOpts);
            }
        }
    }
};