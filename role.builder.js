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

/**
 * Finds the wall or rampart in the room with the lowest current hits below hitsMax.
 * @param {Room} room
 * @returns {StructureWall|StructureRampart|null}
 */
function findLowestDefense(room) {
    if (!room) {
        return null;
    }

    const defenses = room.find(FIND_STRUCTURES, {
        filter: (s) =>
            (s.structureType === STRUCTURE_RAMPART || s.structureType === STRUCTURE_WALL) &&
            s.hits < s.hitsMax
    });

    let lowestDefense = null;
    let minHits = Infinity;

    for (let i = 0; i < defenses.length; i++) {
        const d = defenses[i];
        if (d.hits < minHits) {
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
    const labs = room.find(FIND_MY_STRUCTURES, {
        filter: (s) =>
            s.structureType === STRUCTURE_LAB &&
            s.store.getUsedCapacity(BOOST_COMPOUND) >= MIN_BOOST_COMPOUND &&
            s.store.getUsedCapacity(RESOURCE_ENERGY) >= MIN_BOOST_ENERGY
    });

    return labs.length > 0 ? labs[0] : null;
}

/**
 * Checks whether any owned creep in the room currently has the 'upgrader' role.
 * @param {Room} room
 * @returns {boolean}
 */
function roomHasUpgrader(room) {
    const creeps = room.find(FIND_MY_CREEPS);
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

            const constructionSite = creep.pos.findClosestByRange(FIND_CONSTRUCTION_SITES);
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