/**
 * Module: role.builder
 * Description: Boost-Aware Builder and Dedicated Lowest-Defense Fortification Loop.
 */

const harvesting = require('harvest.builder');
const constructionManagement = require('tick.constructionManagement');
const SMAWTH = require('SMAWTH');

const BOOST_COMPOUND = RESOURCE_CATALYZED_LEMERGIUM_ACID;
const MIN_BOOST_COMPOUND = 30;
const MIN_BOOST_ENERGY = 20;

function getRoomTickCache(room) {
    if (!room) return null;
    if (!global.roomCache) {
        global.roomCache = {};
    }
    const now = Game.time;
    const existing = global.roomCache[room.name];
    if (existing && existing.tick === now) {
        return existing;
    }
    const fresh = { tick: now };
    global.roomCache[room.name] = fresh;
    return fresh;
}

function getCachedStructures(room) {
    const cache = getRoomTickCache(room);
    if (!cache) return room.find(FIND_STRUCTURES);
    if (!cache.structures) {
        cache.structures = room.find(FIND_STRUCTURES);
    }
    return cache.structures;
}

function getCachedMyStructures(room) {
    const cache = getRoomTickCache(room);
    if (!cache) return room.find(FIND_MY_STRUCTURES);
    if (!cache.myStructures) {
        cache.myStructures = room.find(FIND_MY_STRUCTURES);
    }
    return cache.myStructures;
}

function getCachedMyCreeps(room) {
    const cache = getRoomTickCache(room);
    if (!cache) return room.find(FIND_MY_CREEPS);
    if (!cache.myCreeps) {
        cache.myCreeps = room.find(FIND_MY_CREEPS);
    }
    return cache.myCreeps;
}

function getCachedConstructionSites(room) {
    const cache = getRoomTickCache(room);
    if (!cache) return room.find(FIND_CONSTRUCTION_SITES);
    if (!cache.constructionSites) {
        cache.constructionSites = room.find(FIND_CONSTRUCTION_SITES);
    }
    return cache.constructionSites;
}

function findClosestInList(pos, list) {
    if (!pos || !Array.isArray(list) || list.length === 0) return null;
    let best = null;
    let bestRange = Infinity;
    for (let i = 0; i < list.length; i++) {
        const item = list[i];
        if (!item || !item.pos) continue;
        const range = pos.getRangeTo(item.pos);
        if (range < bestRange) {
            bestRange = range;
            best = item;
        }
    }
    return best;
}

/**
 * Finds the wall or rampart in the room with the lowest current hits below hitsMax.
 * @param {Room} room
 * @returns {StructureWall|StructureRampart|null}
 */
function findLowestDefense(room) {
    if (!room) {
        return null;
    }

    const structures = getCachedStructures(room);
    let lowestDefense = null;
    let minHits = Infinity;

    for (let i = 0; i < structures.length; i++) {
        const d = structures[i];
        if (
            (d.structureType === STRUCTURE_RAMPART || d.structureType === STRUCTURE_WALL) &&
            d.hits < d.hitsMax &&
            d.hits < minHits
        ) {
            minHits = d.hits;
            lowestDefense = d;
        }
    }

    return lowestDefense;
}

/**
 * Finds a lab with enough compound and energy to boost a builder.
 * @param {Room} room
 * @returns {StructureLab|null}
 */
function findBoostLab(room) {
    const myStructures = getCachedMyStructures(room);
    for (let i = 0; i < myStructures.length; i++) {
        const s = myStructures[i];
        if (
            s.structureType === STRUCTURE_LAB &&
            s.store.getUsedCapacity(BOOST_COMPOUND) >= MIN_BOOST_COMPOUND &&
            s.store.getUsedCapacity(RESOURCE_ENERGY) >= MIN_BOOST_ENERGY
        ) {
            return s;
        }
    }
    return null;
}

/**
 * Checks whether any owned creep in the room currently has the 'upgrader' role.
 * @param {Room} room
 * @returns {boolean}
 */
function roomHasUpgrader(room) {
    const creeps = getCachedMyCreeps(room);
    for (let i = 0; i < creeps.length; i++) {
        if (creeps[i].memory && creeps[i].memory.role === 'upgrader') {
            return true;
        }
    }
    return false;
}

module.exports = {
    repair: function(creep, roomName) {
        if (!creep || !creep.room || !creep.memory) {
            return;
        }

        let target = creep.memory.assignedDefenseId
            ? Game.getObjectById(creep.memory.assignedDefenseId)
            : null;

        if (!target || target.hits >= target.hitsMax) {
            target = findLowestDefense(creep.room);
            creep.memory.assignedDefenseId = target ? target.id : null;
        }

        if (!target) {
            return;
        }

        if (creep.repair(target) === ERR_NOT_IN_RANGE) {
            creep.moveTo(target);
        }
    },

    run: function(creep, roomName) {
        if (!creep || !creep.room || !roomName || !creep.memory) {
            return;
        }

        if (creep.spawning) {
            return;
        }

        // 0. Boosting Override
        if (!creep.memory.boosted) {
            const boostLab = findBoostLab(creep.room);
            if (boostLab) {
                creep.say('💉 Boost');
                const result = boostLab.boostCreep(creep);
                if (result === ERR_NOT_IN_RANGE) {
                    creep.moveTo(boostLab, { visualizePathStyle: { stroke: '#ff00ff' } });
                } else {
                    creep.memory.boosted = true;
                }
                return;
            }
            creep.memory.boosted = true;
        }

        // 1. Working State Transitions
        if (creep.memory.working === true && creep.store.getUsedCapacity(RESOURCE_ENERGY) < 1) {
            creep.memory.working = false;
            creep.memory.assignedDefenseId = null;
        } else if (creep.memory.working === false && creep.store.getFreeCapacity(RESOURCE_ENERGY) < 1) {
            creep.memory.working = true;
        }

        // 2. Active Work or Energy Acquisition
        if (creep.memory.working === true) {
            const siteState = constructionManagement.get(roomName);

            if (siteState === 0) {
                if (SMAWTH.isMaxed(roomName)) {
                    creep.memory.role = roomHasUpgrader(creep.room) ? 'harvester' : 'upgrader';
                } else {
                    this.repair(creep, roomName);
                }
                return;
            }

            const sites = getCachedConstructionSites(creep.room);
            const constructionSite = findClosestInList(creep.pos, sites);
            if (constructionSite) {
                if (creep.build(constructionSite) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(constructionSite);
                }
            } else {
                this.repair(creep, roomName);
            }
        } else {
            const source = creep.pos.findClosestByPath(FIND_SOURCES_ACTIVE);
            harvesting.run(creep, roomName, source);
        }
    }
};