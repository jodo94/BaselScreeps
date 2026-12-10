const terminalManagement = require('tick.terminalEnergyManagement');
const repairManagement = require('tick.repairManagement');
const nukerManagement = require('tick.NukerManagement');
const nukerEnergyManagement = require('tick.NukerEnergyManagement');
const factoryManagement = require('tick.factoryManagement');
const resolutionManagement = require('tick.resolutionManagement');

const MIN_FACTORY_BATTERY_FREE_CAP = 800;
const HIGH_REPAIR_THRESHOLD = 5;
const HIGH_DEFENSE_THRESHOLD = 5;

function getMoveOpts(strokeColor) {
    const opts = resolutionManagement.getMoveOpts();
    if (strokeColor) {
        opts.visualizePathStyle = { stroke: strokeColor };
    }
    return opts;
}

function findLowestEnergyTower(room) {
    const towers = room.find(FIND_MY_STRUCTURES, {
        filter: (s) => s.structureType === STRUCTURE_TOWER
    });

    let lowestTower = null;
    let lowestEnergy = Infinity;

    for (let i = 0; i < towers.length; i++) {
        const t = towers[i];
        const used = t.store.getUsedCapacity(RESOURCE_ENERGY);
        if (used < lowestEnergy) {
            lowestEnergy = used;
            lowestTower = t;
        }
    }

    return lowestTower;
}

function labCanAcceptXGHO2(lab) {
    if (lab.store.getFreeCapacity(RESOURCE_CATALYZED_GHODIUM_ACID) <= 0) {
        return false;
    }
    if (lab.store.getUsedCapacity(RESOURCE_CATALYZED_GHODIUM_ACID) > 0) {
        return true;
    }
    for (const res in lab.store) {
        if (res !== RESOURCE_ENERGY && lab.store[res] > 0) {
            return false;
        }
    }
    return true;
}

function deliverOrMove(creep, target, resourceType, strokeColor) {
    if (!target) {
        return false;
    }
    if (creep.transfer(target, resourceType) === ERR_NOT_IN_RANGE) {
        creep.moveTo(target, getMoveOpts(strokeColor));
    }
    return true;
}

module.exports = {
    /**
     * @param {Creep} creep The creep object to run the logic for.
     * @param {string} roomName
     * @param {number|string} storageState
     */
    work: function(creep, roomName, storageState) {
        if (!creep || !creep.room || !creep.memory || !roomName) {
            return;
        }

        const roomMemory = Memory.rooms && Memory.rooms[roomName];
        if (!roomMemory) {
            return;
        }

        const defenseMode = roomMemory.defenseMode || 0;
        const spawnState = roomMemory.spawnState;
        const towerState = roomMemory.towerState;
        const siteState = roomMemory.siteState;
        const repairState = repairManagement.get(roomName);
        const hasLinks = roomMemory.hasLinks || 0;

        const terminal = creep.room.terminal;
        const storage = creep.room.storage;

        const unwantedResources = [];
        for (const res in creep.store) {
            if (
                creep.store[res] > 0 &&
                res !== RESOURCE_ENERGY &&
                res !== RESOURCE_GHODIUM &&
                res !== RESOURCE_BATTERY &&
                res !== RESOURCE_CATALYZED_GHODIUM_ACID
            ) {
                unwantedResources.push(res);
            }
        }

        // 1. Dump Unwanted Resources
        if (unwantedResources.length > 0 && terminal) {
            creep.say('🗑️ DUMP');
            deliverOrMove(creep, terminal, unwantedResources[0], '#ff0000');
            return;
        }

        // 2. Battery Delivery (Factory or Terminal)
        if (creep.store.getUsedCapacity(RESOURCE_BATTERY) > 0) {
            const factoryState = factoryManagement.get(roomName);
            if (factoryState === 1 || factoryState === 3) {
                const factories = creep.room.find(FIND_MY_STRUCTURES, {
                    filter: (s) =>
                        s.structureType === STRUCTURE_FACTORY &&
                        s.store.getFreeCapacity(RESOURCE_BATTERY) >= MIN_FACTORY_BATTERY_FREE_CAP
                });
                const factory = factories.length > 0 ? factories[0] : null;
                if (!factory) {
                    factoryManagement.tick(roomName);
                } else {
                    deliverOrMove(creep, factory, RESOURCE_BATTERY, '#ffffff');
                }
            } else if (terminal) {
                deliverOrMove(creep, terminal, RESOURCE_BATTERY, '#ffffff');
            }
            return;
        }

        // 3. Ghodium Delivery (Nuker or Terminal)
        if (creep.store.getUsedCapacity(RESOURCE_GHODIUM) > 0) {
            creep.say('☢️ GHO');
            if (nukerManagement.get(roomName) === 1) {
                const nukers = creep.room.find(FIND_MY_STRUCTURES, {
                    filter: (s) =>
                        s.structureType === STRUCTURE_NUKER &&
                        s.store.getFreeCapacity(RESOURCE_GHODIUM) > 0
                });
                const nukerGhodium = nukers.length > 0 ? nukers[0] : null;
                if (!nukerGhodium) {
                    nukerManagement.tick(roomName);
                } else {
                    deliverOrMove(creep, nukerGhodium, RESOURCE_GHODIUM, '#ffffff');
                }
            } else if (terminal) {
                deliverOrMove(creep, terminal, RESOURCE_GHODIUM, '#ffffff');
            }
            return;
        }

        // 4. Catalyzed Ghodium Acid Delivery (Labs or Terminal)
        if (creep.store.getUsedCapacity(RESOURCE_CATALYZED_GHODIUM_ACID) > 0) {
            creep.say('🧪 catgoac');
            const targetLab = creep.pos.findClosestByRange(FIND_STRUCTURES, {
                filter: (s) => s.structureType === STRUCTURE_LAB && labCanAcceptXGHO2(s)
            });
            if (targetLab) {
                deliverOrMove(creep, targetLab, RESOURCE_CATALYZED_GHODIUM_ACID, '#00ffff');
            } else if (terminal) {
                deliverOrMove(creep, terminal, RESOURCE_CATALYZED_GHODIUM_ACID, '#00ffff');
            }
            return;
        }

        // 5. Energy Delivery Chain
        if (creep.store.getUsedCapacity(RESOURCE_ENERGY) <= 0) {
            return;
        }

        // 5a. Spawns & Extensions
        if (spawnState === 1) {
            const lowEnergyStructure = creep.pos.findClosestByRange(FIND_MY_STRUCTURES, {
                filter: (s) =>
                    (s.structureType === STRUCTURE_SPAWN || s.structureType === STRUCTURE_EXTENSION) &&
                    s.energy < s.energyCapacity
            });

            if (!lowEnergyStructure) {
                roomMemory.spawnState = 0;
            } else {
                deliverOrMove(creep, lowEnergyStructure, RESOURCE_ENERGY);
                return;
            }
        }

        // 5b. Labs Needing Energy
        const labNeedingEnergy = creep.pos.findClosestByRange(FIND_MY_STRUCTURES, {
            filter: (s) =>
                s.structureType === STRUCTURE_LAB &&
                s.store.getFreeCapacity(RESOURCE_ENERGY) > 0
        });
        if (labNeedingEnergy) {
            creep.say('🧪');
            deliverOrMove(creep, labNeedingEnergy, RESOURCE_ENERGY, '#00ffff');
            return;
        }

        // 5c & 5e. Towers (Urgent vs. Standard)
        if (towerState === 1) {
            const lowEnergyTower = findLowestEnergyTower(creep.room);
            if (!lowEnergyTower || lowEnergyTower.store.getFreeCapacity(RESOURCE_ENERGY) === 0) {
                roomMemory.towerState = 0;
            } else if (repairState > HIGH_REPAIR_THRESHOLD || defenseMode > HIGH_DEFENSE_THRESHOLD) {
                deliverOrMove(creep, lowEnergyTower, RESOURCE_ENERGY, '#00ff00');
                return;
            }
        }

        // 5d. Nuker Energy
        if (nukerEnergyManagement.get(roomName) === 1) {
            const nukers = creep.room.find(FIND_MY_STRUCTURES, {
                filter: (s) =>
                    s.structureType === STRUCTURE_NUKER &&
                    s.store.getFreeCapacity(RESOURCE_ENERGY) > 0
            });
            const nukerEnergy = nukers.length > 0 ? nukers[0] : null;
            if (!nukerEnergy) {
                nukerEnergyManagement.tick(roomName);
            } else {
                deliverOrMove(creep, nukerEnergy, RESOURCE_ENERGY, '#ffffff');
                return;
            }
        }

        // 5e. Standard Towers (when not already handled as urgent)
        if (towerState === 1) {
            const lowEnergyTower = findLowestEnergyTower(creep.room);
            if (!lowEnergyTower || lowEnergyTower.store.getFreeCapacity(RESOURCE_ENERGY) === 0) {
                roomMemory.towerState = 0;
            } else {
                deliverOrMove(creep, lowEnergyTower, RESOURCE_ENERGY, '#00ff00');
                return;
            }
        }

        // 5f. Terminal Energy
        if (terminalManagement.get(roomName) >= 2 && terminal) {
            deliverOrMove(creep, terminal, RESOURCE_ENERGY, '#ffaa00');
            return;
        }

        // 5g. Construction Sites (Pre-Link Rooms)
        if (siteState === 1 && hasLinks === 0) {
            creep.say('👷');
            const constructionSite = creep.pos.findClosestByRange(FIND_CONSTRUCTION_SITES);
            if (constructionSite && creep.build(constructionSite) === ERR_NOT_IN_RANGE) {
                creep.moveTo(constructionSite, getMoveOpts());
            }
            return;
        }

        // 5h. Storage
        if (storage && (storageState === 1 || storage.store.getFreeCapacity(RESOURCE_ENERGY) > 1)) {
            creep.say('🏦');
            deliverOrMove(creep, storage, RESOURCE_ENERGY);
            return;
        }

        // 5i. Fallback Defense Repair
        const epoch = Memory.Era || 1;
        const lowDefense = creep.pos.findClosestByRange(FIND_STRUCTURES, {
            filter: (s) =>
                (s.structureType === STRUCTURE_RAMPART || s.structureType === STRUCTURE_WALL) &&
                s.hits < epoch * 10000
        });
        if (lowDefense && creep.repair(lowDefense) === ERR_NOT_IN_RANGE) {
            creep.moveTo(lowDefense, getMoveOpts());
        }
    }
};