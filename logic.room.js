// ==========================================
// logic.room.js
// MODULE IMPORTS
// ==========================================
const Midwife = require('run.Midwife');
const tower = require('structure.tower');
const ticker = require('ticker');
const terminalMarket = require('structure.terminal');
const rampartManagement = require('tick.rampartManagement');
const defenseManager = require('tick.defenseMode'); // Integrated Defense Manager
const resolutionManagement = require('tick.resolutionManagement');
const repairManagement = require('tick.repairManagement');
const claimRoomMinimumRCL = 6;

require('prototype.spawn')();

// ==========================================
// GLOBAL CACHE HELPERS
// ==========================================
function syncClaimQueue(roomName, currentRCL, hasSpawn, isOwned) {
    if (!Array.isArray(Memory.claimRoom)) {
        Memory.claimRoom = [];
    }

    // Remove room once claim/pioneer requirements are met (owned + spawn + RCL >= claimRoomMinimumRCL)
    if (isOwned && hasSpawn && currentRCL >= claimRoomMinimumRCL) {
        Memory.claimRoom = Memory.claimRoom.filter(r => r !== roomName);
    }

    Memory.claimRoomName = Memory.claimRoom[0] || null;

    if (Memory.claimRoom.length === 0) {
        Memory.needPioneer = 0;
    }
}

function enqueueClaimRoom(roomName) {
    if (!roomName) return;
    if (!Array.isArray(Memory.claimRoom)) {
        Memory.claimRoom = [];
    }
    if (!Memory.claimRoom.includes(roomName)) {
        Memory.claimRoom.push(roomName);
    }
    Memory.claimRoomName = Memory.claimRoom[0] || null;
}

function validateCache(roomName) {
    if (!global.roomCache) global.roomCache = {};
    if (!global.roomCache[roomName] || global.roomCache[roomName].tick !== Game.time) {
        global.roomCache[roomName] = { tick: Game.time };
    }
}

function getHostiles(room) {
    validateCache(room.name);
    if (!global.roomCache[room.name].hostiles) {
        global.roomCache[room.name].hostiles = room.find(FIND_HOSTILE_CREEPS);
    }
    return global.roomCache[room.name].hostiles;
}

function getSpawns(room) {
    validateCache(room.name);
    if (!global.roomCache[room.name].spawns) {
        // Direct native lookup instead of filtering all FIND_MY_STRUCTURES
        global.roomCache[room.name].spawns = room.find(FIND_MY_SPAWNS);
    }
    return global.roomCache[room.name].spawns;
}

module.exports = {
    run: function(gameTime, bucket) {
        const shardName = Game.shard.name;
        const isShardX = (shardName === 'shardX');

        // Ensure top-level Memory objects exist once per tick
        if (!Memory.rooms) Memory.rooms = {};
        if (!Array.isArray(Memory.claimRoom)) Memory.claimRoom = [];
        if (Memory.needClaim === undefined) Memory.needClaim = 0;

        // Hoist loop-invariant resolution and bucket checks outside the room loop
        const executionProbability = resolutionManagement.getScaleProbability();
        const dynamicBucketThreshold = 500 + (gameTime % 1500);
        const hasSufficientBucket = (bucket > dynamicBucketThreshold);
        const isBucketFull = (bucket === 10000);

        for (const roomName in Game.rooms) {
            const room = Game.rooms[roomName];
            const controller = room.controller;

            // ---------------------------------------------------------
            // EARLY EXIT: Only manage owned rooms
            // ---------------------------------------------------------
            if (!controller || !controller.my) continue;

            const currentRCL = controller.level;
            const hostiles = getHostiles(room);
            const hasHostiles = hostiles.length > 0;
            const spawnsInRoom = getSpawns(room);
            const hasSpawn = spawnsInRoom.length > 0;

            // 1. State & Memory Initialization
            this._initializeRoomMemory(roomName, currentRCL);

            // Sync claim queue state for owned rooms so completed rooms are pruned and claimRoomName updates
            syncClaimQueue(roomName, currentRCL, hasSpawn, true);

            // 2. Automated Defense Management Integration
            if (hasHostiles) {
                defenseManager.tick(room, hostiles);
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

            // 5. Terminal Commerce Execution (Probabilistic & Shard-based CPU scaling)
            if (
                room.terminal &&
                (isShardX || isBucketFull || (hasSufficientBucket && Math.random() < executionProbability))
            ) {
                terminalMarket.tick(room, roomName, currentRCL, bucket);
            }

            const frequentUpdateLimiter = resolutionManagement.getMidwifeLimiter();
            const roomIsImportant =
                (gameTime % Math.ceil(frequentUpdateLimiter / 8) === 0) &&
                (((Memory.needPioneer == 1 || Memory.needClaim == 1) && Memory.motherRoom == roomName) ||
                    (Memory.atWar == 1 && Memory.fatherRoom == roomName));

            // 6. Spawner & Safe Mode Logic
            if (hasSpawn) {
                if (gameTime % Math.ceil(frequentUpdateLimiter) === 0 || roomIsImportant) {
                    // Note: spawnEnergyManagement.tick(roomName) is already called inside Midwife.run()
                    const energy = room.energyAvailable;
                    const discretionaryEnergy = room.energyCapacityAvailable;

                    Midwife.run(room, roomName, spawnsInRoom[0], spawnsInRoom, energy, discretionaryEnergy, currentRCL, bucket);

                    if (hasHostiles) {
                        this._manageSafeMode(room, roomName, hostiles, currentRCL, shardName);
                    }
                }
            } else {
                // Failsafe: Trigger pioneer logic if spawn is destroyed
                enqueueClaimRoom(roomName);
                Memory.needPioneer = 1;
            }

            // Failsafe: Trigger pioneer logic if RCL drops below functional baseline
            if (currentRCL < claimRoomMinimumRCL) {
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

        // Automated Sanitation for Lab State
        if (typeof roomMem.labState !== 'number') {
            roomMem.labState = 0;
        }

        const activeClaimRoom = Array.isArray(Memory.claimRoom) ? Memory.claimRoom[0] : Memory.claimRoomName;
        if (roomName === activeClaimRoom && currentRCL >= 1) {
            Memory.needClaim = 0;
        }
    },

    _manageSafeMode: function(room, roomName, hostiles, currentRCL, shardName) {
        const primaryHostile = hostiles[0];
        const username = primaryHostile.owner.username;

        // Hardcoded Diplomacy & Logging
        if ((username !== 'likeafox' && shardName === 'shardX') || shardName === 'shard3') {
            console.log(`[${roomName}] IS BEING INVADED BY ${username}`);
        }

        // Hardcoded Counter-Attack Protocol
        if (username === 'lp136') {
            Memory.counterAttackMode = 1;
            Memory.attackRoomName = roomName;
        }

        // Early Exit: Skip body scans and structure searches if Safe Mode cannot be activated
        const controller = room.controller;
        if (
            controller.safeMode ||
            controller.safeModeCooldown ||
            controller.safeModeAvailable === 0
        ) {
            return;
        }

        // Single-pass body inspection with early break once > 5 dangerous parts are found
        let dangerousPartsCount = 0;
        hostileLoop:
        for (let i = 0, len = hostiles.length; i < len; i++) {
            const body = hostiles[i].body;
            for (let b = 0, bLen = body.length; b < bLen; b++) {
                const part = body[b];
                if (part.hits <= 0) continue;

                const type = part.type;
                if (type === WORK || type === ATTACK || type === RANGED_ATTACK) {
                    dangerousPartsCount++;
                    if (dangerousPartsCount > 5) break hostileLoop;
                }
            }
        }

        // Early Exit: If the threat lacks offensive capability, abort heavy defense calculations
        if (dangerousPartsCount <= 5) return;

        let shouldActivate = false;
        // Hardcoded Safe Mode Exceptions
        if (username === 'lp136' && currentRCL < 5) {
            shouldActivate = true;
        } else if (username !== 'Invader' && username !== 'executrix') {
            // Lazy Evaluation: Only run expensive FIND_STRUCTURES if a valid player threat exists
            const breachedDefenses = room.find(FIND_STRUCTURES, {
                filter: (s) => (s.structureType === STRUCTURE_WALL || s.structureType === STRUCTURE_RAMPART) && s.hits < 10000
            });

            if (breachedDefenses.length > 0) {
                shouldActivate = true;
            }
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