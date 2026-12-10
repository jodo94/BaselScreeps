/**
 * Module: harvest.feed
 * Description: Prioritized Resource Acquisition, Purge, and Staging Loop for Hauler/Feed Creeps.
 */

const nukerManagement = require('tick.NukerManagement');
const terminalManagement = require('tick.terminalEnergyManagement');
const factoryManagement = require('tick.factoryManagement');
const resolutionManagement = require('tick.resolutionManagement');

const MASTER_LINK_MIN_ENERGY = 100;
const HIGH_DEFENSE_THRESHOLD = 5;
const SMADS_WORKING_THRESHOLD = 12;

const PURGE_EXEMPT_RESOURCES = new Set([
    RESOURCE_ENERGY,
    RESOURCE_CATALYZED_GHODIUM_ACID
]);

const roomCache = new Map();

function getMoveOpts(strokeColor) {
    const opts = resolutionManagement.getMoveOpts();
    if (strokeColor) {
        opts.visualizePathStyle = { stroke: strokeColor };
    }
    return opts;
}

function getRoomLogisticsSnapshot(room, roomName) {
    const now = Game.time;
    const cached = roomCache.get(roomName);
    if (cached && cached.tick === now) {
        return cached;
    }

    const structures = room.find(FIND_STRUCTURES);
    const purgeCandidates = [];
    let needsXGHO2 = false;
    const factoryIds = [];

    for (let i = 0; i < structures.length; i++) {
        const s = structures[i];

        if (s.structureType === STRUCTURE_LAB || s.structureType === STRUCTURE_STORAGE) {
            for (const res in s.store) {
                if (s.store[res] > 0 && !PURGE_EXEMPT_RESOURCES.has(res)) {
                    purgeCandidates.push({ id: s.id, resourceType: res });
                }
            }
        }

        if (s.structureType === STRUCTURE_LAB) {
            if (s.store.getFreeCapacity(RESOURCE_CATALYZED_GHODIUM_ACID) > 0) {
                needsXGHO2 = true;
            }
        } else if (s.structureType === STRUCTURE_FACTORY && s.my) {
            factoryIds.push(s.id);
        }
    }

    const snapshot = {
        tick: now,
        purgeCandidates,
        needsXGHO2,
        factoryIds
    };
    roomCache.set(roomName, snapshot);
    return snapshot;
}

function sayOnce(creep, text) {
    if (!text || !creep.memory) {
        return;
    }
    if (creep.memory._lastSay !== text) {
        creep.say(text);
        creep.memory._lastSay = text;
    }
}

function withdrawFromTarget(creep, target, resourceType, strokeColor, setWorkingWhenDone = false) {
    if (!target || !resourceType) {
        return false;
    }
    if (creep.store.getFreeCapacity(resourceType) <= 0) {
        return false;
    }
    const result = creep.withdraw(target, resourceType);
    if (result === ERR_NOT_IN_RANGE) {
        creep.moveTo(target, getMoveOpts(strokeColor));
        return true;
    }
    if (result === OK) {
        if (setWorkingWhenDone && creep.memory) {
            creep.memory.working = true;
        }
        return true;
    }
    return false;
}

function pickupDropped(creep, target, sayText, strokeColor) {
    if (!target) {
        return false;
    }
    if (creep.store.getFreeCapacity(target.resourceType) <= 0) {
        return false;
    }
    if (sayText) {
        sayOnce(creep, sayText);
    }
    const result = creep.pickup(target);
    if (result === ERR_NOT_IN_RANGE) {
        creep.moveTo(target, getMoveOpts(strokeColor));
        return true;
    }
    return result === OK;
}

function selectContainerResource(container) {
    if (!container || !container.store) {
        return null;
    }
    if (container.store.getUsedCapacity(RESOURCE_ENERGY) > 0) {
        return RESOURCE_ENERGY;
    }
    for (const res in container.store) {
        if (container.store[res] > 0) {
            return res;
        }
    }
    return null;
}

module.exports = {
    run: function(creep, roomName, terminal, storageState, SMADSResult) {
        if (!creep || !creep.room || !roomName || !creep.memory) {
            return;
        }

        creep.memory.repairTargetId = 0;
        creep.memory.repairTimer = 0;

        const capacity = creep.store.getCapacity();

        if (creep.store.getFreeCapacity() === 0) {
            creep.memory.working = true;
            return;
        }

        const roomMemory = Memory.rooms && Memory.rooms[roomName];
        if (!roomMemory) {
            return;
        }

        const defenseMode = roomMemory.defenseMode || 0;
        const terminalState = terminalManagement.get(roomName);
        const factoryState = factoryManagement.get(roomName);
        const storage = creep.room.storage;

        const masterLinkId = roomMemory.masterLinkId;
        const masterLink = masterLinkId ? Game.getObjectById(masterLinkId) : null;

        const snapshot = getRoomLogisticsSnapshot(creep.room, roomName);

        // 1. Lab / Storage Purge
        for (let i = 0; i < snapshot.purgeCandidates.length; i++) {
            const candidate = snapshot.purgeCandidates[i];
            const target = Game.getObjectById(candidate.id);
            if (!target || !target.store || target.store.getUsedCapacity(candidate.resourceType) <= 0) {
                continue;
            }
            sayOnce(creep, '🧹 PURGE');
            if (withdrawFromTarget(creep, target, candidate.resourceType, '#ff0000')) {
                return;
            }
        }

        // 2. Dropped Ghodium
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
            (factoryState === 3 || factoryState === 1) &&
            terminal &&
            terminal.store.getUsedCapacity(RESOURCE_BATTERY) > capacity
        ) {
            if (withdrawFromTarget(creep, terminal, RESOURCE_BATTERY, '#ffffff')) {
                return;
            }
        }

        // 4. Nuker Ghodium from Terminal
        if (
            nukerManagement.get(roomName) > 0 &&
            terminal &&
            terminal.store.getUsedCapacity(RESOURCE_GHODIUM) > capacity
        ) {
            if (withdrawFromTarget(creep, terminal, RESOURCE_GHODIUM, '#ffffff')) {
                return;
            }
        }

        // 5. Catalyzed Ghodium Acid for Labs
        if (
            terminal &&
            terminal.store.getUsedCapacity(RESOURCE_CATALYZED_GHODIUM_ACID) > 0 &&
            creep.store.getUsedCapacity(RESOURCE_CATALYZED_GHODIUM_ACID) === 0 &&
            snapshot.needsXGHO2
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

        // 7. Dropped Energy
        if (defenseMode === 0) {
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
            if (withdrawFromTarget(creep, masterLink, RESOURCE_ENERGY, '#ffaa00', true)) {
                return;
            }
        }

        // 9. Containers
        const usedContainer = creep.pos.findClosestByRange(FIND_STRUCTURES, {
            filter: (s) => s.structureType === STRUCTURE_CONTAINER && s.store.getUsedCapacity() > 0
        });

        if (usedContainer) {
            const targetResource = selectContainerResource(usedContainer);
            if (
                targetResource &&
                withdrawFromTarget(
                    creep,
                    usedContainer,
                    targetResource,
                    undefined,
                    SMADSResult < SMADS_WORKING_THRESHOLD
                )
            ) {
                return;
            }
        }

        // 10. Terminal Energy Withdrawal
        if (terminalState === 1 && terminal && terminal.store.getUsedCapacity(RESOURCE_ENERGY) > 0) {
            if (withdrawFromTarget(creep, terminal, RESOURCE_ENERGY, '#ffaa00')) {
                return;
            }
        }

        // 11. Factory Energy Withdrawal
        for (let i = 0; i < snapshot.factoryIds.length; i++) {
            const factory = Game.getObjectById(snapshot.factoryIds[i]);
            if (factory && factory.store.getUsedCapacity(RESOURCE_ENERGY) > capacity) {
                if (withdrawFromTarget(creep, factory, RESOURCE_ENERGY)) {
                    return;
                }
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
            creep.memory.working = true;
        } else if (masterLink) {
            sayOnce(creep, 'zzz');
            creep.moveTo(masterLink, getMoveOpts('#00ff00'));
        }
    }
};