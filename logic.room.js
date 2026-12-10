// ==========================================
// logic.room.js
// MODULE IMPORTS
// ==========================================
const Midwife = require('run.Midwife');
const tower = require('structure.tower');
const ticker = require('ticker');
const terminalMarket = require('structure.terminal');
const rampartManagement = require('tick.rampartManagement');
const defenseManager = require('tick.defenseMode');
const resolutionManagement = require('tick.resolutionManagement');
const repairManagement = require('tick.repairManagement');

const CLAIM_ROOM_MIN_RCL = 6;
const SAFE_MODE_DANGEROUS_PARTS_THRESHOLD = 5;
const BREACHED_DEFENSE_HITS_THRESHOLD = 10000;

require('prototype.spawn')();

// ==========================================
// GLOBAL CACHE HELPERS
// ==========================================
function ensureClaimQueue() {
    if (!Array.isArray(Memory.claimRoom)) {
        Memory.claimRoom = [];
    }
    return Memory.claimRoom;
}

function syncClaimQueue(roomName, currentRCL, hasSpawn, isOwned) {
    const queue = ensureClaimQueue();

    if (isOwned && hasSpawn && currentRCL >= CLAIM_ROOM_MIN_RCL) {
        Memory.claimRoom = queue.filter((r) => r !== roomName);
    }

    Memory.claimRoomName = Memory.claimRoom[0] || null;

    if (Memory.claimRoom.length === 0) {
        Memory.needPioneer = 0;
    }
}

function enqueueClaimRoom(roomName) {
    if (!roomName) {
        return;
    }
    const queue = ensureClaimQueue();
    if (!queue.includes(roomName)) {
        queue.push(roomName);
    }
    Memory.claimRoomName = Memory.claimRoom[0] || null;
}

function getRoomCache(roomName, gameTime) {
    if (!global.roomCache) {
        global.roomCache = {};
    }
    if (global.roomCache._lastSweepTick !== gameTime) {
        for (const cachedRoom in global.roomCache) {
            if (cachedRoom !== '_lastSweepTick' && !Game.rooms[cachedRoom]) {
                delete global.roomCache[cachedRoom];
            }
        }
        global.roomCache._lastSweepTick = gameTime;
    }
    if (!global.roomCache[roomName] || global.roomCache[roomName].tick !== gameTime) {
        global.roomCache[roomName] = { tick: gameTime };
    }
    return global.roomCache[roomName];
}

function getHostiles(room, gameTime) {
    const cache = getRoomCache(room.name, gameTime);
    if (!cache.hostiles) {
        cache.hostiles = room.find(FIND_HOSTILE_CREEPS);
    }
    return cache.hostiles;
}

function getSpawns(room, gameTime) {
    const cache = getRoomCache(room.name, gameTime);
    if (!cache.spawns) {
        cache.spawns = room.find(FIND_MY_SPAWNS);
    }
    return cache.spawns;
}

function hasBreachedDefense(room) {
    const structures = room.find(FIND_STRUCTURES);
    for (let i = 0; i < structures.length; i++) {
        const s = structures[i];
        if (
            (s.structureType === STRUCTURE_WALL || s.structureType === STRUCTURE_RAMPART) &&
            s.hits < BREACHED_DEFENSE_HITS_THRESHOLD
        ) {
            return true;
        }
    }
    return false;
}

module.exports = {
    run: function(gameTime, bucket) {
        const shardName = Game.shard.name;
        const isShardX = shardName === 'shardX';

        if (!Memory.rooms) {
            Memory.rooms = {};
        }
        ensureClaimQueue();
        if (Memory.needClaim === undefined) {
            Memory.needClaim = 0;
        }

        const executionProbability = resolutionManagement.getScaleProbability();
        const dynamicBucketThreshold = 500 + (gameTime % 1500);
        const hasSufficientBucket = bucket > dynamicBucketThreshold;
        const isBucketFull = bucket === 10000;
        const frequentUpdateLimiter = Math.max(1, Math.ceil(resolutionManagement.getMidwifeLimiter()));
        const importantTickInterval = Math.max(1, Math.ceil(frequentUpdateLimiter / 8));

        for (const roomName in Game.rooms) {
            const room = Game.rooms[roomName];
            const controller = room.controller;

            if (!controller || !controller.my) {
                continue;
            }

            const currentRCL = controller.level;
            const hostiles = getHostiles(room, gameTime);
            const hasHostiles = hostiles.length > 0;
            const spawnsInRoom = getSpawns(room, gameTime);
            const hasSpawn = spawnsInRoom.length > 0;

            // 1. State & Memory Initialization
            this._initializeRoomMemory(roomName, currentRCL);
            syncClaimQueue(roomName, currentRCL, hasSpawn, true);

            // 2. Automated Defense & Safe Mode Management
            if (hasHostiles) {
                defenseManager.tick(room, hostiles);
                this._manageSafeMode(room, roomName, hostiles, currentRCL, shardName);
            }

            // 3. Epoch & Room Ticker Logic
            ticker.tocker(roomName, gameTime, hostiles);

            // 4. Defensive Structures
            if (hasSufficientBucket || hasHostiles || repairManagement.get(roomName) > 0) {
                tower.run(roomName, hostiles, currentRCL);
                if (!hasHostiles) {
                    rampartManagement.manageRamparts(room);
                }
            }

            // 5. Terminal Commerce Execution
            if (
                room.terminal &&
                (isShardX || isBucketFull || (hasSufficientBucket && Math.random() < executionProbability))
            ) {
                terminalMarket.tick(room, roomName, currentRCL, bucket);
            }

            // 6. Spawner Logic
            const roomIsImportant =
                gameTime % importantTickInterval === 0 &&
                (((Memory.needPioneer === 1 || Memory.needClaim === 1) && Memory.motherRoom === roomName) ||
                    (Memory.atWar === 1 && Memory.fatherRoom === roomName));

            if (hasSpawn) {
                if (gameTime % frequentUpdateLimiter === 0 || roomIsImportant) {
                    Midwife.run(
                        room,
                        roomName,
                        spawnsInRoom[0],
                        spawnsInRoom,
                        room.energyAvailable,
                        room.energyCapacityAvailable,
                        currentRCL,
                        bucket
                    );
                }
            } else {
                enqueueClaimRoom(roomName);
                Memory.needPioneer = 1;
            }

            if (currentRCL < CLAIM_ROOM_MIN_RCL) {
                enqueueClaimRoom(roomName);
                Memory.needPioneer = 1;
            }
        }
    },

    // =========================================================
    // PRIVATE METHODS
    // =========================================================

    _initializeRoomMemory: function(roomName, currentRCL) {
        let roomMem = Memory.rooms[roomName];
        if (!roomMem) {
            roomMem = Memory.rooms[roomName] = {};
        }

        if (roomMem.currentRCL !== currentRCL) {
            roomMem.currentRCL = currentRCL;
        }

        if (typeof roomMem.labState !== 'number') {
            roomMem.labState = 0;
        }

        const activeClaimRoom = Memory.claimRoom[0] || Memory.claimRoomName;
        if (roomName === activeClaimRoom && currentRCL >= 1) {
            Memory.needClaim = 0;
        }
    },

    _manageSafeMode: function(room, roomName, hostiles, currentRCL, shardName) {
        const primaryHostile = hostiles[0];
        const username = primaryHostile.owner.username;

        if ((username !== 'likeafox' && shardName === 'shardX') || shardName === 'shard3') {
            console.log(`[${roomName}] IS BEING INVADED BY ${username}`);
        }

        if (username === 'lp136') {
            Memory.counterAttackMode = 1;
            Memory.attackRoomName = roomName;
        }

        const controller = room.controller;
        if (
            !controller ||
            controller.safeMode ||
            controller.safeModeCooldown ||
            controller.safeModeAvailable === 0
        ) {
            return;
        }

        let dangerousPartsCount = 0;
        hostileLoop:
        for (let i = 0, len = hostiles.length; i < len; i++) {
            const body = hostiles[i].body;
            for (let b = 0, bLen = body.length; b < bLen; b++) {
                const part = body[b];
                if (part.hits <= 0) {
                    continue;
                }
                const type = part.type;
                if (type === WORK || type === ATTACK || type === RANGED_ATTACK) {
                    dangerousPartsCount++;
                    if (dangerousPartsCount > SAFE_MODE_DANGEROUS_PARTS_THRESHOLD) {
                        break hostileLoop;
                    }
                }
            }
        }

        if (dangerousPartsCount <= SAFE_MODE_DANGEROUS_PARTS_THRESHOLD) {
            return;
        }

        let shouldActivate = false;
        if (username === 'lp136' && currentRCL < 5) {
            shouldActivate = true;
        } else if (username !== 'Invader' && username !== 'executrix') {
            shouldActivate = hasBreachedDefense(room);
        }

        if (shouldActivate) {
            const safeModeResult = controller.activateSafeMode();
            if (safeModeResult === OK) {
                const logMsg = `[${roomName}] SAFE MODE ACTIVATED due to hostiles presence at RCL ${currentRCL}.`;
                console.log(logMsg);
                Game.notify(logMsg, 15);
            } else if (safeModeResult !== ERR_BUSY && safeModeResult !== ERR_TIRED) {
                console.log(`[${roomName}] Failed to activate safe mode. Error code: ${safeModeResult}`);
            }
        }
    }
};