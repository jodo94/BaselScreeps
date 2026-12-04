var nukerManagement = require('tick.NukerManagement');
var terminalManagement = require('tick.terminalEnergyManagement');
var factoryManagement = require('tick.factoryManagement');
const resolutionManagement = require('tick.resolutionManagement');

const getMoveOpts = (strokeColor) => {
    const opts = resolutionManagement.getMoveOpts();
    if (strokeColor) opts.visualizePathStyle = { stroke: strokeColor };
    return opts;
};

module.exports = {
    run: function(creep, roomName, terminal, storageState, SMADSResult) {
        creep.memory.repairTargetId = 0;
        creep.memory.repairTimer = 0;

        // Top-Level Capacity Check
        if (creep.store.getFreeCapacity() === 0) {
            creep.memory.working = true;
            return;
        }

        const defenseMode = Memory.rooms[roomName].defenseMode;
        const terminalState = terminalManagement.get(roomName);
        const factoryState = factoryManagement.get(roomName);
        const storage = creep.room.storage;

        const masterLinkId = Memory.rooms[roomName].masterLinkId;
        const masterLink = masterLinkId ? Game.getObjectById(masterLinkId) : null;

        // 1. Lab / Storage Purge
        const labsToPurge = creep.room.find(FIND_STRUCTURES, {
            filter: (s) =>
                (s.structureType === STRUCTURE_LAB || s.structureType === STRUCTURE_STORAGE) &&
                Object.keys(s.store).some(res => res !== RESOURCE_ENERGY && res !== RESOURCE_CATALYZED_GHODIUM_ACID)
        });

        if (labsToPurge.length > 0) {
            let lab = labsToPurge[0];
            let resourceToPurge = Object.keys(lab.store).find(
                res => res !== RESOURCE_ENERGY && res !== RESOURCE_CATALYZED_GHODIUM_ACID
            );
            if (resourceToPurge) {
                creep.say('🧹 PURGE');
                if (creep.withdraw(lab, resourceToPurge) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(lab, getMoveOpts('#ff0000'));
                }
                return;
            }
        }

        // 2. Dropped Ghodium (Lazy-evaluated only if terminal exists)
        if (terminal) {
            let droppedGhodium = creep.pos.findClosestByRange(FIND_DROPPED_RESOURCES, {
                filter: (d) => d.resourceType === RESOURCE_GHODIUM
            });
            if (droppedGhodium) {
                creep.say('☢️ Pick Up!');
                if (creep.pickup(droppedGhodium) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(droppedGhodium, getMoveOpts('#ffffff'));
                }
                return;
            }
        }


        if ((factoryState == 3 || factoryState == 1 ) &&  terminal && terminal.store[RESOURCE_BATTERY] > creep.store.getCapacity()){
            if (creep.withdraw(terminal, RESOURCE_BATTERY) === ERR_NOT_IN_RANGE) {
                creep.moveTo(terminal, getMoveOpts('#ffffff'));
            }
            return;
        }
        
        // 4. Nuker Ghodium from Terminal
        if (nukerManagement.get(roomName) > 0 && terminal && terminal.store[RESOURCE_GHODIUM] > creep.store.getCapacity()) {
            if (creep.withdraw(terminal, RESOURCE_GHODIUM) === ERR_NOT_IN_RANGE) {
                creep.moveTo(terminal, getMoveOpts('#ffffff'));
            }
            return;
        }

        // 5. Catalyzed Ghodium Acid for Labs (Lazy-evaluated only if terminal has acid and creep has none)
        if (
            terminal &&
            terminal.store.getUsedCapacity(RESOURCE_CATALYZED_GHODIUM_ACID) > 0 &&
            creep.store.getUsedCapacity(RESOURCE_CATALYZED_GHODIUM_ACID) === 0
        ) {
            const labsNeedingHYDRIDE = creep.room.find(FIND_STRUCTURES, {
                filter: (s) =>
                    s.structureType === STRUCTURE_LAB &&
                    (s.store[RESOURCE_CATALYZED_GHODIUM_ACID] === 0 ||
                        s.store.getFreeCapacity(RESOURCE_CATALYZED_GHODIUM_ACID) > 0)
            });
            if (labsNeedingHYDRIDE.length > 0) {
                if (creep.withdraw(terminal, RESOURCE_CATALYZED_GHODIUM_ACID) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(terminal, getMoveOpts('#ffffff'));
                }
                return;
            }
        }

        // 6. Emergency Storage Withdrawal during High Defense Mode
        if (storageState < 1 && defenseMode > 5 && storage && storage.store.getUsedCapacity(RESOURCE_ENERGY) > 0) {
            if (creep.withdraw(storage, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                creep.moveTo(storage, getMoveOpts());
            }
            return;
        }

        // 7. Dropped Energy (Lazy-evaluated only in peacetime)
        if (defenseMode == 0) {
            let dropenergy = creep.pos.findClosestByRange(FIND_DROPPED_RESOURCES, {
                filter: (d) =>
                    d.resourceType === RESOURCE_ENERGY &&
                    d.pos.x > 1 && d.pos.x < 48 &&
                    d.pos.y > 1 && d.pos.y < 48
            });
            if (dropenergy) {
                if (creep.pickup(dropenergy) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(dropenergy, getMoveOpts('#ffffff'));
                }
                return;
            }
        }

        // 8. Master Link
        if (masterLink && masterLink.store.getUsedCapacity(RESOURCE_ENERGY) > 100) {
            if (creep.withdraw(masterLink, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                creep.moveTo(masterLink, getMoveOpts('#ffaa00'));
            } else {
                creep.memory.working = true;
            }
            return;
        }

        // 9. Containers (Lazy-evaluated via Range only if Master Link is empty)
        let usedContainer = creep.pos.findClosestByRange(FIND_STRUCTURES, {
            filter: (s) => s.structureType === STRUCTURE_CONTAINER && s.store.getUsedCapacity() > 0
        });

        if (usedContainer) {
            let targetResource = Object.keys(usedContainer.store)[0];
            if (targetResource) {
                if (creep.withdraw(usedContainer, targetResource) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(usedContainer, getMoveOpts());
                } else if (SMADSResult < 12) {
                    creep.memory.working = true;
                }
                return;
            }
        }
        
                // 3. Factory Energy Withdrawal (Verified energy > 0 to prevent ERR_NOT_ENOUGH_RESOURCES lockup)


        // 10. Terminal Energy Withdrawal
        if (terminalState == 1 && terminal && terminal.store.getUsedCapacity(RESOURCE_ENERGY) > 0) {
            if (creep.withdraw(terminal, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                creep.moveTo(terminal, getMoveOpts('#ffaa00'));
            }
            return;
        }
        
        let factory = creep.room.find(FIND_MY_STRUCTURES, {
            filter: (s) => s.structureType === STRUCTURE_FACTORY && s.store.getUsedCapacity(RESOURCE_ENERGY) > creep.store.getCapacity()
        })[0];
        

           if (factory) {
            if (creep.withdraw(factory, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                creep.moveTo(factory, getMoveOpts());
            }
            return;
        }
        

        // 11. Standard Storage Energy Withdrawal
        if (storageState < 1 && storage && storage.store.getUsedCapacity(RESOURCE_ENERGY) > 0) {
            if (creep.withdraw(storage, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                creep.moveTo(storage, getMoveOpts());
            }
            return;
        }

        // 12. Deliver Partial Load or Idle
        if (creep.store.getUsedCapacity() > 0) {
            creep.memory.working = true;
        } else if (masterLink) {
            creep.say('zzz');
            creep.moveTo(masterLink, getMoveOpts('#00ff00'));
        }
    }
};