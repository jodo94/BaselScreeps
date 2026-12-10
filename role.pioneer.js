var worklabor = require('work.labor');
var taskHarvesting = require('harvest.labor');

module.exports = {
    run: function(creep) {
        if (!creep || creep.spawning || !creep.memory) return;

        if (typeof Memory.globalNumberOfPioneers !== 'number') {
            Memory.globalNumberOfPioneers = 0;
        }
        Memory.globalNumberOfPioneers++;

        if (creep.memory.immigrated === undefined) {
            creep.memory.immigrated = 0;
        }

        const queueHead = Array.isArray(Memory.claimRoom) && Memory.claimRoom.length > 0
            ? Memory.claimRoom[0]
            : null;

        // If not yet immigrated and there is no queue head or personal targetRoom, clear flag and exit
        if (creep.memory.immigrated !== 1 && !queueHead && !creep.memory.targetRoom) {
            Memory.needPioneer = 0;
            return;
        }

        // 1. Lock Target: Once set, never overwrite from Memory.claimRoom
        if (!creep.memory.targetRoom) {
            if (!queueHead) {
                if (creep.memory.immigrated !== 1) {
                    Memory.needPioneer = 0;
                    return;
                }
                creep.memory.targetRoom = creep.room.name;
            } else {
                creep.memory.targetRoom = queueHead;
            }
        }

        const targetRoom = creep.memory.targetRoom;
        if (!targetRoom) return;

        const thisRoom = creep.room.name;

        if (thisRoom === targetRoom && creep.memory.immigrated === 0) {
            creep.memory.immigrated = 1;
        }

        // 2. State Management (Initialize if undefined; Empty = Harvest, Full = Work)
        if (creep.memory.working === undefined) {
            creep.memory.working = false;
        }
        if (creep.memory.working === true && creep.store.getUsedCapacity(RESOURCE_ENERGY) === 0) {
            creep.memory.working = false;
            creep.say('⛏️ Mine');
        } else if (creep.memory.working === false && creep.store.getFreeCapacity(RESOURCE_ENERGY) === 0) {
            creep.memory.working = true;
            creep.say('🚧 Build');
        }

        // 3. PHASE 1: INTER-ROOM TRAVEL
        if (thisRoom !== targetRoom) {
            creep.say('✈️ Pioneer');
            const safeMoveOpts = {
                reusePath: 75,
                range: 15,
                visualizePathStyle: { stroke: '#ff0000' },
                costCallback: function(roomName, costMatrix) {
                    const hostiles = global.roomCache && global.roomCache[roomName]
                        ? global.roomCache[roomName].hostiles
                        : (Game.rooms[roomName] ? Game.rooms[roomName].find(FIND_HOSTILE_CREEPS) : []);

                    if (hostiles && hostiles.length > 0) {
                        for (let h of hostiles) {
                            const minX = Math.max(0, h.pos.x - 3);
                            const maxX = Math.min(49, h.pos.x + 3);
                            const minY = Math.max(0, h.pos.y - 3);
                            const maxY = Math.min(49, h.pos.y + 3);

                            for (let x = minX; x <= maxX; x++) {
                                for (let y = minY; y <= maxY; y++) {
                                    costMatrix.set(x, y, 255);
                                }
                            }
                        }
                    }
                }
            };

            creep.moveTo(new RoomPosition(25, 25, targetRoom), safeMoveOpts);
            return;
        }

        // 4. BORDER CLEARANCE GUARD
        if (creep.pos.x === 0 || creep.pos.x === 49 || creep.pos.y === 0 || creep.pos.y === 49) {
            creep.moveTo(new RoomPosition(25, 25, targetRoom), { reusePath: 5, range: 15 });
            return;
        }

        // 5. PHASE 2: TARGET ROOM INITIALIZATION & OPERATIONS
        if (!Memory.rooms) {
            Memory.rooms = {};
        }
        if (!Memory.rooms[targetRoom]) {
            Memory.rooms[targetRoom] = {
                Epoch: 1,
                defenseMode: 0,
                spawnState: 1,
                towerState: 0,
                storageState: 0,
                repairState: 0,
                siteState: 1,
                currentRCL: creep.room.controller ? creep.room.controller.level : 0
            };
        }

        if (creep.memory.originRoom === undefined && creep.memory.homeRoom) {
            creep.memory.originRoom = creep.memory.homeRoom;
        }
        if (creep.memory.homeRoom !== targetRoom) {
            creep.memory.homeRoom = targetRoom;
        }

        const source = creep.pos.findClosestByRange(FIND_SOURCES_ACTIVE);

        if (creep.memory.working === true) {
            worklabor.work(creep, targetRoom, source);
        } else {
            taskHarvesting.run(creep, targetRoom, source);
        }
    }
};