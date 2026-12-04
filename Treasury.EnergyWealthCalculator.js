/**
 * ==============================================================================
 * MODULE: Treasury.EnergyWealthCalculator (Macroeconomics 101)
 * ==============================================================================
 * * In this module, we designate RESOURCE_ENERGY as our 'Numéraire' — the ultimate 
 * standard of value and unit of account. Why? Because in this universe, energy 
 * is the fundamental constraint on production. By pricing all disparate assets 
 * (minerals, creeps, walls, fiat credits) in terms of their Energy Equivalent, 
 * we strip away the illusion of market inflation and measure your empire's 
 * TRUE purchasing power and Real Wealth.
 * ==============================================================================
 */

const marketData = require('MarketData');

module.exports = {
    /**
     * Calculates the aggregate physical wealth across all owned rooms.
     * Evaluates the inventory of all storage units, terminals, and capital stock
     * (creeps/walls) in terms of their energy equivalency via Mark-to-Market valuation.
     * * @returns {number} The aggregate real room wealth (Numéraire: Energy).
     */
    calculateTotalRoomWealth: function() {
        let totalRoomWealth = 0;

        // We establish our Numéraire exchange rate. We must know the baseline 
        // market value of energy to convert other commodities into energy equivalents.
        const energyPrice = marketData.get(RESOURCE_ENERGY) || 0;

        for (const roomName in Game.rooms) {
            const room = Game.rooms[roomName];

            if (room.controller && room.controller.my) {
                
                // ----------------------------------------------------------------
                // 1. LIQUID CAPITAL (Storage)
                // ----------------------------------------------------------------
                // Here we assess circulating assets. If the asset is energy, its 
                // multiplier is 1. If it is a mineral, we divide its market price 
                // by the energy price to find its real purchasing power in energy.
                if (room.storage) {
                    for (const resourceType in room.storage.store) {
                        const amount = room.storage.store[resourceType];
                        
                        if (resourceType === RESOURCE_ENERGY) {
                            totalRoomWealth += amount;
                        } else if (energyPrice > 0) {
                            const avgPrice = marketData.get(resourceType) || 0;
                            if (avgPrice > 0) {
                                // Formula: Quantity * (Commodity Price / Numéraire Price)
                                totalRoomWealth += amount * (avgPrice / energyPrice);
                            }
                        }
                    }
                }

                // ----------------------------------------------------------------
                // 2. LIQUID CAPITAL (Terminal)
                // ----------------------------------------------------------------
                // Identical economic principle to storage, but representing assets 
                // positioned for immediate market liquidation.
                if (room.terminal) {
                    for (const resourceType in room.terminal.store) {
                        const amount = room.terminal.store[resourceType];
                        
                        if (resourceType === RESOURCE_ENERGY) {
                            totalRoomWealth += amount;
                        } else if (energyPrice > 0) {
                            const avgPrice = marketData.get(resourceType) || 0;
                            if (avgPrice > 0) {
                                totalRoomWealth += amount * (avgPrice / energyPrice);
                            }
                        }
                    }
                }

                // ----------------------------------------------------------------
                // 3. RESTRICTED CAPITAL (Specialized Structures)
                // ----------------------------------------------------------------
                // Minerals locked in Labs or energy in Nukers represent capital 
                // tied up in production or military assets. It still has real value.
                const specializedStructures = room.find(FIND_MY_STRUCTURES, {
                    filter: (structure) => 
                        structure.structureType === STRUCTURE_LAB || 
                        structure.structureType === STRUCTURE_NUKER
                });

                for (let i = 0; i < specializedStructures.length; i++) {
                    for (const resourceType in specializedStructures[i].store) {
                        const amount = specializedStructures[i].store[resourceType];
                        
                        if (resourceType === RESOURCE_ENERGY) {
                            totalRoomWealth += amount;
                        } else if (energyPrice > 0) {
                            const avgPrice = marketData.get(resourceType) || 0;
                            if (avgPrice > 0) {
                                totalRoomWealth += amount * (avgPrice / energyPrice);
                            }
                        }
                    }
                }

                // ----------------------------------------------------------------
                // 4. EMBODIED LABOR (Active Creeps)
                // ----------------------------------------------------------------
                // According to the Energy Theory of Value, a creep is essentially 
                // a battery of sunk energy. We calculate the fixed capital sunk 
                // into the biological chassis, plus any circulating capital (inventory) 
                // they are actively transporting.
                const creeps = room.find(FIND_MY_CREEPS);
                for (let i = 0; i < creeps.length; i++) {
                    const creep = creeps[i];

                    // Calculate embedded energy cost of creep body parts
                    let creepEnergyCost = 0;
                    for (let j = 0; j < creep.body.length; j++) {
                        creepEnergyCost += BODYPART_COST[creep.body[j].type];
                    }
                    totalRoomWealth += creepEnergyCost;

                    // Calculate value of resources currently in transit
                    for (const resourceType in creep.store) {
                        const amount = creep.store[resourceType];
                        
                        if (resourceType === RESOURCE_ENERGY) {
                            totalRoomWealth += amount;
                        } else if (energyPrice > 0) {
                            const avgPrice = marketData.get(resourceType) || 0;
                            if (avgPrice > 0) {
                                totalRoomWealth += amount * (avgPrice / energyPrice);
                            }
                        }
                    }
                }

                // ----------------------------------------------------------------
                // 5. WORKING CAPITAL (Spawns & Extensions)
                // ----------------------------------------------------------------
                // Pure energy stored specifically for the production of new labor.
                totalRoomWealth += room.energyAvailable;

                // ----------------------------------------------------------------
                // 6. FIXED INFRASTRUCTURE (Walls & Ramparts)
                // ----------------------------------------------------------------
                // Defensive structures are massive sinks of energy. We calculate 
                // their value based on their thermodynamic replacement cost. 
                // A tower repairs 20 hitpoints per 1 unit of energy. Therefore, 
                // total hitpoints / 20 = the minimum intrinsic energy stored in the wall.
                let totalDefenseHits = 0;
                
                const wallHistory = _.get(Memory.rooms, [roomName, 'wallHistory']);
                
                if (wallHistory && wallHistory.length > 0) {
                    totalDefenseHits = wallHistory[wallHistory.length - 1];
                }
                // Utilizing worst-case tower repair efficiency (20 hits per 1 energy)
                const defenseEnergyEquivalent = totalDefenseHits/20;
                totalRoomWealth += defenseEnergyEquivalent;
            }
        }

        return totalRoomWealth;
    },

    /**
     * Calculates the comprehensive current account wealth in real terms.
     * Integrates physical room wealth with off-shore fiat (credits) and 
     * intangible account assets, converting everything to the Numéraire.
     * * @returns {number} Total global real wealth (in Energy).
     */
    getCurrentWealth: function() {
        let totalWealth = this.calculateTotalRoomWealth();
        const energyPrice = marketData.get(RESOURCE_ENERGY) || 0;

        // We can only convert non-physical assets into energy if energy 
        // actually has a non-zero market price. Otherwise, fiat is mathematically 
        // disconnected from reality.
        if (energyPrice > 0) {
            
            // Fiat currency conversion: How much energy could your credits buy today?
            if (Game.market.credits) {
                totalWealth += (Game.market.credits / energyPrice);
            }

            // Intangible Asset Conversion: CPU Unlocks
            const cpuUnlocks = Game.resources[CPU_UNLOCK] || 0;
            const cpuUnlockPrice = marketData.get(CPU_UNLOCK) || 0;
            
            if (cpuUnlocks > 0 && cpuUnlockPrice > 0) {
                totalWealth += cpuUnlocks * (cpuUnlockPrice / energyPrice);
            }

            // Intangible Asset Conversion: Access Keys
            const accessKeys = Game.resources[ACCESS_KEY] || 0;
            const accessKeyPrice = marketData.get(ACCESS_KEY) || 0;
            
            if (accessKeys > 0 && accessKeyPrice > 0) {
                totalWealth += accessKeys * (accessKeyPrice / energyPrice);
            }
        }

        return totalWealth;
    },

    /**
     * Establishes the Baseline (Time = 0). 
     * In macroeconomics, to measure the Rate of Return or economic growth, 
     * one must define an absolute starting point. 
     */
    setInitialWealth: function() {
        if (!Memory.wealthInEnergyTracker) {
            Memory.wealthInEnergyTracker = {}; 
        }
        
        if (!Memory.wealthInEnergyTracker.baselineWealth) {
            Memory.wealthInEnergyTracker.baselineWealth = this.getCurrentWealth();
            Memory.wealthInEnergyTracker.initTime = Game.time; 
            console.log(`💎 Real Wealth Tracker: Energy equivalent baseline locked at ${Memory.wealthInEnergyTracker.baselineWealth.toLocaleString()} at tick ${Game.time}`);
        } else {
            console.log(`💎 Real Wealth Tracker: Energy equivalent baseline is already established at ${Memory.wealthInEnergyTracker.baselineWealth.toLocaleString()}`);
        }
    },

    /**
     * Retrieves the baseline metric.
     */
    getInitialWealth: function() {
        if (Memory.wealthInEnergyTracker && Memory.wealthInEnergyTracker.baselineWealth && Memory.wealthInEnergyTracker.initTime) {
            return {
                baselineWealth: Memory.wealthInEnergyTracker.baselineWealth,
                initTime: Memory.wealthInEnergyTracker.initTime
            };
        }
        return null;
    },

    /**
     * The Economic Engine. 
     * Compares the current aggregated real wealth against the baseline to 
     * calculate the Cumulative Yield and the Periodic Rate of Return.
     */
    getWealthResults: function() {
        const initialData = this.getInitialWealth();

        if (!initialData) {
            return null; 
        }

        const currentWealth = this.getCurrentWealth();
        
        // Calculate the growth multiplier. 
        // Example: 1.15 multiplier means a 15% increase in real wealth.
        const growthMultiplier = initialData.baselineWealth > 0 
            ? (currentWealth / initialData.baselineWealth) 
            : 1;
            
        const totalGrowthPercent = ((growthMultiplier - 1) * 100);
        
        // To find out how fast we are growing (Velocity/RoR), we divide the 
        // elapsed time into standard financial quarters (here defined as 57600 ticks).
        const elapsedTicks = Game.time - initialData.initTime;
        const periods = elapsedTicks / 57600; 
        
        let periodicGrowthPercent = 0;
        if (periods > 0) {
            // Compound Annual Growth Rate (CAGR) formula adapted for game ticks.
            // Formula: (Ending Value / Beginning Value) ^ (1 / Number of Periods) - 1
            const ratePerPeriod = Math.pow(growthMultiplier, 1 / periods) - 1;
            periodicGrowthPercent = (ratePerPeriod * 100);
            Memory.wealthInEnergyTracker.periodicGrowthPercent = periodicGrowthPercent;
        }

        return {
            currentWealth: currentWealth,
            totalGrowthPercent: totalGrowthPercent,
            periodicGrowthPercent: periodicGrowthPercent,
            elapsedTicks: elapsedTicks
        };
    },

    /**
     * The Macroeconomic Briefing.
     * Outputs our findings to the console using formal economic terminology.
     */
    report: function() {
        const results = this.getWealthResults();

        // If no baseline exists, set one and wait for the next reporting cycle.
        if (!results) {
            this.setInitialWealth();
            return;
        }

        const totalDisp = results.totalGrowthPercent.toFixed(2);
        const periodDisp = results.periodicGrowthPercent.toFixed(2);

        console.log('⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡');
        console.log(`🏛️ [Numéraire] Aggregate Real Wealth: ${results.currentWealth.toLocaleString()} Energy Equivalents`);
        console.log(`📈 [Numéraire] Cumulative Real Growth: ${results.totalGrowthPercent > 0 ? '+' : ''}${totalDisp}%`);
        console.log(`📊 [Numéraire] Periodic Rate of Return (per 57.600 ticks): ${results.periodicGrowthPercent > 0 ? '+' : ''}${periodDisp}%`);
        console.log('⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡⚡');
        
        Game.notify(`[${Game.shard.name}] 🏛️ Numéraire ASSET VALUATION: Cumulative Growth: ${results.totalGrowthPercent > 0 ? '+' : ''}${totalDisp}% | Periodic RoR: ${results.periodicGrowthPercent > 0 ? '+' : ''}${periodDisp}%`, 1);
    },

    /**
     * Wipes the ledger. Used when economic conditions structurally change 
     * (e.g., losing a room) and a new baseline must be drawn.
     */
    reset: function() {
        delete Memory.wealthInEnergyTracker;
        this.setInitialWealth();
    }
};