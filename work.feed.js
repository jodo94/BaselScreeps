const SMADS = require('SMADS');
var terminalManagement = require('tick.terminalEnergyManagement');
var repairManagement = require('tick.repairManagement');
var nukerManagement = require('tick.NukerManagement');
var nukerEnergyManagement = require('tick.NukerEnergyManagement');
var factoryManagement = require('tick.factoryManagement');
const resolutionManagement = require('tick.resolutionManagement');

const getMoveOpts = (strokeColor) => {
    const opts = resolutionManagement.getMoveOpts();
    if (strokeColor) opts.visualizePathStyle = { stroke: strokeColor };
    return opts;
};

module.exports = {
    /**
     * @param {Creep} creep The creep object to run the logic for.
     */
    work: function(creep, roomName, storageState) {
        var defenseMode = Memory.rooms[roomName].defenseMode;
        const spawnState = Memory.rooms[roomName].spawnState;
        const towerState = Memory.rooms[roomName].towerState;
        const siteState = Memory.rooms[roomName].siteState;
        const repairState = repairManagement.get(roomName);
        const hasLinks = Memory.rooms[roomName].hasLinks || 0;

        const terminal = creep.room.terminal;
        const storage = creep.room.storage;

        const unwantedResources = Object.keys(creep.store).filter(
            res =>
                res !== RESOURCE_ENERGY &&
                res !== RESOURCE_GHODIUM &&
                res !== RESOURCE_BATTERY &&
                res !== RESOURCE_CATALYZED_GHODIUM_ACID
        );

        const hasEnergy = creep.store.getUsedCapacity(RESOURCE_ENERGY) > 0;

        // 1. Dump Unwanted Resources
        if (unwantedResources.length > 0 && terminal) {
            let resourceToDump = unwantedResources[0];
            creep.say('🗑️ DUMP');
            if (creep.transfer(terminal, resourceToDump) === ERR_NOT_IN_RANGE) {
                creep.moveTo(terminal, getMoveOpts('#ff0000'));
            }
            return;
        }

        // 2. Battery Delivery (Factory or Terminal)
        if (creep.store.getUsedCapacity(RESOURCE_BATTERY) > 0) {
            let factoryState = factoryManagement.get(roomName);
            if (factoryState == 1 || factoryState == 3) {
                let factory = creep.room.find(FIND_MY_STRUCTURES, {
                    filter: (s) => s.structureType === STRUCTURE_FACTORY && s.store.getFreeCapacity(RESOURCE_BATTERY) >= 800
                })[0];
                if (!factory) {
                    factoryManagement.tick(roomName);
                } else if (creep.transfer(factory, RESOURCE_BATTERY) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(factory, getMoveOpts('#ffffff'));
                }
            } else if (terminal) {
                if (creep.transfer(terminal, RESOURCE_BATTERY) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(terminal, getMoveOpts('#ffffff'));
                }
            }
            return;
        }

        // 3. Ghodium Delivery (Nuker or Terminal)
        if (creep.store.getUsedCapacity(RESOURCE_GHODIUM) > 0) {
            creep.say('☢️ GHO');
            if (nukerManagement.get(roomName) == 1) {
                let nukerGhodium = creep.room.find(FIND_MY_STRUCTURES, {
                    filter: (s) => s.structureType === STRUCTURE_NUKER && s.store.getFreeCapacity(RESOURCE_GHODIUM) > 0
                })[0];

                if (!nukerGhodium) {
                    nukerManagement.tick(roomName);
                } else if (creep.transfer(nukerGhodium, RESOURCE_GHODIUM) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(nukerGhodium, getMoveOpts('#ffffff'));
                }
            } else if (terminal) {
                if (creep.transfer(terminal, RESOURCE_GHODIUM) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(terminal, getMoveOpts('#ffffff'));
                }
            }
            return;
        }

        // 4. Catalyzed Ghodium Acid Delivery (Labs or Terminal)
        if (creep.store.getUsedCapacity(RESOURCE_CATALYZED_GHODIUM_ACID) > 0) {
            creep.say('🧪 catgoac');
            const labsNeedingHYDRIDE = creep.room.find(FIND_STRUCTURES, {
                filter: (s) =>
                    s.structureType === STRUCTURE_LAB &&
                    (s.store.getUsedCapacity(RESOURCE_CATALYZED_GHODIUM_ACID) > 0 ||
                        Object.keys(s.store).filter(res => res !== RESOURCE_ENERGY).length === 0) &&
                    s.store.getFreeCapacity(RESOURCE_CATALYZED_GHODIUM_ACID) > 0
            });

            let targetLab = labsNeedingHYDRIDE[0];
            if (targetLab) {
                if (creep.transfer(targetLab, RESOURCE_CATALYZED_GHODIUM_ACID) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(targetLab, getMoveOpts('#00ffff'));
                }
            } else if (terminal) {
                if (creep.transfer(terminal, RESOURCE_CATALYZED_GHODIUM_ACID) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(terminal, getMoveOpts('#00ffff'));
                }
            }
            return;
        }

        // 5. Energy Delivery Chain
        if (hasEnergy) {
            // 5a. Spawns & Extensions
            if (spawnState == 1) {
                let lowEnergyStructure = creep.pos.findClosestByRange(FIND_MY_STRUCTURES, {
                    filter: (s) =>
                        (s.structureType === STRUCTURE_SPAWN || s.structureType === STRUCTURE_EXTENSION) &&
                        s.energy < s.energyCapacity
                });

                if (!lowEnergyStructure) {
                    Memory.rooms[roomName].spawnState = 0;
                } else if (creep.transfer(lowEnergyStructure, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(lowEnergyStructure, getMoveOpts());
                }
                return;
            }

            // 5b. Labs Needing Energy (Lazy-evaluated only after spawnState == 0)
            let labNeedingEnergy = creep.pos.findClosestByRange(FIND_MY_STRUCTURES, {
                filter: (s) => s.structureType === STRUCTURE_LAB && s.store.getFreeCapacity(RESOURCE_ENERGY) > 0
            });
            if (labNeedingEnergy) {
                creep.say('🧪');
                if (creep.transfer(labNeedingEnergy, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(labNeedingEnergy, getMoveOpts('#00ffff'));
                }
                return;
            }

            // 5c. Urgent Towers (High Repair / Defense Mode)
            if (towerState == 1 && (repairState > 5 || defenseMode > 5)) {
                const towers = creep.room.find(FIND_MY_STRUCTURES, { filter: { structureType: STRUCTURE_TOWER } });
                const lowEnergyTower = towers.reduce((lowest, t) => (!lowest || t.energy < lowest.energy) ? t : lowest, null);

                if (!lowEnergyTower || lowEnergyTower.store.getFreeCapacity(RESOURCE_ENERGY) === 0) {
                    Memory.rooms[roomName].towerState = 0;
                } else if (creep.transfer(lowEnergyTower, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(lowEnergyTower, getMoveOpts('#00ff00'));
                }
                return;
            }

            // 5d. Nuker Energy
            if (nukerEnergyManagement.get(roomName) == 1) {
                let nukerEnergy = creep.room.find(FIND_MY_STRUCTURES, {
                    filter: (s) => s.structureType === STRUCTURE_NUKER && s.store.getFreeCapacity(RESOURCE_ENERGY) > 0
                })[0];

                if (!nukerEnergy) {
                    nukerEnergyManagement.tick(roomName);
                } else if (creep.transfer(nukerEnergy, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(nukerEnergy, getMoveOpts('#ffffff'));
                }
                return;
            }

            // 5e. Standard Towers
            if (towerState == 1) {
                const towers = creep.room.find(FIND_MY_STRUCTURES, { filter: { structureType: STRUCTURE_TOWER } });
                const lowEnergyTower = towers.reduce((lowest, t) => (!lowest || t.energy < lowest.energy) ? t : lowest, null);

                if (!lowEnergyTower || lowEnergyTower.store.getFreeCapacity(RESOURCE_ENERGY) === 0) {
                    Memory.rooms[roomName].towerState = 0;
                } else if (creep.transfer(lowEnergyTower, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(lowEnergyTower, getMoveOpts('#00ff00'));
                }
                return;
            }

            // 5f. Terminal Energy
            if (terminalManagement.get(roomName) >= 2 && terminal) {
                if (creep.transfer(terminal, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(terminal, getMoveOpts('#ffaa00'));
                }
                return;
            }

            // 5g. Construction Sites (Pre-Link Rooms)
            if (siteState == 1 && hasLinks == 0) {
                creep.say('👷');
                var constructionSite = creep.pos.findClosestByRange(FIND_CONSTRUCTION_SITES);
                if (constructionSite && creep.build(constructionSite) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(constructionSite, getMoveOpts());
                }
                return;
            }

            // 5h. Storage (Fixed RESOURCE_ENERGY > 1 parenthesis bug)
            if (storage && (storageState == 1 || storage.store.getFreeCapacity(RESOURCE_ENERGY) > 1)) {
                if (creep.transfer(storage, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                    creep.say('🏦');
                    creep.moveTo(storage, getMoveOpts());
                }
                return;
            }

            // 5i. Fallback Defense Repair
            let lowDefense = creep.pos.findClosestByRange(FIND_STRUCTURES, {
                filter: (s) =>
                    (s.structureType === STRUCTURE_RAMPART || s.structureType === STRUCTURE_WALL) &&
                    s.hits < Memory.Era * 10000
            });
            if (lowDefense && creep.repair(lowDefense) === ERR_NOT_IN_RANGE) {
                creep.moveTo(lowDefense, getMoveOpts());
            }
        }
    }
};