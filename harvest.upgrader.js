const harvesting = require('harvest.retired');
const resolutionManagement = require('tick.resolutionManagement');

// Heap cache for Controller Link IDs (links within range 4 of controller) per room
if (!global.controllerLinks) global.controllerLinks = {};

module.exports = {
    run: function(creep, roomName, moveOpts) {
        const room = creep.room;
        const rName = roomName || room.name;
        const activeMoveOpts = moveOpts || resolutionManagement.getMoveOpts();

        // 1. Controller Link (O(1) Heap-Cached Lookup instead of O(N) FIND_MY_STRUCTURES scan)
        let linkIds = global.controllerLinks[rName];
        if (!linkIds) {
            const controller = room.controller;
            if (controller) {
                const links = room.find(FIND_MY_STRUCTURES, {
                    filter: (s) =>
                        s.structureType === STRUCTURE_LINK &&
                        s.pos.inRangeTo(controller, 4)
                });
                linkIds = new Array(links.length);
                for (let i = 0; i < links.length; i++) {
                    linkIds[i] = links[i].id;
                }
                global.controllerLinks[rName] = linkIds;
            } else {
                linkIds = [];
            }
        }

        let controllerLink = null;
        let minRange = Infinity;

        for (let i = 0; i < linkIds.length; i++) {
            const link = Game.getObjectById(linkIds[i]);
            if (!link) {
                // Link destroyed or rebuilt; invalidate cache for next tick
                delete global.controllerLinks[rName];
                continue;
            }
            if (link.store[RESOURCE_ENERGY] > 0) {
                if (linkIds.length === 1) {
                    controllerLink = link;
                    break;
                }
                const range = creep.pos.getRangeTo(link.pos);
                if (range < minRange) {
                    minRange = range;
                    controllerLink = link;
                }
            }
        }

        if (controllerLink) {
            const res = creep.withdraw(controllerLink, RESOURCE_ENERGY);
            if (res === ERR_NOT_IN_RANGE) {
                creep.moveTo(controllerLink, activeMoveOpts);
            } else if (res === OK) {
                creep.memory.working = true;
            }
            return;
        }

        // 2. Native Storage Reference (O(1) lookup)
        const storage = room.storage;
        if (storage && storage.store[RESOURCE_ENERGY] > 0) {
            if (creep.withdraw(storage, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                creep.moveTo(storage, activeMoveOpts);
            }
            return;
        }
        
        let usedContainer = creep.pos.findClosestByRange(FIND_STRUCTURES, {
            filter: (s) => s.structureType === STRUCTURE_CONTAINER && s.store.getUsedCapacity() > 0
        });

        if (usedContainer) {
            let targetResource = Object.keys(usedContainer.store)[0];
            if (targetResource) {
                if (creep.withdraw(usedContainer, targetResource) === ERR_NOT_IN_RANGE) {
                    creep.moveTo(usedContainer);
                } 
                return;
            }
        }

        // 3. Native Terminal Reference (O(1) lookup)
        const terminal = room.terminal;
        if (terminal && terminal.store[RESOURCE_ENERGY] > 0) {
            if (creep.withdraw(terminal, RESOURCE_ENERGY) === ERR_NOT_IN_RANGE) {
                creep.moveTo(terminal, activeMoveOpts);
            }
            return;
        }

        // 4. Fallback to Retired Harvesting (Single-pass body inspection instead of 3x getActiveBodyparts)
        const body = creep.body;
        let currentWork = 0;
        let currentCarry = 0;
        let currentMove = 0;

        for (let i = 0, len = body.length; i < len; i++) {
            const part = body[i];
            if (part.hits <= 0) continue;
            
            const type = part.type;
            if (type === WORK) currentWork++;
            else if (type === CARRY) currentCarry++;
            else if (type === MOVE) currentMove++;
        }

        if (true) {//currentWork <= currentCarry && currentWork <= currentMove) {
            const source = creep.pos.findClosestByRange(FIND_SOURCES_ACTIVE);
            harvesting.run(creep, roomName, source);
        } else if (creep.store[RESOURCE_ENERGY] > 0) {
            creep.memory.working = true;
        }
    }
};