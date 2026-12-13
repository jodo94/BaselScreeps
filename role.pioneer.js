const worklabor = require('work.labor');
const taskHarvesting = require('harvest.labor');

const HOSTILE_AVOID_RADIUS = 3;
const HOSTILE_COST = 255;
const SOURCE_REFRESH_INTERVAL = 5;

const destinationCache = new Map();
const hostileMatrixCache = new Map();

function getTargetRoomPos(targetRoom) {
    let pos = destinationCache.get(targetRoom);
    if (!pos) {
        pos = new RoomPosition(25, 25, targetRoom);
        destinationCache.set(targetRoom, pos);
    }
    return pos;
}

function getHostileCostMatrix(roomName, baseMatrix) {
    const key = `${roomName}:${Game.time}`;
    const cached = hostileMatrixCache.get(key);
    if (cached) {
        return cached;
    }

    const matrix = baseMatrix ? baseMatrix.clone() : new PathFinder.CostMatrix();
    const room = Game.rooms[roomName];
    if (!room) {
        hostileMatrixCache.set(key, matrix);
        return matrix;
    }

    const roomCacheEntry = global.roomCache && global.roomCache[roomName];
    const hostiles = (roomCacheEntry && roomCacheEntry.tick === Game.time && roomCacheEntry.hostiles)
        ? roomCacheEntry.hostiles
        : room.find(FIND_HOSTILE_CREEPS);

    for (let i = 0; i < hostiles.length; i++) {
        const pos = hostiles[i].pos;
        const minX = Math.max(0, pos.x - HOSTILE_AVOID_RADIUS);
        const maxX = Math.min(49, pos.x + HOSTILE_AVOID_RADIUS);
        const minY = Math.max(0, pos.y - HOSTILE_AVOID_RADIUS);
        const maxY = Math.min(49, pos.y + HOSTILE_AVOID_RADIUS);

        for (let x = minX; x <= maxX; x++) {
            for (let y = minY; y <= maxY; y++) {
                matrix.set(x, y, HOSTILE_COST);
            }
        }
    }

    hostileMatrixCache.set(key, matrix);
    return matrix;
}

const SAFE_MOVE_OPTS = {
    reusePath: 75,
    range: 15,
    visualizePathStyle: { stroke: '#ff0000' },
    costCallback: function(roomName, costMatrix) {
        return getHostileCostMatrix(roomName, costMatrix);
    }
};

const BORDER_CLEAR_OPTS = { reusePath: 5, range: 15 };

function sayOnce(creep, text) {
    if (!text || !creep.memory) {
        return;
    }
    if (creep.memory._lastSay !== text) {
        creep.say(text);
        creep.memory._lastSay = text;
    }
}

function ensureRoomMemory(room, targetRoom) {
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
            currentRCL: room.controller ? room.controller.level : 0
        };
    }
}

function getCachedActiveSource(creep) {
    const mem = creep.memory;
    const now = Game.time;

    if (mem._sourceId && (!mem._sourceRefreshTick || now - mem._sourceRefreshTick < SOURCE_REFRESH_INTERVAL)) {
        const cached = Game.getObjectById(mem._sourceId);
        if (cached && cached.energy > 0 && cached.room && cached.room.name === creep.room.name) {
            return cached;
        }
    }

    const found = creep.pos.findClosestByRange(FIND_SOURCES_ACTIVE);
    mem._sourceId = found ? found.id : null;
    mem._sourceRefreshTick = now;
    return found;
}

module.exports = {
    run: function(creep) {
        if (!creep || creep.spawning || !creep.memory || !creep.room) {
            return;
        }
        Memory.globalNumberOfPioneers ++;
        const mem = creep.memory;
        if (mem.immigrated === undefined) {
            mem.immigrated = 0;
        }

        const queueHead = Array.isArray(Memory.claimRoom) && Memory.claimRoom.length > 0
            ? Memory.claimRoom[0]
            : null;

        // 1. Lock Target: Once set, never overwrite from Memory.claimRoom
        if (!mem.targetRoom) {
            if (queueHead) {
                mem.targetRoom = queueHead;
            } else if (mem.immigrated !== 1) {
                Memory.needPioneer = 0;
                return;
            } else {
                mem.targetRoom = creep.room.name;
            }
        }

        const targetRoom = mem.targetRoom;
        if (!targetRoom) {
            return;
        }

        const thisRoom = creep.room.name;
        if (thisRoom === targetRoom && mem.immigrated === 0) {
            mem.immigrated = 1;
        }

        // 2. State Management (Empty = Harvest, Full = Work)
        if (mem.working === undefined) {
            mem.working = false;
        }
        if (mem.working === true && creep.store.getUsedCapacity(RESOURCE_ENERGY) === 0) {
            mem.working = false;
            mem._sourceId = null;
            sayOnce(creep, '⛏️ Mine');
        } else if (mem.working === false && creep.store.getFreeCapacity(RESOURCE_ENERGY) === 0) {
            mem.working = true;
            sayOnce(creep, '🚧 Build');
        }

        // 3. Phase 1: Inter-Room Travel
        if (thisRoom !== targetRoom) {
            sayOnce(creep, '✈️ Pioneer');
            creep.moveTo(getTargetRoomPos(targetRoom), SAFE_MOVE_OPTS);
            return;
        }

        // 4. Border Clearance Guard
        const { x, y } = creep.pos;
        if (x === 0 || x === 49 || y === 0 || y === 49) {
            creep.moveTo(25, 25, BORDER_CLEAR_OPTS);
            return;
        }

        // 5. Phase 2: Target Room Initialization & Operations
        ensureRoomMemory(creep.room, targetRoom);

        if (mem.originRoom === undefined && mem.homeRoom) {
            mem.originRoom = mem.homeRoom;
        }
        if (mem.homeRoom !== targetRoom) {
            mem.homeRoom = targetRoom;
        }

        if (mem.working === true) {
            worklabor.work(creep, targetRoom, null);
        } else {
            const source = getCachedActiveSource(creep);
            taskHarvesting.run(creep, targetRoom, source);
        }
    }
};