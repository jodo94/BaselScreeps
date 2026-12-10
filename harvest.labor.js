var storageEnergyManagement = require('tick.storageEnergyManagement');
var terminalManagement = require('tick.terminalEnergyManagement');
var factoryManagement = require('tick.factoryManagement');
const resolutionManagement = require('tick.resolutionManagement');

const MOVE_OPTS = resolutionManagement.getMoveOpts();
const MIN_WORK_ENERGY_RATIO = 0.5;
const EMERGENCY_REPAIR_THRESHOLD = 50;

/**
 * Transfers energy from a target structure or moves the creep within range.
 * @param {Creep} creep
 * @param {Structure} target
 * @returns {boolean} True if an action or movement was issued.
 */
function withdrawEnergy(creep, target) {
    if (!target || target.store.getUsedCapacity(RESOURCE_ENERGY) <= 0) {
        return false;
    }
    if (creep.withdraw(target, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
        creep.moveTo(target, MOVE_OPTS);
    }
    return true;
}

/**
 * Finds the nearest non-empty energy container when spawn replenishment is active.
 * @param {Creep} creep
 * @param {number|string} spawnState
 * @returns {StructureContainer|null}
 */
function findAvailableContainer(creep, spawnState) {
    if (spawnState != 1) {
        return null;
    }
    return creep.pos.findClosestByRange(FIND_STRUCTURES, {
        filter: (s) => s.structureType === STRUCTURE_CONTAINER &&
            s.store.getUsedCapacity(RESOURCE_ENERGY) > 0
    });
}

/**
 * Finds an owned factory containing energy when factory withdrawal is enabled.
 * @param {Room} room
 * @param {number|string} factoryState
 * @returns {StructureFactory|null}
 */
function findAvailableFactory(room, factoryState) {
    if (factoryState != 0) {
        return null;
    }
    const factories = room.find(FIND_MY_STRUCTURES, {
        filter: (s) => s.structureType === STRUCTURE_FACTORY &&
            s.store.getUsedCapacity(RESOURCE_ENERGY) > 0
    });
    return factories.length > 0 ? factories[0] : null;
}

/**
 * Stages at the soonest-regenerating depleted source, or switches to working if non-empty.
 * @param {Creep} creep
 * @param {boolean} isEmpty
 */
function handleDepletedFallback(creep, isEmpty) {
    const spentSources = creep.room.find(FIND_SOURCES).filter(
        (s) => s.energy === 0 && s.ticksToRegeneration !== undefined
    );

    if (spentSources.length > 0) {
        spentSources.sort((a, b) => a.ticksToRegeneration - b.ticksToRegeneration);
        creep.moveTo(spentSources[0], MOVE_OPTS);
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

        const storageState = roomMemory.storageState;
        const spawnState = roomMemory.spawnState;
        const repairState = roomMemory.repairState;
        const factoryState = factoryManagement.get(roomName);
        const terminalState = terminalManagement.get(roomName);

        const usedEnergy = creep.store.getUsedCapacity(RESOURCE_ENERGY);
        const totalCapacity = creep.store.getCapacity();
        const isEmpty = usedEnergy === 0;

        const storage = creep.room.storage;
        const terminal = creep.room.terminal;
        const container = findAvailableContainer(creep, spawnState);
        const factory = findAvailableFactory(creep.room, factoryState);

        // 1. Withdrawal: Emergency Repair Austerity
        if (repairState > EMERGENCY_REPAIR_THRESHOLD && withdrawEnergy(creep, storage)) {
            return;
        }

        // 2. Primary Action: Harvest Active Source
        if (source) {
            if (creep.harvest(source) === ERR_NOT_IN_RANGE) {
                creep.moveTo(source, MOVE_OPTS);
            }
            return;
        }

        // 3. Withdrawal: Storage
        if (storageState == 0 && withdrawEnergy(creep, storage)) {
            return;
        }

        // 4. Withdrawal: Containers
        if (spawnState == 1 && withdrawEnergy(creep, container)) {
            return;
        }

        // 5. Withdrawal: Terminal
        if (terminalState == 1 && withdrawEnergy(creep, terminal)) {
            return;
        }

        // 6. Withdrawal: Factory
        if (factoryState == 0 && withdrawEnergy(creep, factory)) {
            return;
        }

        // 7. Fallback: Stage at next regenerating source when below half capacity
        if (isEmpty || usedEnergy < totalCapacity * MIN_WORK_ENERGY_RATIO) {
            handleDepletedFallback(creep, isEmpty);
            return;
        }

        // 8. Transition to work phase when holding >= 50% capacity with no harvest/withdrawal option
        if (creep.memory) {
            creep.memory.working = true;
        }
    }
};