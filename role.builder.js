/**
 * Module: role.builder
 * Description: Boost-Aware Builder and Dedicated Lowest-Defense Fortification Loop.
 *
 * Core Operational Strategy:
 *   1. Boosting Override (`run`):
 *      - Checks for unboosted creeps and attempts boosting with `RESOURCE_CATALYZED_LEMERGIUM_ACID`
 *        when a lab holds at least 30 compound and 20 energy; marks `creep.memory.boosted = true`
 *        once boosted or when no qualifying lab is available.
 *   2. Energy State & Site Progression:
 *      - Toggles `creep.memory.working` between `false` (harvest/acquire energy via `harvesting.run`)
 *        and `true` (spend energy) at empty/full boundaries.
 *      - When `siteState == 0`, re-roles to `upgrader` (if none exists) or `harvester` if
 *        `SMAWTH.isMaxed(roomName)` is true; otherwise runs `this.repair(creep, roomName)`.
 *      - When `siteState != 0` and `creep.memory.working == true`, builds the closest construction
 *        site or falls back to `this.repair(creep, roomName)` when no sites remain.
 *   3. Lifetime Defense Assignment (`repair`):
 *      - Selects the wall or rampart in the room with the lowest current `hits` (below `hitsMax`),
 *        persists its ID on `creep.memory.assignedDefenseId`, and repairs that exact structure for
 *        the remainder of the creep's lifespan unless it maxes out or disappears.
 */

var harvesting = require('harvest.builder');
var constructionManagement = require('tick.constructionManagement');
var SMAWTH = require('SMAWTH');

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

    if (defenses.length === 0) {
        return null;
    }

    defenses.sort((a, b) => a.hits - b.hits);
    return defenses[0];
}

module.exports = {
    repair: function(creep, roomName) {
        if (!creep || !creep.room || !creep.memory) {
            return;
        }

        let target = creep.memory.assignedDefenseId
            ? Game.getObjectById(creep.memory.assignedDefenseId)
            : null;

        // Assign the lowest-HP wall/rampart once and keep it for the creep's life.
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

        let source = creep.pos.findClosestByPath(FIND_SOURCES_ACTIVE);
        const roomMemory = Memory.rooms && Memory.rooms[roomName];
        const hasLinks = (roomMemory && roomMemory.hasLinks) || 0;
        let siteState = constructionManagement.get(roomName);

        // ===================================================================================
        // =============== --- Step 0: The Boosting Override --- =============================
        // ===================================================================================
        if (creep.spawning) return;

        if (!creep.memory.boosted) {
            const targetBoost = RESOURCE_CATALYZED_LEMERGIUM_ACID;
            let boostLab = creep.room.find(FIND_MY_STRUCTURES, {
                filter: (s) =>
                    s.structureType === STRUCTURE_LAB &&
                    s.store[targetBoost] >= 30 &&
                    s.store[RESOURCE_ENERGY] >= 20
            })[0];

            if (boostLab) {
                creep.say('💉 Boost');
                let result = boostLab.boostCreep(creep);

                if (result === ERR_NOT_IN_RANGE) {
                    creep.moveTo(boostLab, { visualizePathStyle: { stroke: '#ff00ff' } });
                } else {
                    creep.memory.boosted = true; // Mark as done whether it succeeds or fails
                }
                return; // Stop the script here so it focuses entirely on boosting
            } else {
                // If no lab has the compound, flag it as boosted to skip this check in the future
                creep.memory.boosted = true;
            }
        }

        // ===================================================================================
        // =============== --- Step 1: Normal Role Logic Starts Here --- =====================
        // ===================================================================================
        if (creep.memory.working == true && creep.store.getUsedCapacity(RESOURCE_ENERGY) < 1) {
            creep.memory.working = false;
            creep.memory.assignedDefenseId = null;
        } else if (creep.memory.working == false && creep.store.getFreeCapacity(RESOURCE_ENERGY) < 1) {
            creep.memory.working = true;
        }

        if (creep.memory.working == true && siteState == 0) {
            if (SMAWTH.isMaxed(roomName)) {
                let upgraderExists = creep.room.find(FIND_MY_CREEPS, {
                    filter: (c) => c.memory.role === 'upgrader'
                }).length > 0;

                if (!upgraderExists) {
                    creep.memory.role = 'upgrader';
                } else {
                    creep.memory.role = 'harvester';
                }
            } else {
                this.repair(creep, roomName);
            }
        }

        if (creep.memory.working == true && siteState != 0) {
            var constructionSite = creep.pos.findClosestByRange(FIND_CONSTRUCTION_SITES);
            if (constructionSite) {
                if (creep.build(constructionSite) == ERR_NOT_IN_RANGE) {
                    creep.moveTo(constructionSite);
                }
            } else {
                this.repair(creep, roomName);
            }
        } else if (creep.memory.working == false) {
            harvesting.run(creep, roomName, source);
        }
    }
};