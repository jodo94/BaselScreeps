var constructionManagement = require('tick.constructionManagement');
const SMADS = require('SMADS');
var storageEnergyManagement = require('tick.storageEnergyManagement');
var terminalManagement = require('tick.terminalEnergyManagement');
var factoryManagement = require('tick.factoryManagement');
const resolutionManagement = require('tick.resolutionManagement');

const MOVE_OPTS = resolutionManagement.getMoveOpts();


module.exports = {
    run: function(creep, roomName, source) {
        const storageState = Memory.rooms[roomName].storageState;
        const spawnState = Memory.rooms[roomName].spawnState;
        const repairState = Memory.rooms[roomName].repairState;
        const factoryState = factoryManagement.get(roomName);
        const isEmpty = creep.store.getUsedCapacity(RESOURCE_ENERGY) === 0;

        const storage = creep.room.storage;
        const terminal = creep.room.terminal;

        // Lazy-evaluate container & factory only when their state flags are active
        let container = (spawnState == 1)
            ? creep.pos.findClosestByRange(FIND_STRUCTURES, {
                  filter: s => s.structureType === STRUCTURE_CONTAINER && s.store.getUsedCapacity(RESOURCE_ENERGY) > 0
              })
            : null;

        let factory = (factoryState == 0)
            ? creep.room.find(FIND_MY_STRUCTURES, {
                  filter: s => s.structureType === STRUCTURE_FACTORY && s.store.getUsedCapacity(RESOURCE_ENERGY) > 0
              })[0]
            : null;

        // --- SINGLE UNBROKEN PRIORITY CHAIN ---

        // 1. Withdrawal: Emergency Repair Austerity
        if (repairState > 50 && storage && storage.store.getUsedCapacity(RESOURCE_ENERGY) > 0) {
            if (creep.withdraw(storage, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                creep.moveTo(storage, MOVE_OPTS);
            }
        }
        // 2. Primary Action: Harvest Active Source
        else if (source) {
            if (creep.harvest(source) === ERR_NOT_IN_RANGE) {
                creep.moveTo(source, MOVE_OPTS);
            }
        }
        // 3. Withdrawal: Storage
        else if (storageState == 0 && storage && storage.store.getUsedCapacity(RESOURCE_ENERGY) > 0) {
            if (creep.withdraw(storage, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                creep.moveTo(storage, MOVE_OPTS);
            }
        }
        // 4. Withdrawal: Containers
        else if (container && spawnState == 1) {
            if (creep.withdraw(container, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                creep.moveTo(container, MOVE_OPTS);
            }
        }
        // 5. Withdrawal: Terminal
        else if (terminalManagement.get(roomName) == 1 && terminal && terminal.store.getUsedCapacity(RESOURCE_ENERGY) > 0) {
            if (creep.withdraw(terminal, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                creep.moveTo(terminal, MOVE_OPTS);
            }
        }
        // 6. Withdrawal: Factory
        else if (factoryState == 0 && factory) {
            if (creep.withdraw(factory, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                creep.moveTo(factory, MOVE_OPTS);
            }
        }
        // 7. Fallback: If holding less than 50% capacity (e.g., 64/800 when a source depletes),
        // stage at the next regenerating source rather than prematurely switching to work.
        else if (isEmpty || creep.store.getUsedCapacity(RESOURCE_ENERGY) < creep.store.getCapacity() * 0.5) {
            let spentSources = creep.room.find(FIND_SOURCES).filter(
                s => s.energy === 0 && s.ticksToRegeneration !== undefined
            );
            if (spentSources.length > 0) {
                spentSources.sort((a, b) => a.ticksToRegeneration - b.ticksToRegeneration);
                creep.moveTo(spentSources[0], MOVE_OPTS);
            } else if (!isEmpty) {
                creep.memory.working = true;
            }
        }
        // 8. If holding >= 50% capacity and all sources/withdrawals are dry, go put that energy to work
        else {
            creep.memory.working = true;
        }
    }
};