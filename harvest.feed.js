/**
 * Module: harvest.feed
 * Description: Prioritized Resource Acquisition, Purge, and Staging Loop for Hauler/Feed Creeps.
 *
 * Core Operational Strategy:
 *   1. Pre-Loop State & Guard Checks:
 *      - Resets transient repair tracking fields (`repairTargetId`, `repairTimer`) on `creep.memory` and
 *        immediately sets `creep.memory.working = true` when `creep.store.getFreeCapacity() === 0`.
 *      - Validates `creep`, `creep.room`, `roomName`, and `Memory.rooms[roomName]` before reading
 *        `defenseMode`, `masterLinkId`, `terminalState`, `factoryState`, and `storageState`.
 *   2. High-Priority Purges, Specialized Resources, & Combat/Peace Rules:
 *      - Purges unwanted non-energy, non-XGHO2 (`RESOURCE_CATALYZED_GHODIUM_ACID`) resources from
 *        labs and storage.
 *      - Collects dropped Ghodium when a terminal exists, and pulls `RESOURCE_BATTERY` (`factoryState`
 *        in `{1, 3}`), `RESOURCE_GHODIUM` (`nukerManagement.get(roomName) > 0`), or
 *        `RESOURCE_CATALYZED_GHODIUM_ACID` (for labs missing/below capacity) from terminal when stocked.
 *      - Supports emergency energy withdrawal from storage (`storageState < 1 && defenseMode > 5`) and
 *        interior dropped energy pickup during peacetime (`defenseMode == 0`).
 *   3. Core Logistics, Fallback Withdrawals, & Staging:
 *      - Withdraws from `masterLink` (above 100 energy, transitioning to `working` when in range), then
 *        non-empty containers (transitioning to `working` when in range and `SMADSResult < 12`),
 *        terminal energy (`terminalState == 1`), factory energy (`> creep.store.getCapacity()`), and
 *        standard storage energy (`storageState < 1`).
 *      - Flips `creep.memory.working = true` if carrying any resource, or idles near `masterLink`
 *        (`'zzz'`) when empty and idle.
 */

var nukerManagement = require('tick.NukerManagement');
var terminalManagement = require('tick.terminalEnergyManagement');
var factoryManagement = require('tick.factoryManagement');
const resolutionManagement = require('tick.resolutionManagement');

const MASTER_LINK_MIN_ENERGY = 100;
const HIGH_DEFENSE_THRESHOLD = 5;
const SMADS_WORKING_THRESHOLD = 12;
const PURGE_EXEMPT_RESOURCES = new Set([
    RESOURCE_ENERGY,
    RESOURCE_CATALYZED_GHODIUM_ACID
]);

/**
 * Builds movement options from resolutionManagement with an optional path stroke color.
 * @param {string} [strokeColor]
 * @returns {Object}
 */
const getMoveOpts = (strokeColor) => {
    const opts = resolutionManagement.getMoveOpts();
    if (strokeColor) {
        opts.visualizePathStyle = { stroke: strokeColor };
    }
    return opts;
};

/**
 * Withdraws a resource from a target structure or moves the creep into range.
 * @param {Creep} creep
 * @param {Structure} target
 * @param {ResourceConstant} resourceType
 * @param {string} [strokeColor]
 * @returns {boolean} True if an action or movement was issued.
 */
function withdrawFromTarget(creep, target, resourceType, strokeColor) {
    if (!target || !resourceType) {
        return false;
    }
    if (creep.withdraw(target, resourceType) === ERR_NOT_IN_RANGE) {
        creep.moveTo(target, getMoveOpts(strokeColor));
    }
    return true;
}

/**
 * Picks up a dropped resource or moves the creep into range.
 * @param {Creep} creep
 * @param {Resource} target
 * @param {string} [sayText]
 * @param {string} [strokeColor]
 * @returns {boolean} True if an action or movement was issued.
 */
function pickupDropped(creep, target, sayText, strokeColor) {
    if (!target) {
        return false;
    }
    if (sayText) {
        creep.say(sayText);
    }
    if (creep.pickup(target) === ERR_NOT_IN_RANGE) {
        creep.moveTo(target, getMoveOpts(strokeColor));
    }
    return true;
}

/**
 * Finds a lab or storage containing a resource outside the purge exemption set.
 * @param {Room} room
 * @returns {{ structure: Structure, resourceType: ResourceConstant }|null}
 */
function findPurgeCandidate(room) {
    const candidates = room.find(FIND_STRUCTURES, {
        filter: (s) =>
            (s.structureType === STRUCTURE_LAB || s.structureType === STRUCTURE_STORAGE) &&
            Object.keys(s.store).some((res) => !PURGE_EXEMPT_RESOURCES.has(res))
    });

    if (candidates.length === 0) {
        return null;
    }

    const structure = candidates[0];
    const resourceType = Object.keys(structure.store).find(
        (res) => !PURGE_EXEMPT_RESOURCES.has(res)
    );

    return resourceType ? { structure, resourceType } : null;
}

/**
 * Checks whether any lab needs more RESOURCE_CATALYZED_GHODIUM_ACID.
 * @param {Room} room
 * @returns {boolean}
 */
function roomNeedsXGHO2(room) {
    const labsNeedingAcid = room.find(FIND_STRUCTURES, {
        filter: (s) =>
            s.structureType === STRUCTURE_LAB &&
            (s.store[RESOURCE_CATALYZED_GHODIUM_ACID] === 0 ||
                s.store.getFreeCapacity(RESOURCE_CATALYZED_GHODIUM_ACID) > 0)
    });
    return labsNeedingAcid.length > 0;
}

/**
 * Finds an owned factory holding more energy than the creep's total capacity.
 * @param {Room} room
 * @param {number} capacity
 * @returns {StructureFactory|null}
 */
function findEnergyRichFactory(room, capacity) {
    const factories = room.find(FIND_MY_STRUCTURES, {
        filter: (s) =>
            s.structureType === STRUCTURE_FACTORY &&
            s.store.getUsedCapacity(RESOURCE_ENERGY) > capacity
    });
    return factories.length > 0 ? factories[0] : null;
}

module.exports = {
    run: function(creep, roomName, terminal, storageState, SMADSResult) {
        if (!creep || !creep.room || !roomName) {
            return;
        }

        if (creep.memory) {
            creep.memory.repairTargetId = 0;
            creep.memory.repairTimer = 0;
        }

        const capacity = creep.store.getCapacity();

        // Top-Level Capacity Check
        if (creep.store.getFreeCapacity() === 0) {
            if (creep.memory) {
                creep.memory.working = true;
            }
            return;
        }

        const roomMemory = Memory.rooms && Memory.rooms[roomName];
        if (!roomMemory) {
            return;
        }

        const defenseMode = roomMemory.defenseMode;
        const terminalState = terminalManagement.get(roomName);
        const factoryState = factoryManagement.get(roomName);
        const storage = creep.room.storage;

        const masterLinkId = roomMemory.masterLinkId;
        const masterLink = masterLinkId ? Game.getObjectById(masterLinkId) : null;

        // 1. Lab / Storage Purge
        const purgeTarget = findPurgeCandidate(creep.room);
        if (purgeTarget) {
            creep.say('🧹 PURGE');
            if (creep.withdraw(purgeTarget.structure, purgeTarget.resourceType) === ERR_NOT_IN_RANGE) {
                creep.moveTo(purgeTarget.structure, getMoveOpts('#ff0000'));
            }
            return;
        }

        // 2. Dropped Ghodium (Lazy-evaluated only if terminal exists)
        if (terminal) {
            const droppedGhodium = creep.pos.findClosestByRange(FIND_DROPPED_RESOURCES, {
                filter: (d) => d.resourceType === RESOURCE_GHODIUM
            });
            if (pickupDropped(creep, droppedGhodium, '☢️ Pick Up!', '#ffffff')) {
                return;
            }
        }

        // 3. Factory Battery Withdrawal from Terminal
        if (
            (factoryState == 3 || factoryState == 1) &&
            terminal &&
            terminal.store[RESOURCE_BATTERY] > capacity
        ) {
            if (withdrawFromTarget(creep, terminal, RESOURCE_BATTERY, '#ffffff')) {
                return;
            }
        }

        // 4. Nuker Ghodium from Terminal
        if (
            nukerManagement.get(roomName) > 0 &&
            terminal &&
            terminal.store[RESOURCE_GHODIUM] > capacity
        ) {
            if (withdrawFromTarget(creep, terminal, RESOURCE_GHODIUM, '#ffffff')) {
                return;
            }
        }

        // 5. Catalyzed Ghodium Acid for Labs (Lazy-evaluated only if terminal has acid and creep has none)
        if (
            terminal &&
            terminal.store.getUsedCapacity(RESOURCE_CATALYZED_GHODIUM_ACID) > 0 &&
            creep.store.getUsedCapacity(RESOURCE_CATALYZED_GHODIUM_ACID) === 0 &&
            roomNeedsXGHO2(creep.room)
        ) {
            if (withdrawFromTarget(creep, terminal, RESOURCE_CATALYZED_GHODIUM_ACID, '#ffffff')) {
                return;
            }
        }

        // 6. Emergency Storage Withdrawal during High Defense Mode
        if (
            storageState < 1 &&
            defenseMode > HIGH_DEFENSE_THRESHOLD &&
            storage &&
            storage.store.getUsedCapacity(RESOURCE_ENERGY) > 0
        ) {
            if (withdrawFromTarget(creep, storage, RESOURCE_ENERGY)) {
                return;
            }
        }

        // 7. Dropped Energy (Lazy-evaluated only in peacetime)
        if (defenseMode == 0) {
            const dropEnergy = creep.pos.findClosestByRange(FIND_DROPPED_RESOURCES, {
                filter: (d) =>
                    d.resourceType === RESOURCE_ENERGY &&
                    d.pos.x > 1 && d.pos.x < 48 &&
                    d.pos.y > 1 && d.pos.y < 48
            });
            if (pickupDropped(creep, dropEnergy, null, '#ffffff')) {
                return;
            }
        }

        // 8. Master Link
        if (masterLink && masterLink.store.getUsedCapacity(RESOURCE_ENERGY) > MASTER_LINK_MIN_ENERGY) {
            if (creep.withdraw(masterLink, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                creep.moveTo(masterLink, getMoveOpts('#ffaa00'));
            } else if (creep.memory) {
                creep.memory.working = true;
            }
            return;
        }

        // 9. Containers
        const usedContainer = creep.pos.findClosestByRange(FIND_STRUCTURES, {
            filter: (s) => s.structureType === STRUCTURE_CONTAINER && s.store.getUsedCapacity() > 0
        });

        if (usedContainer) {
            const targetResource = Object.keys(usedContainer.store)[0];
            if (targetResource) {
                if (creep.withdraw(usedContainer, targetResource) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(usedContainer, getMoveOpts());
                } else if (SMADSResult < SMADS_WORKING_THRESHOLD && creep.memory) {
                    creep.memory.working = true;
                }
                return;
            }
        }

        // 10. Terminal Energy Withdrawal
        if (terminalState == 1 && terminal && terminal.store.getUsedCapacity(RESOURCE_ENERGY) > 0) {
            if (withdrawFromTarget(creep, terminal, RESOURCE_ENERGY, '#ffaa00')) {
                return;
            }
        }

        // 11. Factory Energy Withdrawal (Verified energy > capacity to avoid ERR_NOT_ENOUGH_RESOURCES lockup)
        const factory = findEnergyRichFactory(creep.room, capacity);
        if (factory) {
            if (withdrawFromTarget(creep, factory, RESOURCE_ENERGY)) {
                return;
            }
        }

        // 12. Standard Storage Energy Withdrawal
        if (storageState < 1 && storage && storage.store.getUsedCapacity(RESOURCE_ENERGY) > 0) {
            if (withdrawFromTarget(creep, storage, RESOURCE_ENERGY)) {
                return;
            }
        }

        // 13. Deliver Partial Load or Idle
        if (creep.store.getUsedCapacity() > 0) {
            if (creep.memory) {
                creep.memory.working = true;
            }
        } else if (masterLink) {
            creep.say('zzz');
            creep.moveTo(masterLink, getMoveOpts('#00ff00'));
        }
    }
};