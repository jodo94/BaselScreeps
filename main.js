 // ==========================================
// MODULE IMPORTS
// ==========================================
const arbitragePixel = require('arbitrage.pixel');
const arbitrageCPU = require('arbitrage.cpu');
const arbitrageAccess = require('arbitrage.access');
const Era = require('tick.Era');
const creepLogic = require('logic.creep');
const roomLogic = require('logic.room');
const marketData = require('MarketData');
const mpi = require('Treasury.MarketPriceIndex');
const treasury = require('Treasury');
const WealthCalculator = require('Treasury.WealthCalculator');
const WealthInEnergyCalculator = require('Treasury.EnergyWealthCalculator');
const bucketTracker = require('bucketTracker');
const traderLedger = require('Treasury.TraderLedger');
const codeTracker = require('codeTracker');
const resolutionManagement = require('tick.resolutionManagement');
require('prototype.spawn')();
require('showDamage');

// ==========================================
// GLOBAL BINDINGS & CONSOLE FUNCTIONS
// ==========================================
global.energyWealthCalc = WealthInEnergyCalculator;
global.nomWealthCalc = WealthCalculator;
global.marketData = marketData;
global.mpi = mpi;
global.Era = Era;
global.treasury = treasury;
global.traderLedger = traderLedger;
global.resolution = resolutionManagement;

global.launchNukeFromRoom = function (sourceRoom, targetRoom, x, y) {
    if (typeof sourceRoom !== 'string' || typeof targetRoom !== 'string') return ERR_INVALID_ARGS;
    if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x > 49 || y < 0 || y > 49) return ERR_INVALID_ARGS;

    const origin = Game.rooms[sourceRoom];
    if (!origin || !origin.controller || !origin.controller.my) return ERR_NOT_OWNER;

    const nuker = origin.find(FIND_MY_STRUCTURES, { filter: (s) => s.structureType === STRUCTURE_NUKER })[0];
    if (!nuker) return ERR_INVALID_TARGET;
    if (nuker.cooldown > 0) return ERR_TIRED;
    if (nuker.store.getFreeCapacity(RESOURCE_ENERGY) > 0 || nuker.store.getFreeCapacity(RESOURCE_GHODIUM) > 0) {
        return ERR_NOT_ENOUGH_RESOURCES;
    }
    return nuker.launchNuke(new RoomPosition(x, y, targetRoom));
};

global.toggleWar = function() {
    Memory.atWar = Memory.atWar == 1 ? 0 : 1;
    clearResourceOrders(RESOURCE_ENERGY);
    treasury.report();
};

global.clearResourceOrders = function(resourceType) {
    let count = 0;
    for (const orderId in Game.market.orders) {
        if (Game.market.orders[orderId].resourceType === resourceType) {
            Game.market.cancelOrder(orderId);
            count++;
        }
    }
    return count === 0
        ? `No active orders found for ${resourceType}.`
        : `Success! Wiped ${count} orders for ${resourceType} from the market.`;
};

global.debugMode = function(level) {
    if (level === undefined) {
        return `⚠️ Please provide a debug level. (e.g., debugMode(1) or debugMode(0))\nCurrent level: ${Memory.debug}`;
    }
    const normalized = Number.isInteger(level) ? level : String(level);
    Memory.debug = normalized;
    return normalized === 0 || normalized === '0'
        ? '🛑 Debug mode disabled (Level 0).'
        : `🛠️ Debug mode activated at Level ${normalized}!`;
};

global.clearAllOrders = function() {
    const orderIds = Object.keys(Game.market.orders);
    if (orderIds.length === 0) return 'Market is already clear. No active orders found.';
    for (let i = 0; i < orderIds.length; i++) Game.market.cancelOrder(orderIds[i]);
    return `Success! Wiped ${orderIds.length} orders from the market.`;
};

global.sendResource = function(resourceType, targetRoomName, keepAmount = 0) {
    if (!resourceType || typeof resourceType !== 'string') {
        console.log('❌ [consolidateResource] Invalid resourceType.');
        return { roomsSent: 0, totalSent: 0 };
    }
    if (!targetRoomName || typeof targetRoomName !== 'string') {
        console.log('❌ [consolidateResource] Invalid targetRoomName.');
        return { roomsSent: 0, totalSent: 0 };
    }
    if (typeof keepAmount !== 'number' || Number.isNaN(keepAmount) || keepAmount < 0) {
        console.log('❌ [consolidateResource] keepAmount must be a non-negative number.');
        return { roomsSent: 0, totalSent: 0 };
    }

    let roomsSent = 0;
    let totalSent = 0;

    for (const roomName in Game.rooms) {
        if (roomName === targetRoomName) continue;
        const room = Game.rooms[roomName];
        if (!room || !room.controller || !room.controller.my) continue;
        const terminal = room.terminal;
        if (!terminal || !terminal.my || terminal.cooldown > 0) continue;

        const usedResource = terminal.store.getUsedCapacity(resourceType) || 0;
        let amountToSend = usedResource - keepAmount;
        if (amountToSend <= 0) continue;

        if (resourceType === RESOURCE_ENERGY) {
            let candidate = amountToSend;
            let fee = Game.market.calcTransactionCost(candidate, roomName, targetRoomName);
            while (candidate > 0 && candidate + fee > usedResource - keepAmount) {
                const excess = (candidate + fee) - (usedResource - keepAmount);
                candidate -= Math.max(1, Math.ceil(excess / 2));
                fee = Game.market.calcTransactionCost(candidate, roomName, targetRoomName);
            }
            amountToSend = candidate;
            if (amountToSend <= 0) continue;
        } else {
            const availableEnergy = terminal.store.getUsedCapacity(RESOURCE_ENERGY) || 0;
            const fee = Game.market.calcTransactionCost(amountToSend, roomName, targetRoomName);
            if (availableEnergy < fee) {
                amountToSend = Math.floor(amountToSend * (availableEnergy / Math.max(1, fee)));
                if (amountToSend <= 0) continue;
            }
        }

        const tag = `Consolidate ${resourceType} -> ${targetRoomName}`;
        const result = terminal.send(resourceType, amountToSend, targetRoomName, tag);
        if (result === OK) {
            roomsSent++;
            totalSent += amountToSend;
            console.log(`📤 [consolidateResource] Sent ${amountToSend} ${resourceType} from ${roomName} to ${targetRoomName} (kept ${keepAmount}).`);
        } else {
            console.log(`⚠️ [consolidateResource] terminal.send failed from ${roomName} to ${targetRoomName} (code: ${result}).`);
        }
    }

    console.log(`📦 [consolidateResource] Done -> ${targetRoomName}: ${totalSent} ${resourceType} across ${roomsSent} room(s).`);
    return { roomsSent, totalSent };
};

global.sendEnergy = function(targetRoomName) {
    const SEND_AMOUNT = 10000;
    if (!targetRoomName || typeof targetRoomName !== 'string') {
        console.log('❌ [sendEnergy5k] Invalid targetRoomName.');
        return 0;
    }

    let sentCount = 0;
    for (const roomName in Game.rooms) {
        if (roomName === targetRoomName) continue;
        const room = Game.rooms[roomName];
        if (!room || !room.controller || !room.controller.my) continue;
        const terminal = room.terminal;
        if (!terminal || !terminal.my || terminal.cooldown > 0) continue;

        const fee = Game.market.calcTransactionCost(SEND_AMOUNT, roomName, targetRoomName);
        const availableEnergy = terminal.store.getUsedCapacity(RESOURCE_ENERGY) || 0;
        if (availableEnergy >= SEND_AMOUNT + fee) {
            const result = terminal.send(RESOURCE_ENERGY, SEND_AMOUNT, targetRoomName, 'Manual 5k Energy Send');
            if (result === OK) {
                sentCount++;
                console.log(`⚡ [sendEnergy5k] Sent ${SEND_AMOUNT} energy from ${roomName} to ${targetRoomName} (Fee: ${fee}).`);
            } else {
                console.log(`⚠️ [sendEnergy5k] terminal.send failed from ${roomName} to ${targetRoomName} with code: ${result}`);
            }
        }
    }
    console.log(`📦 [sendEnergy5k] Completed broadcast to ${targetRoomName}. Rooms sent: ${sentCount}.`);
    return sentCount;
};

if (Game.shard.name === 'shard3') {
    Memory.motherRoom = 'E49S54';
    Memory.fatherRoom = 'E49S54';
}

function normalizeClaimRooms() {
    if (Array.isArray(Memory.claimRoom)) {
        Memory.claimRoomName = Memory.claimRoom[0] || null;
        if (Memory.claimRoom.length === 0) Memory.needPioneer = 0;
        return;
    }

    const seedRooms = [];
    if (typeof Memory.claimRoom === 'string' && Memory.claimRoom.length > 0) seedRooms.push(Memory.claimRoom);
    if (typeof Memory.claimRoomName === 'string' && Memory.claimRoomName.length > 0 && !seedRooms.includes(Memory.claimRoomName)) {
        seedRooms.push(Memory.claimRoomName);
    }
    if (typeof Memory.buildRoomName === 'string' && Memory.buildRoomName.length > 0 && !seedRooms.includes(Memory.buildRoomName)) {
        seedRooms.push(Memory.buildRoomName);
    }
    Memory.claimRoom = seedRooms;
    Memory.claimRoomName = seedRooms[0] || null;
    if (seedRooms.length === 0) Memory.needPioneer = 0;
}

function initializeMemory() {
    if (Memory.needStarGate === undefined) Memory.needStarGate = 0;
    if (Memory.atWar === undefined) Memory.atWar = 0;
    if (Memory.debug === undefined) Memory.debug = 0;
    if (Memory.wallet === undefined) Memory.wallet = Game.market.credits + 1;
    if (Memory.linearResolutionScale === undefined) Memory.linearResolutionScale = 0;
    normalizeClaimRooms();
}

function cleanupCreepMemory() {
    const creeps = Game.creeps;
    const memCreeps = Memory.creeps;
    for (const name in memCreeps) {
        if (!creeps[name]) {
            delete memCreeps[name];
            console.log(`[Memory Management] Clearing non-existing creep memory: ${name}`);
        }
    }
}

module.exports.loop = function () {
    const gameTime = Game.time;
    const bucket = Game.cpu.bucket;
    const shard = Game.shard.name;

    // Phase 1
    initializeMemory();
    cleanupCreepMemory();
    codeTracker.checkAndUpdate();

    // Phase 2
    const ownedRoomsCount = roomLogic.run(gameTime, bucket);
    if (Memory.numOfEstates === undefined) Memory.numOfEstates = ownedRoomsCount;
    creepLogic.run(bucket);

    // Phase 3
    if (shard === 'shardX') {
        const treasuryOnTarget = Memory.TreasuryonTarget ?? true;
        const treasurySolvent = Memory.TreasurySolvent ?? true;
        arbitragePixel.run(treasurySolvent);
        arbitrageCPU.run(treasuryOnTarget);
        arbitrageAccess.run(treasuryOnTarget);
    }

    // Phase 4
    if (gameTime % 10800 === 0) traderLedger.updateAll();

    if (Memory.nextEraTick === undefined) Memory.nextEraTick = gameTime + 57600;
    if (gameTime >= Memory.nextEraTick) {
        Memory.Era = (Memory.Era || 0) + 1;
        Memory.nextEraTick += 57600;
        if (Memory.nextEraTick <= gameTime) {
            console.log('[Timekeeping] Prolonged delay detected. Fast-forwarding Era schedule.');
            Memory.nextEraTick = gameTime + 57600;
        }
    }

    if (gameTime % 50 === 0) {
        const now = new Date();
        const utcDay = now.getUTCDay();
        const utcHour = now.getUTCHours();
        const dateString = now.toISOString().slice(0, 10);

        if (utcHour === 22 && Memory.lastMarketDataDate !== dateString) {
            marketData.update();
            Memory.lastMarketDataDate = dateString;
        }

        if (utcDay === 1) {
            const utcYear = now.getUTCFullYear();
            const utcMonth = now.getUTCMonth();
            const utcDate = now.getUTCDate();
            const isTargetWindow = (utcYear === 2026 && utcMonth === 11) || (utcYear === 2027 && utcMonth === 0);

       
            if (Memory.numOfEstates !== ownedRoomsCount) Memory.numOfEstates = ownedRoomsCount;

            if (Memory.lastArchiveDate !== dateString) {
                const isQuarterMonth = utcMonth % 3 === 0;
                const isFirstWeek = utcDate <= 7;

                treasury.report();
                treasury.checkPower();

                if (isQuarterMonth && isFirstWeek) {
                    console.log(`🏦 Treasury: First Monday of Fiscal Quarter (${dateString}). Executing Full Reset & Archive...`);
                    traderLedger.archive();
                    traderLedger.archivePerma();
                    traderLedger.reset();
                    treasury.reset();
                } else {
                    console.log(`🏦 Treasury: Executing Routine Weekly Archive (${dateString})...`);
                    traderLedger.archive();
                    treasury.archive();
                }
                Memory.lastArchiveDate = dateString;
            }
        }
    }

    // Phase 5
    const debugMode = Memory.debug;
    const bucketTrackerAvgGain = bucketTracker.getAverageGain();
    bucketTracker.run(bucket);

    if (debugMode === -2) {
        bucketTracker.reset(bucket);
        Memory.debug = 2;
    } else if (debugMode === 'resolution') {
        console.log(resolutionManagement.report());
    }

    if (typeof bucket === 'number') {
        if (bucket < 9900 && bucketTrackerAvgGain < 0.44) {
            resolutionManagement.recordBucketError(false, bucket, bucketTrackerAvgGain);
        } else if (bucket >= 9900 || bucketTrackerAvgGain > 3) {
            resolutionManagement.tryStepDown(bucket, bucketTrackerAvgGain);
        }
    }

    if (gameTime % 200 === 0 || debugMode === -1 || debugMode === 2) {
        const cpuUsed = Game.cpu.getUsed();
        console.log(`[CPU Monitor] Shard: ${shard} | Used: ${cpuUsed.toFixed(2)} | Bucket: ${bucket} | Avg. Gain: ${bucketTrackerAvgGain}`);
    }
};