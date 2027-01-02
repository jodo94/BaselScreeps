const Midwife = require('run.Midwife');
const tower = require('structure.tower');
const ticker = require('ticker');
const terminalMarket = require('structure.terminal');
const rampartManagement = require('tick.rampartManagement');
const defenseManager = require('tick.defenseMode');
const resolutionManagement = require('tick.resolutionManagement');
const repairManagement = require('tick.repairManagement');

const CLAIM_ROOM_MIN_RCL = 6;
const PIONEER_ENERGY_CAPACITY_THRESHOLD = 1800;
const BREACHED_DEFENSE_HITS_THRESHOLD = 10000;

require('prototype.spawn')();

function ensureClaimQueue() {
    if (!Array.isArray(Memory.claimRoom)) Memory.claimRoom = [];
    return Memory.claimRoom;
}

function syncClaimQueue(roomName, currentRCL, hasSpawn) {
    const queue = ensureClaimQueue();
    if (hasSpawn && currentRCL >= CLAIM_ROOM_MIN_RCL) {
        Memory.claimRoom = queue.filter((r) => r !== roomName);
    }
    Memory.claimRoomName = Memory.claimRoom[0] || null;
    if (Memory.claimRoom.length === 0) Memory.needPioneer = 0;
}

function enqueueClaimRoom(roomName) {
    if (!roomName) return;
    const queue = ensureClaimQueue();
    if (!queue.includes(roomName)) queue.push(roomName);
    Memory.claimRoomName = Memory.claimRoom[0] || null;
}

function getRoomCache(roomName, gameTime) {
    if (!global.roomCache) global.roomCache = {};
    if (global.roomCache._lastSweepTick !== gameTime) {
        for (const cachedRoom in global.roomCache) {
            if (cachedRoom !== '_lastSweepTick' && !Game.rooms[cachedRoom]) {
                delete global.roomCache[cachedRoom];
            }
        }
        global.roomCache._lastSweepTick = gameTime;
    }
    let entry = global.roomCache[roomName];
    if (!entry || entry.tick !== gameTime) {
        entry = global.roomCache[roomName] = { tick: gameTime };
    }
    return entry;
}

function getCachedFind(cache, key, room, findConstant) {
    if (!cache[key]) cache[key] = room.find(findConstant);
    return cache[key];
}

function getSpawnAndExtensionEnergyCapacity(room, cache) {
    if (typeof cache.spawnExtensionCapacity === 'number') return cache.spawnExtensionCapacity;
    const structures = getCachedFind(cache, 'myStructures', room, FIND_MY_STRUCTURES);
    let capacity = 0;
    for (let i = 0; i < structures.length; i++) {
        const s = structures[i];
        if (s.structureType === STRUCTURE_SPAWN || s.structureType === STRUCTURE_EXTENSION) {
            capacity += s.store.getCapacity(RESOURCE_ENERGY);
        }
    }
    cache.spawnExtensionCapacity = capacity;
    return capacity;
}

function hasBreachedDefense(room, cache) {
    const structures = getCachedFind(cache, 'structures', room, FIND_STRUCTURES);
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

        if (!Memory.rooms) Memory.rooms = {};
        ensureClaimQueue();
        if (Memory.needClaim === undefined) Memory.needClaim = 0;

        const executionProbability = resolutionManagement.getScaleProbability();
        const dynamicBucketThreshold = 500 + (gameTime % 1500);
        const hasSufficientBucket = bucket > dynamicBucketThreshold;
        const isBucketFull = bucket === 10000;
        const midwifeLimiter = Math.max(1, Math.ceil(resolutionManagement.getMidwifeLimiter()));
        const importantTickInterval = Math.max(1, Math.ceil(midwifeLimiter/4));

        const isMidwifeNormalTick = gameTime % midwifeLimiter === 0;
        const isMidwifeImportantTick = gameTime % importantTickInterval === 0;

        const needPioneer = Memory.needPioneer === 1;
        const needClaim = Memory.needClaim === 1;
        const atWar = Memory.atWar === 1;
        const motherRoom = Memory.motherRoom;
        const fatherRoom = Memory.fatherRoom;

        let ownedCount = 0;

        for (const roomName in Game.rooms) {
            const room = Game.rooms[roomName];
            const controller = room.controller;
            if (!controller || !controller.my) continue;

            ownedCount++;
            const currentRCL = controller.level;
            const cache = getRoomCache(roomName, gameTime);
            const hostiles = getCachedFind(cache, 'hostiles', room, FIND_HOSTILE_CREEPS);
            const hasHostiles = hostiles.length > 0;
            const spawnsInRoom = getCachedFind(cache, 'mySpawns', room, FIND_MY_SPAWNS);
            const hasSpawn = spawnsInRoom.length > 0;

            this._initializeRoomMemory(roomName, currentRCL);
            syncClaimQueue(roomName, currentRCL, hasSpawn);

            if (hasHostiles) {
                defenseManager.tick(room, hostiles);
                this._manageSafeMode(room, roomName, hostiles, currentRCL, shardName, cache);
                rampartManagement.manageRamparts(room);
            }

            ticker.tocker(roomName, gameTime, hostiles, currentRCL);

            if (hasSufficientBucket || hasHostiles || repairManagement.get(roomName) > 0) {
                tower.run(roomName, hostiles, currentRCL);
                if (!hasHostiles) rampartManagement.manageRamparts(room);
            }

            if (
                room.terminal &&
                (isShardX || isBucketFull || (hasSufficientBucket && Math.random() < executionProbability))
            ) {
                terminalMarket.tick(room, roomName, currentRCL, bucket);
            }

            if (hasSpawn) {
                const roomIsImportant =
                    isMidwifeImportantTick &&
                    (((needPioneer || needClaim) && motherRoom === roomName) ||
                        (atWar && fatherRoom === roomName) ||
                        currentRCL < 8);
                if (isMidwifeNormalTick || roomIsImportant) {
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
            }

            const spawnAndExtensionCapacity = getSpawnAndExtensionEnergyCapacity(room, cache);
            if (!hasSpawn || (currentRCL < CLAIM_ROOM_MIN_RCL && spawnAndExtensionCapacity < PIONEER_ENERGY_CAPACITY_THRESHOLD)) {
                enqueueClaimRoom(roomName);
                Memory.needPioneer = 1;
            }
        }

        return ownedCount;
    },

    _initializeRoomMemory: function(roomName, currentRCL) {
        const roomMem = Memory.rooms[roomName] || (Memory.rooms[roomName] = {});
        if (roomMem.currentRCL !== currentRCL) roomMem.currentRCL = currentRCL;
        if (typeof roomMem.labState !== 'number') roomMem.labState = 0;

        const activeClaimRoom = Memory.claimRoom[0] || Memory.claimRoomName;
        if (roomName === activeClaimRoom && currentRCL >= 1) {
            Memory.needClaim = 0;
        }
    },

    _manageSafeMode: function(room, roomName, hostiles, currentRCL, shardName, cache) {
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
        if (!controller || controller.safeMode || controller.safeModeCooldown || controller.safeModeAvailable === 0) {
            return;
        }

        let dangerousPartsCount = 0;
        outer: for (let i = 0; i < hostiles.length; i++) {
            const body = hostiles[i].body;
            for (let b = 0; b < body.length; b++) {
                const part = body[b];
                if (part.hits <= 0) continue;
                const t = part.type;
                if (t === WORK || t === ATTACK || t === RANGED_ATTACK) {
                    if (++dangerousPartsCount > 5) break outer;
                }
            }
        }
        if (dangerousPartsCount <= 5) return;

        let shouldActivate = false;
        if (username === 'lp136' && currentRCL < 5) {
            shouldActivate = true;
        } else if (username !== 'Invader' && username !== 'executrix') {
            shouldActivate = hasBreachedDefense(room, cache);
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