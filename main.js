// ==========================================
// MODULE IMPORTS
// ==========================================
const arbitragePixel = require('arbitrage.pixel');
const arbitrageCPU = require('arbitrage.cpu');
const arbitrageAccess = require('arbitrage.access');
const Epoch = require('tick.Epoch');
const Era = require('tick.Era');
const creepLogic = require('logic.creep');
const roomLogic = require('logic.room');
const marketData = require('MarketData');
const mpi = require('Treasury.MarketPriceIndex');
const treasury = require('Treasury');
const MemberManager = require('CODEmemberManager');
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
  if (typeof sourceRoom !== 'string' || typeof targetRoom !== 'string') {
    return ERR_INVALID_ARGS;
  }
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || x > 49 || y < 0 || y > 49) {
    return ERR_INVALID_ARGS;
  }

  const origin = Game.rooms[sourceRoom];
  if (!origin || !origin.controller || !origin.controller.my) {
    return ERR_NOT_OWNER;
  }

  const nuker = origin.find(FIND_MY_STRUCTURES, {
    filter: (s) => s.structureType === STRUCTURE_NUKER
  })[0];

  if (!nuker) {
    return ERR_INVALID_TARGET;
  }
  if (nuker.cooldown > 0) {
    return ERR_TIRED;
  }
  if (
    nuker.store.getFreeCapacity(RESOURCE_ENERGY) > 0 ||
    nuker.store.getFreeCapacity(RESOURCE_GHODIUM) > 0
  ) {
    return ERR_NOT_ENOUGH_RESOURCES;
  }

  const pos = new RoomPosition(x, y, targetRoom);
  return nuker.launchNuke(pos);
};
global.toggleWar = function(){
    if(Memory.atWar == 0){
        Memory.atWar = 1;
    } else if (Memory.atWar == 1){
        Memory.atWar = 0;
    }
    clearResourceOrders(RESOURCE_ENERGY);
    treasury.report();
}
global.clearResourceOrders = function(resourceType) {
    let count = 0;
    
    // Loop through all your active orders
    for (const orderId in Game.market.orders) {
        const order = Game.market.orders[orderId];
        
        // Check if the order matches the target resource
        if (order.resourceType === resourceType) {
            Game.market.cancelOrder(orderId);
            count++;
        }
    }
    
    if (count === 0) {
        return `No active orders found for ${resourceType}.`;
    }
    
    return `Success! Wiped ${count} orders for ${resourceType} from the market.`;
};

global.debugMode = function(level) {
    if (level === undefined) {
        return `⚠️ Please provide a debug level. (e.g., debugMode(1) or debugMode(0))\nCurrent level: ${Memory.debug}`;
    }
    
    // Check if the input is a valid integer. If not, convert it to a string.
    if (!Number.isInteger(level)) {
        level = String(level);
    }
    
    Memory.debug = level;
    
    // Use loose equality (==) or check both types so that passing "0" also disables it
    if (level === 0 || level === "0") {
        return `🛑 Debug mode disabled (Level 0).`;
    } else {
        return `🛠️ Debug mode activated at Level ${level}!`;
    }
};

// Console tool to quickly wipe all active market orders
global.clearAllOrders = function() {
    const orderIds = Object.keys(Game.market.orders);
    const count = orderIds.length;

    if (count === 0) {
        return "Market is already clear. No active orders found.";
    }

    orderIds.forEach(id => Game.market.cancelOrder(id));
    return `Success! Wiped ${count} orders from the market.`;
};
/**
 * Sends 5,000 energy to targetRoomName from ALL eligible owned rooms' terminals.
 * @param {string} targetRoomName - Destination room name (e.g. 'E45S48').
 * @returns {number} Number of rooms that successfully sent energy.
 */
 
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
        const availableEnergy = terminal.store.getUsedCapacity(RESOURCE_ENERGY) || 0;

        let amountToSend = usedResource - keepAmount;
        if (amountToSend <= 0) continue;

        // When consolidating energy, account for the transfer fee out of the same pool
        if (resourceType === RESOURCE_ENERGY) {
            // Iteratively solve max sendable amount so amount + fee <= usedResource - keepAmount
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
            const fee = Game.market.calcTransactionCost(amountToSend, roomName, targetRoomName);
            if (availableEnergy < fee) {
                // Scale down amount if energy in terminal cannot cover full transfer fee
                const ratio = availableEnergy / Math.max(1, fee);
                amountToSend = Math.floor(amountToSend * ratio);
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

global.sendEnergy5k = function(targetRoomName) {
    const SEND_AMOUNT = 5000;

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
        const totalEnergyNeeded = SEND_AMOUNT + fee;
        const availableEnergy = terminal.store.getUsedCapacity(RESOURCE_ENERGY) || 0;

        if (availableEnergy >= totalEnergyNeeded) {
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

const ownedRoomsCount = Object.values(Game.rooms).filter(r => r.controller && r.controller.my).length;

// ==========================================
// INITIALIZATION HELPERS
// ==========================================
if (Game.shard.name == 'shard3') {
   
    Memory.motherRoom = 'E49S54';
    Memory.fatherRoom = 'E49S54';
}

function normalizeClaimRooms() {
    if (!Array.isArray(Memory.claimRoom)) {
        const seedRooms = [];
        if (typeof Memory.claimRoom === 'string' && Memory.claimRoom.length > 0) {
            seedRooms.push(Memory.claimRoom);
        }
        if (typeof Memory.claimRoomName === 'string' && Memory.claimRoomName.length > 0 && !seedRooms.includes(Memory.claimRoomName)) {
            seedRooms.push(Memory.claimRoomName);
        }
        if (typeof Memory.buildRoomName === 'string' && Memory.buildRoomName.length > 0 && !seedRooms.includes(Memory.buildRoomName)) {
            seedRooms.push(Memory.buildRoomName);
        }
        Memory.claimRoom = seedRooms;
    }

    if (Memory.claimRoom.length === 0) {
        Memory.needPioneer = 0;
        Memory.claimRoomName = null;
    } else {
        Memory.claimRoomName = Memory.claimRoom[0];
    }
}

function initializeMemory() {
    // Establish default macroeconomic and state parameters
    if (Memory.needStarGate === undefined) Memory.needStarGate = 0;
    if (Memory.atWar === undefined) Memory.atWar = 0;
    if (Memory.debug === undefined) Memory.debug = 0;
    if (Memory.wallet === undefined) Memory.wallet = Game.market.credits + 1;
    if (Memory.numOfEstates === undefined) Memory.numOfEstates = ownedRoomsCount;
    if (Memory.linearResolutionScale === undefined) Memory.linearResolutionScale = 0;
    normalizeClaimRooms();
}

function cleanupCreepMemory() {
    // Prevent memory bloat by clearing data of deceased creeps
    for (const name in Memory.creeps) {
        if (!Game.creeps[name]) {
            delete Memory.creeps[name];
            console.log(`[Memory Management] Clearing non-existing creep memory: ${name}`);
        }
    }
}

// ==========================================
// MAIN EXECUTION LOOP
// ==========================================
module.exports.loop = function () {
    const gameTime = Game.time;
    const bucket = Game.cpu.bucket;
    const shard = Game.shard.name;

    // --- PHASE 1: State Initialization & Cleanup ---
    initializeMemory();
    cleanupCreepMemory();
    codeTracker.checkAndUpdate();

    // --- PHASE 2: Core Logic Execution (Rooms & Creeps) ---

    roomLogic.run(gameTime, bucket);
    creepLogic.run(bucket);

    // --- PHASE 3: High-Frequency Market Operations ---
    const treasuryOnTarget = Memory.TreasuryonTarget ?? true;
    const treasurySolvent = Memory.TreasurySolvent ?? true;
    // Execute shard-specific arbitrage
    if (shard == 'shardX'){
        arbitragePixel.run(treasurySolvent);
        arbitrageCPU.run(treasuryOnTarget);
        arbitrageAccess.run(treasuryOnTarget);
    }
    // --- PHASE 4: Macroeconomic Cycles & Timekeeping ---
    if (gameTime % 10800 === 0){
        traderLedger.updateAll();
    }
    
    // Initialize the threshold target for the Era cycle if it does not exist
    if (typeof Memory.nextEraTick === 'undefined') {
        Memory.nextEraTick = gameTime + 57600;
    }

    // 1. Maintain and Update Memory.Era 
    if (gameTime >= Memory.nextEraTick) {
        if (typeof Memory.Era === 'undefined') Memory.Era = 0;
        Memory.Era += 1;
        
        Memory.nextEraTick += 57600; 
        
        // Failsafe: If the script was offline for >1 Era, reset relative to present
        if (Memory.nextEraTick <= gameTime) {
            console.log(`[Timekeeping] Prolonged delay detected. Fast-forwarding Era schedule.`);
            Memory.nextEraTick = gameTime + 57600; 
        }
    }

    // 2, 3 & 4. Daily MarketData Update (Penultimate Hour), Weekly Reporting, and Quarterly Reset
    const now = new Date();
    const utcDay = now.getUTCDay();    // 0 = Sunday, 1 = Monday, ..., 6 = Saturday
    const utcHour = now.getUTCHours(); // 0-23 (22 = Penultimate hour of the day, 22:00-22:59 UTC)

    // Execute marketData.update() ONCE a day on the penultimate hour (Hour 22 UTC)
    if (utcHour === 22) {
        const todayString = now.toISOString().split('T')[0];
        if (Memory.lastMarketDataDate !== todayString) {
            marketData.update();
            Memory.lastMarketDataDate = todayString;
        }
    }

    // Only process on Mondays
    if (utcDay === 1 ) {
        const dateString = now.toISOString().split('T')[0];
        
        if (Memory.numOfEstates !== ownedRoomsCount) {
            Memory.numOfEstates = ownedRoomsCount;
        }
        // Ensure this only runs once per Monday
        if (Memory.lastArchiveDate !== dateString) {
            const utcMonth = now.getUTCMonth(); // 0-11
            const utcDate = now.getUTCDate();   // 1-31

            const isQuarterMonth = (utcMonth % 3 === 0); // Jan (0), Apr (3), Jul (6), Oct (9)
            const isFirstWeek = (utcDate <= 7);

            // Execute Monday Macroeconomic Reporting
            treasury.report();
            treasury.checkPower();

            if (isQuarterMonth && isFirstWeek) {
                // QUARTERLY RESET (First Monday of the Quarter)
                console.log(`🏦 Treasury: First Monday of Fiscal Quarter (${dateString}). Executing Full Reset & Archive...`);
                
                traderLedger.archive();
                traderLedger.archivePerma();
                traderLedger.reset();
                
                // treasury.reset() inherently calls treasury.archive() - NO double archiving
                treasury.reset(); 

            } else {
                // STANDARD WEEKLY ARCHIVE (All other Mondays)
                console.log(`🏦 Treasury: Executing Routine Weekly Archive (${dateString})...`);
                
                traderLedger.archive();
                treasury.archive(); 
            }

            // Lock the execution for today so it doesn't run every tick
            Memory.lastArchiveDate = dateString;
        }
    }

    // --- PHASE 5: Telemetry & Diagnostics ---
    let debugMode = Memory.debug;
    

    
    bucketTracker.run(bucket);
    
    if (debugMode === -2){
        bucketTracker.reset(bucket);
        Memory.debug = 2;
    } else if (debugMode == 'resolution'){
        console.log(resolutionManagement.report());
    }

    // Dynamic Resolution Scaling (Non-shardX only)
    if (shard != 'shardX'){
        if (bucket < 3000 && Game.time >= (Memory.nextBucketErrorAllowedTick || 0)) {
            resolutionManagement.recordBucketError();
            Memory.nextBucketErrorAllowedTick = Game.time + 1000;
        } else if (bucket >=8000) {
            resolutionManagement.tryStepDown(bucket);
        }
    }
    
        // Executes every 200 ticks to preserve CPU and limit console output saturation.
    if (gameTime % 200 === 0 || debugMode === -1 || debugMode === 2) {
        const cpuUsed = Game.cpu.getUsed();
        console.log(`[CPU Monitor] Shard: ${shard} | Used: ${cpuUsed.toFixed(2)} | Bucket: ${bucket} | Avg. Gain: ${bucketTracker.getAverageGain()}`);
    }
    
};