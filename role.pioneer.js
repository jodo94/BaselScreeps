var worklabor = require('work.labor');
var taskHarvesting = require('harvest.labor');

module.exports = {
    run: function(creep) {
        if (creep.spawning) return;
        Memory.globalNumberOfPioneers ++;
        // Initialize immigrated flag for new pioneers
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

        // 1. Lock Target: Once set (at spawn or on first active tick), never overwrite from Memory.claimRoom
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

        // Mark creep as immigrated upon arriving in its locked targetRoom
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

        // 3. PHASE 1: INTER-ROOM TRAVEL (Absolute Priority)
        if (thisRoom !== targetRoom) {
            creep.say('✈️ Pioneer');
            Memory.globalNumberOfPioneers++;
            const safeMoveOpts = {
                reusePath: 75, // High reusePath for long-distance inter-room travel
                range: 15,     // Pulls creep well past the room border (25 +/- 15 = tiles 10..40)
                visualizePathStyle: { stroke: '#ff0000' },
                costCallback: function(roomName, costMatrix) {
                    let hostiles = global.roomCache && global.roomCache[roomName]
                        ? global.roomCache[roomName].hostiles
                        : (Game.rooms[roomName] ? Game.rooms[roomName].find(FIND_HOSTILE_CREEPS) : []);

                    if (hostiles && hostiles.length > 0) {
                        for (let h of hostiles) {
                            let minX = Math.max(0, h.pos.x - 5);
                            let maxX = Math.min(49, h.pos.x + 5);
                            let minY = Math.max(0, h.pos.y - 5);
                            let maxY = Math.min(49, h.pos.y + 5);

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
        // Prevents the creep from getting stuck oscillating on exit tiles (x/y === 0 or 49)
        if (creep.pos.x === 0 || creep.pos.x === 49 || creep.pos.y === 0 || creep.pos.y === 49) {
            creep.moveTo(new RoomPosition(25, 25, targetRoom), { reusePath: 5, range: 15 });
            return;
        }

        // 5. PHASE 2: TARGET ROOM INITIALIZATION & OPERATIONS
        // Ensure Memory.rooms[targetRoom] exists so work.labor and harvest.labor don't crash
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

        // Preserve birth room in originRoom so run.Midwife census doesn't lose track,
        // or update homeRoom immediately upon arrival (not just when working === true)
        if (creep.memory.homeRoom !== targetRoom) {
            creep.memory.originRoom = creep.memory.homeRoom;
            creep.memory.homeRoom = targetRoom;
        }

        // Single O(N) range check instead of per-branch A* pathfinding
        let source = creep.pos.findClosestByRange(FIND_SOURCES_ACTIVE);

        if (creep.memory.working === true) {
            worklabor.work(creep, targetRoom, source);
        } else {
            taskHarvesting.run(creep, targetRoom, source);
        }
    }
};