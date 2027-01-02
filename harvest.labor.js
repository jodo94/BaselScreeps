const terminalManagement = require('tick.terminalEnergyManagement');
const factoryManagement = require('tick.factoryManagement');
const resolutionManagement = require('tick.resolutionManagement');

const MIN_WORK_ENERGY_RATIO = 0.5;
const EMERGENCY_REPAIR_THRESHOLD = 50;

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

function getCachedSources(room) {
    const cache = getRoomTickCache(room);
    if (!cache) return room.find(FIND_SOURCES);
    if (!cache.sources) {
        cache.sources = room.find(FIND_SOURCES);
    }
    return cache.sources;
}

function findClosestInList(pos, list, predicate) {
    if (!pos || !Array.isArray(list) || list.length === 0) return null;
    let best = null;
    let bestRange = Infinity;
    for (let i = 0; i < list.length; i++) {
        const item = list[i];
        if (!item || !item.pos) continue;
        if (predicate && !predicate(item)) continue;
        const range = pos.getRangeTo(item.pos);
        if (range < bestRange) {
            bestRange = range;
            best = item;
        }
    }
    return best;
}

function withdrawEnergy(creep, target, moveOpts) {
    if (!target || !target.store || target.store.getUsedCapacity(RESOURCE_ENERGY) <= 0) {
        return false;
    }
    const result = creep.withdraw(target, RESOURCE_ENERGY);
    if (result === ERR_NOT_IN_RANGE) {
        creep.moveTo(target, moveOpts);
        return true;
    }
    return result === OK;
}

function findAvailableContainer(creep) {
    const structures = getCachedStructures(creep.room);
    return findClosestInList(
        creep.pos,
        structures,
        (s) =>
            s.structureType === STRUCTURE_CONTAINER &&
            s.store &&
            s.store.getUsedCapacity(RESOURCE_ENERGY) > 0
    );
}

function findAvailableFactory(room) {
    const myStructures = getCachedMyStructures(room);
    for (let i = 0; i < myStructures.length; i++) {
        const s = myStructures[i];
        if (
            s.structureType === STRUCTURE_FACTORY &&
            s.store &&
            s.store.getUsedCapacity(RESOURCE_ENERGY) > 0
        ) {
            return s;
        }
    }
    return null;
}

function handleDepletedFallback(creep, isEmpty, moveOpts) {
    const sources = getCachedSources(creep.room);
    let soonestSource = null;
    let minTicks = Infinity;

    for (let i = 0; i < sources.length; i++) {
        const s = sources[i];
        if (
            s.energy === 0 &&
            s.ticksToRegeneration !== undefined &&
            s.ticksToRegeneration < minTicks
        ) {
            minTicks = s.ticksToRegeneration;
            soonestSource = s;
        }
    }

    if (soonestSource) {
        creep.moveTo(soonestSource, moveOpts);
    } else if (!isEmpty && creep.memory) {
        creep.memory.working = true;
    }
}

module.exports = {
    run: function(creep, roomName, source) {
        if (!creep || !creep.room || !roomName) {
            return;
        }

        const roomMemory = Memory.rooms && Memory.rooms[roomName];
        if (!roomMemory) {
            return;
        }

        const moveOpts = resolutionManagement.getMoveOpts();
        const storageState = roomMemory.storageState;
        const spawnState = roomMemory.spawnState;
        const repairState = roomMemory.repairState;
        const factoryState = factoryManagement.get(roomName);
        const terminalState = terminalManagement.get(roomName);

        const usedEnergy = creep.store.getUsedCapacity(RESOURCE_ENERGY);
        const totalCapacity = creep.store.getCapacity();
        const isEmpty = usedEnergy === 0;

        const storage = creep.room.storage;

        // 1. Withdrawal: Emergency Repair Austerity
        if (repairState > EMERGENCY_REPAIR_THRESHOLD && withdrawEnergy(creep, storage, moveOpts)) {
            return;
        }

        // 2. Primary Action: Harvest Active Source
        if (source) {
            const harvestResult = creep.harvest(source);
            if (harvestResult === ERR_NOT_IN_RANGE) {
                creep.moveTo(source, moveOpts);
                return;
            }
            if (harvestResult === OK) {
                return;
            }
        }

        // 3. Withdrawal: Storage
        if (storageState === 0 && withdrawEnergy(creep, storage, moveOpts)) {
            return;
        }

        // 4. Withdrawal: Containers (lazy-evaluated via per-tick cache)
        if (spawnState === 1) {
            const container = findAvailableContainer(creep);
            if (withdrawEnergy(creep, container, moveOpts)) {
                return;
            }
        }

        // 5. Withdrawal: Terminal
        if (terminalState === 1 && withdrawEnergy(creep, creep.room.terminal, moveOpts)) {
            return;
        }

        // 6. Withdrawal: Factory (lazy-evaluated via per-tick cache)
        if (factoryState === 0) {
            const factory = findAvailableFactory(creep.room);
            if (withdrawEnergy(creep, factory, moveOpts)) {
                return;
            }
        }

        // 7. Fallback: Stage at next regenerating source when below half capacity
        if (isEmpty || usedEnergy < totalCapacity * MIN_WORK_ENERGY_RATIO) {
            handleDepletedFallback(creep, isEmpty, moveOpts);
            return;
        }

        // 8. Transition to work phase when holding >= 50% capacity with no harvest/withdrawal option
        if (creep.memory) {
            creep.memory.working = true;
        }
    }
};