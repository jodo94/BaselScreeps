/*
 * ==============================================================================
 * MODULE: SMAminerals.js
 * ==============================================================================
 * Written by Hamlet  to track the amount of minerals mined
 *
 * WHAT:  An "Odometer" ledger that tracks the exact amount of minerals pulled 
 *        out of the ground, calculating a 24-hour delta and a 7-day Simple 
 *        Moving Average (SMA).
 * WHEN:  Called every tick, but internally processes raw data every 2 hours 
 *        (4000 ticks) and calculates averages every 24 hours (48000 ticks).
 * WHERE: Called in logic.room as it looks directly at the physical Mineral
 *        Deposit in the room and saves the ledger in the room's Memory.
 * WHY:   To accurately calculate a the amount of minerals mined to better
 *        calculate the amount owed to likeafox based on a 7-day average.
 *        By tracking the deposit directly rather than the terminal, 
 *        this prevents market sales from distorting the mined totals.
 * ==============================================================================
 * 
 * HOW TO USE:
 * Run `SMA_minerals.run(roomName)` 
 */
module.exports = {
    
    // Master controller: Handles internal timing safely.
    run: function(roomName) {
        if (!roomName) return console.log("SMA_minerals: Please provide a room name.");
        
        // Memory initialization
        if (!Memory.rooms) { Memory.rooms = {}; }
        if (!Memory.rooms[roomName]) { Memory.rooms[roomName] = {}; }
        
        // --- EXPLICIT INSTANTIATION ---
        if (typeof Memory.rooms[roomName].lastSMARun === "undefined") {
            Memory.rooms[roomName].lastSMARun = 0; 
        }
        if (typeof Memory.rooms[roomName].lastDeltaRun === "undefined") {
            Memory.rooms[roomName].lastDeltaRun = 0; 
        }
        
        const UPDATE_INTERVAL = 4000; // Roughly 2 hours on shardX
        const DELTA_INTERVAL = 48000; // Roughly 24 hours on shardX
        
        const lastRun = Memory.rooms[roomName].lastSMARun;
        const lastDeltaRun = Memory.rooms[roomName].lastDeltaRun;
        
        // 2-HOUR LOOP (Odometer Tracking)
        if (lastRun === 0 || Game.time >= lastRun + UPDATE_INTERVAL) {
            
            // Execute the data gathering
            this.update(roomName);
            Memory.rooms[roomName].lastSMARun = Game.time;
        }
        
        // 24-HOUR LOOP (Safe timer so it never misses a cycle)
        if (lastDeltaRun === 0 || Game.time >= lastDeltaRun + DELTA_INTERVAL) {
            
            this.set7DaySMADelta24(roomName);
            Memory.rooms[roomName].lastDeltaRun = Game.time;
        }
    },
    
    update: function(roomName) {
        const room = Game.rooms[roomName];
        
        if (!Memory.rooms[roomName].mineralHistory) {
            Memory.rooms[roomName].mineralHistory = [];
        }
        
        if (!room) {
            return `Error: Room ${roomName} is not visible.`;
        }
        
        // 1. Find the physical mineral deposit in the room
        const localMinerals = room.find(FIND_MINERALS);
        if (localMinerals.length === 0) return; 
        const mineral = localMinerals[0];

        // 2. Initialize our unbreakable accounting ledger
        if (typeof Memory.rooms[roomName].cumulativeMined === "undefined") {
            Memory.rooms[roomName].cumulativeMined = 0;
            Memory.rooms[roomName].lastMineralAmount = mineral.mineralAmount;
        }

        // 3. Calculate exactly what was ripped out of the ground since the last check
        let currentMineralAmount = mineral.mineralAmount;
        let lastMineralAmount = Memory.rooms[roomName].lastMineralAmount;

        if (currentMineralAmount < lastMineralAmount) {
            
            // NORMAL MINING: The amount just went down.
            let minedThisCycle = lastMineralAmount - currentMineralAmount;
            Memory.rooms[roomName].cumulativeMined += minedThisCycle;
            
        } else if (currentMineralAmount > lastMineralAmount) {
            
            // REGENERATION: The amount jumped up and its been regen.
            // Screeps minerals use 'density' to dictate max capacity.
            // 1: 15,000 | 2: 35,000 | 3: 70,000 | 4: 100,000
            const capacityMap = { 1: 15000, 2: 35000, 3: 70000, 4: 100000 };
            let maxCapacity = capacityMap[mineral.density] || 100000; 

            // Calculate what was mined before and after the respawn
            let minedBeforeRegen = lastMineralAmount; 
            let minedAfterRegen = maxCapacity - currentMineralAmount;
            
            Memory.rooms[roomName].cumulativeMined += (minedBeforeRegen + minedAfterRegen);
        }

        // Save the current amount for the next check
        Memory.rooms[roomName].lastMineralAmount = currentMineralAmount;

        const mineralHistory = Memory.rooms[roomName].mineralHistory;
        
        // 84 entries at 2-hour intervals (4000 ticks) = 7 days of history
        const historyLength = 84; 
        
        // 4. Push the CUMULATIVE number to your history array
        mineralHistory.push(Memory.rooms[roomName].cumulativeMined);
        
        while (mineralHistory.length > historyLength) {
            mineralHistory.shift();
        }
    },
    
    latest: function(roomName) {
        const history = _.get(Memory.rooms, [roomName, 'mineralHistory']);
        if (!history || history.length === 0) return 0;
        
        return history[history.length - 1]; 
    },
    
    get: function(roomName) {
        const history = _.get(Memory.rooms, [roomName, 'mineralHistory']);

        if (!history || history.length === 0) {
            return 0; 
        }

        const sum = _.sum(history);
        return sum / history.length;
    },
    
    setDelta24: function(roomName) {
            // Read the absolute cumulative mined total
            let currentTotal = Memory.rooms[roomName].cumulativeMined || 0;
            
            // Retrieve the total from the last 48000 tick cycle
            let lastCycleTotal = Memory.rooms[roomName].lastCycleTotal || 0;
            
            // The exact mined amount is the difference between the current odometer and the last cycle's odometer
            let change = currentTotal - lastCycleTotal;
            
            // Lock in the new baseline for the next cycle
            Memory.rooms[roomName].lastCycleTotal = currentTotal;
            Memory.rooms[roomName].SMAMineralDelta24 = change; 
            
            return change;
    },
    
    set7DaySMADelta24: function(roomName) {
        // 1. Get the current delta
        const currentDelta = this.setDelta24(roomName);
        
        if (!Memory.rooms[roomName].delta24MineralHistory) {
            Memory.rooms[roomName].delta24MineralHistory = [];
        }
        
        const deltaHistory = Memory.rooms[roomName].delta24MineralHistory;
        
        // 2. Push today's delta
        deltaHistory.push(currentDelta);
        
        // 3. Trim to 7 entries (Since this runs exactly once a day, 7 entries = 7 days)
        const historyLength = 7;
        while (deltaHistory.length > historyLength) {
            deltaHistory.shift();
        }
        
        // 4. Calculate the SMA immediately while we are already in the daily set function
        if (deltaHistory.length > 0) {
            const sum = _.sum(deltaHistory);
            const sma = sum / deltaHistory.length;
            Memory.rooms[roomName].SMA7DayDelta24 = sma;
        }
    },
    
    // Now the getter function is incredibly cheap on CPU! It just returns the saved number.
    get7DaySMADelta24: function(roomName) {
        return Memory.rooms[roomName].SMA7DayDelta24 || 0;
    }
};