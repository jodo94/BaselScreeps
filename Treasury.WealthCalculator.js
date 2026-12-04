//Treasury.WealthCalculator
const marketData = require('MarketData');

module.exports = {
    /**
     * Calculates the aggregate physical wealth across all owned rooms.
     * Evaluates the inventory of all storage units and terminals 
     * using the moving average prices defined in MarketData.
     * 
     * @returns {number} The aggregate calculated room wealth.
     */
    calculateTotalRoomWealth: function() {
        let totalRoomWealth = 0;

        // Retrieve the current baseline price of energy once per execution
        const energyPrice = marketData.get(RESOURCE_ENERGY) || 0;

        for (const roomName in Game.rooms) {
            const room = Game.rooms[roomName];

            if (room.controller && room.controller.my) {
                
                // Aggregate Storage Value
                if (room.storage) {
                    for (const resourceType in room.storage.store) {
                        const amount = room.storage.store[resourceType];
                        const avgPrice = marketData.get(resourceType) || 0;
                        
                        if (avgPrice > 0) {
                            totalRoomWealth += (amount * avgPrice);
                        }
                    }
                }

                // Aggregate Terminal Value
                if (room.terminal) {
                    for (const resourceType in room.terminal.store) {
                        const amount = room.terminal.store[resourceType];
                        const avgPrice = marketData.get(resourceType) || 0;
                        
                        if (avgPrice > 0) {
                            totalRoomWealth += (amount * avgPrice);
                        }
                    }
                }

                // Aggregate Specialized Structures (Labs and Nukers)
                const specializedStructures = room.find(FIND_MY_STRUCTURES, {
                    filter: (structure) => 
                        structure.structureType === STRUCTURE_LAB || 
                        structure.structureType === STRUCTURE_NUKER
                });

                for (let i = 0; i < specializedStructures.length; i++) {
                    for (const resourceType in specializedStructures[i].store) {
                        const amount = specializedStructures[i].store[resourceType];
                        const avgPrice = marketData.get(resourceType) || 0;
                        
                        if (avgPrice > 0) {
                            totalRoomWealth += (amount * avgPrice);
                        }
                    }
                }

                // Aggregate Active Creeps
                const creeps = room.find(FIND_MY_CREEPS);
                for (let i = 0; i < creeps.length; i++) {
                    const creep = creeps[i];

                    // Calculate embedded energy cost of creep body parts
                    if (energyPrice > 0) {
                        let creepEnergyCost = 0;
                        for (let j = 0; j < creep.body.length; j++) {
                            creepEnergyCost += BODYPART_COST[creep.body[j].type];
                        }
                        totalRoomWealth += (creepEnergyCost * energyPrice);
                    }

                    // Calculate value of resources held in creep inventory
                    for (const resourceType in creep.store) {
                        const amount = creep.store[resourceType];
                        const avgPrice = marketData.get(resourceType) || 0;
                        
                        if (avgPrice > 0) {
                            totalRoomWealth += (amount * avgPrice);
                        }
                    }
                }

                if (energyPrice > 0) {
                    // Aggregate Spawns and Extensions
                    totalRoomWealth += (room.energyAvailable * energyPrice);
                    // Aggregate Defensive Infrastructure (Walls and Ramparts) via SMAWTH Memory
                    let totalDefenseHits = 0;
                    
                    // Access the cached history array utilizing lodash
                    const wallHistory = _.get(Memory.rooms, [roomName, 'wallHistory']);
                    
                    // Extract the most recent data point if the array exists and is populated
                    if (wallHistory && wallHistory.length > 0) {
                        totalDefenseHits = wallHistory[wallHistory.length - 1];
                    }
                    
                    // Utilizing worst-case tower repair efficiency (20 hits per 1 energy)
                    const defenseEnergyEquivalent = totalDefenseHits/20;
                    totalRoomWealth += (defenseEnergyEquivalent * energyPrice);
                }
            }
        }

        return totalRoomWealth;
    },
    /**
     * Calculates the comprehensive current account wealth.
     * Integrates the total room wealth with liquid credits and 
     * account-bound resources (CPU Unlocks and Access Keys).
     * 
     * @returns {number} The total global account wealth.
     */
    getCurrentWealth: function() {
        let totalWealth = this.calculateTotalRoomWealth();

        // Integrate liquid credits
        if (Game.market.credits) {
            totalWealth += Game.market.credits;
        }

        // Integrate account-bound CPU Unlocks
        const cpuUnlocks = Game.resources[CPU_UNLOCK] || 0;
        const cpuUnlockPrice = marketData.get(CPU_UNLOCK) || 0;
        
        if (cpuUnlocks > 0 && cpuUnlockPrice > 0) {
            totalWealth += (cpuUnlocks * cpuUnlockPrice);
        }

        // Integrate account-bound Access Keys
        const accessKeys = Game.resources[ACCESS_KEY] || 0;
        const accessKeyPrice = marketData.get(ACCESS_KEY) || 0;
        
        if (accessKeys > 0 && accessKeyPrice > 0) {
            totalWealth += (accessKeys * accessKeyPrice);
        }
        
              // Integrate account-bound Access Keys
        const Pixel = Game.resources[PIXEL] || 0;
        const PixelPrice = marketData.get(PIXEL) || 0;
        
        if (Pixel > 0 && PixelPrice > 0) {
            totalWealth += (Pixel * PixelPrice);
        }
        
        //integrate control points
        const totalControlPoints = Math.pow(Game.gcl.level - 1, GCL_POW) * GCL_MULTIPLY + Game.gcl.progress;
        const energyPrice = marketData.get(RESOURCE_ENERGY) || 0;
        const xghoPrice = marketData.get(RESOURCE_CATALYZED_GHODIUM_ACID) || 0;
        
        if (energyPrice > 0 ){
            totalWealth += (energyPrice * totalControlPoints/2); //half of gcl should be attributed to energy
        }
        
        if (xghoPrice > 0) {
            totalWealth += (xghoPrice * totalControlPoints/2); //other half should be attributed to XGHO
        }
        return totalWealth;
    },

    /**
     * Initializes the baseline wealth metrics in Memory.
     * Establishes a fixed starting point for accurate growth tracking.
     */
    setInitialWealth: function() {
        if (!Memory.wealthTracker) {
            Memory.wealthTracker = {}; 
        }
        
        if (!Memory.wealthTracker.baselineWealth) {
            Memory.wealthTracker.baselineWealth = this.getCurrentWealth();
            Memory.wealthTracker.initTime = Game.time; 
            console.log(`🏦 WealthTracker: Baseline wealth set to ${Memory.wealthTracker.baselineWealth.toLocaleString()} at tick ${Game.time}`);
        } else {
            console.log(`🏦 WealthTracker: Baseline wealth is already set at ${Memory.wealthTracker.baselineWealth.toLocaleString()}`);
        }
    },

    /**
     * Retrieves the baseline wealth data safely.
     * @returns {Object|null} An object with baselineWealth and initTime, or null if not set.
     */
    getInitialWealth: function() {
        if (Memory.wealthTracker && Memory.wealthTracker.baselineWealth && Memory.wealthTracker.initTime) {
            return {
                baselineWealth: Memory.wealthTracker.baselineWealth,
                initTime: Memory.wealthTracker.initTime
            };
        }
        return null;
    },

    /**
     * Calculates all wealth growth metrics without logging or notifying.
     * Utilized for internal logic checks within other modules.
     * @returns {Object|null} Data object with currentWealth, totalGrowthPercent, and periodicGrowthPercent.
     */
    getWealthResults: function() {
        const initialData = this.getInitialWealth();

        if (!initialData) {
            return null; 
        }

        const currentWealth = this.getCurrentWealth();
        
        // Prevent division by zero if initial wealth was precisely 0
        const growthMultiplier = initialData.baselineWealth > 0 
            ? (currentWealth / initialData.baselineWealth) 
            : 1;
            
        const totalGrowthPercent = ((growthMultiplier - 1) * 100);
        
        const elapsedTicks = Game.time - initialData.initTime;
        const periods = elapsedTicks / 57600;
        
        let periodicGrowthPercent = 0;
        if (periods > 0) {
            const ratePerPeriod = Math.pow(growthMultiplier, 1 / periods) - 1;
            periodicGrowthPercent = (ratePerPeriod * 100);
            Memory.wealthTracker.periodicGrowthPercent = periodicGrowthPercent;
        }

        return {
            currentWealth: currentWealth,
            totalGrowthPercent: totalGrowthPercent,
            periodicGrowthPercent: periodicGrowthPercent,
            elapsedTicks: elapsedTicks
        };
    },

    /**
     * Handles console logging and email notifications using getWealthResults().
     */
    report: function() {
        const results = this.getWealthResults();

        // Initialize baseline if metrics are missing
        if (!results) {
            this.setInitialWealth();
            return;
        }

        const totalDisp = results.totalGrowthPercent.toFixed(2);
        const periodDisp = results.periodicGrowthPercent.toFixed(2);

        console.log(`💰 Current Aggregate Wealth: ${results.currentWealth.toLocaleString()} credits`);
        console.log(`📈 Total Wealth Growth: ${results.totalGrowthPercent > 0 ? '+' : ''}${totalDisp}%`);
        console.log(`⏱️ Est. Wealth Growth per 57600 ticks: ${results.periodicGrowthPercent > 0 ? '+' : ''}${periodDisp}%`);
        
        Game.notify(`[${Game.shard.name}] WEALTH REPORT: Total: ${results.totalGrowthPercent > 0 ? '+' : ''}${totalDisp}% | Per 57600 Ticks: ${results.periodicGrowthPercent > 0 ? '+' : ''}${periodDisp}%`, 1);
    },

    /**
     * Deletes all previous wealth tracking history and initializes a new baseline.
     */
    reset: function() {
        delete Memory.wealthTracker;
        this.setInitialWealth();
    }
};