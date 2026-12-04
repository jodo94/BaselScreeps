/**
 * MarketData - Volatility-Coupled Dynamic EMA Tracker with Memory Migration Safety
 * Automatically scales the EMA lookback window directly with market volatility (CV)
 * using Screeps' native standard deviation data.
 * 
 * CPU OPTIMIZED: Uses event-driven date rollovers and O(1) cached retrievals.
 */

const MIN_HISTORY_LENGTH = 5;
const MAX_HISTORY_LENGTH = 154;
const BASE_HISTORY_LENGTH = 17;

/** 
 * Target fractional profit margin on market transactions when solvent (e.g., 0.30 = 30% net profit).
 * Automatically drops to 0.01 when Memory.TreasurySolvent === false.
 */
const PROFIT_MARGIN = 0.30; //we should probably move this to treasury(); so it makes more sense.
const PROFIT_MULTIPLIER = 1 + PROFIT_MARGIN;

/** Screeps engine fee (5%) applied to Game.market.createOrder() transactions. */
const MARKET_FEE = 0.05;

/** Decompression parity: 1 RESOURCE_BATTERY decompresses into 10 RESOURCE_ENERGY. */
const BATTERY_ENERGY_EQUIVALENT = 10;

const ITEMS_TO_TRACK = [
    // Energy & Power
    RESOURCE_ENERGY, RESOURCE_POWER, RESOURCE_OPS,
    // Base Minerals
    RESOURCE_HYDROGEN, RESOURCE_OXYGEN, RESOURCE_UTRIUM, RESOURCE_LEMERGIUM, 
    RESOURCE_KEANIUM, RESOURCE_ZYNTHIUM, RESOURCE_CATALYST,
    // Factory Products
    RESOURCE_BATTERY,
    // Tier 1 Intermediates
    RESOURCE_HYDROXIDE, RESOURCE_UTRIUM_LEMERGITE, RESOURCE_ZYNTHIUM_KEANITE,
    // Ghodium & Acid Reaction Tree
    RESOURCE_GHODIUM, RESOURCE_GHODIUM_HYDRIDE, RESOURCE_GHODIUM_OXIDE, 
    RESOURCE_GHODIUM_ACID, RESOURCE_CATALYZED_GHODIUM_ACID,
    // Account-Bound & Commodities
    PIXEL, CPU_UNLOCK, ACCESS_KEY, RESOURCE_ESSENCE, RESOURCE_DEVICE, 
    RESOURCE_CIRCUIT, RESOURCE_LIQUID, RESOURCE_MACHINE 
];

module.exports = {
    PROFIT_MARGIN: PROFIT_MARGIN,
    PROFIT_MULTIPLIER: PROFIT_MULTIPLIER,
    MARKET_FEE: MARKET_FEE,

    /**
     * Returns 0.01 if the Treasury has flagged the empire as insolvent (Memory.TreasurySolvent === false),
     * otherwise returns the baseline PROFIT_MARGIN (0.30).
     * @returns {number} Active fractional profit margin.
     */
    getProfitMargin: function() {
        return (Memory.TreasurySolvent === false) ? 0.01 : PROFIT_MARGIN;
    },

    /**
     * Returns 1.01 when insolvent (Memory.TreasurySolvent === false),
     * otherwise returns 1 + PROFIT_MARGIN (1.30).
     * @returns {number} Active profit multiplier.
     */
    getProfitMultiplier: function() {
        return 1 + this.getProfitMargin();
    },

    /**
     * Pulls daily market history, updates long-term storage with schema migration, 
     * and calculates a volatility-adjusted dynamic EMA window.
     */
    update: function() {
        if (!Memory.marketData) {
            Memory.marketData = {};
        }
        
        for (let i = 0; i < ITEMS_TO_TRACK.length; i++) {
            const resource = ITEMS_TO_TRACK[i];
            const historyData = Game.market.getHistory(resource);

            if (!historyData || historyData.length === 0) {
                continue;
            }

            const latestData = historyData[historyData.length - 1];
            if (!latestData || typeof latestData.avgPrice !== 'number' || !latestData.date) {
                continue;
            }

            // Initialize or migrate memory structure safely
            if (!Memory.marketData[resource]) {
                Memory.marketData[resource] = { 
                    history: [], 
                    stdDevHistory: [],
                    averagePrice: 0, 
                    lastRecordedDate: null,
                    cv: 0,
                    maxPrice: 0,
                    sellRate: 0,
                    buyRate: 0,
                    sellPrice: 0,
                    buyPrice: 0
                };
            }

            const memData = Memory.marketData[resource];

            // --- ROBUSTNESS FIX: Schema Migration for existing memory objects ---
            if (!Array.isArray(memData.stdDevHistory)) memData.stdDevHistory = [];
            if (!Array.isArray(memData.history)) memData.history = [];
            if (memData.sellRate === undefined) memData.sellRate = 0;
            if (memData.buyRate === undefined) memData.buyRate = 0;
            if (memData.sellPrice === undefined) memData.sellPrice = 0;
            if (memData.buyPrice === undefined) memData.buyPrice = 0;
            
            let updated = false;

            // 1. Ingest new daily data into the archive (capped at MAX_HISTORY_LENGTH)
            for (let j = 0; j < historyData.length; j++) {
                const dayData = historyData[j];
                
                if (typeof dayData.avgPrice !== 'number' || !dayData.date) continue;

                if (memData.lastRecordedDate !== null) {
                    if (dayData.date < memData.lastRecordedDate) {
                        continue; 
                    } else if (dayData.date === memData.lastRecordedDate) {
                        if (memData.history.length > 0) {
                            const incomingStdDev = typeof dayData.stddevPrice === 'number' ? dayData.stddevPrice : 0;
                            
                            if (memData.history[memData.history.length - 1] !== dayData.avgPrice || 
                                memData.stdDevHistory[memData.stdDevHistory.length - 1] !== incomingStdDev) {
                                
                                memData.history[memData.history.length - 1] = dayData.avgPrice;
                                memData.stdDevHistory[memData.stdDevHistory.length - 1] = incomingStdDev;
                                updated = true;
                            }
                            continue;
                        }
                    }
                }

                // Push entirely new days
                memData.history.push(dayData.avgPrice);
                memData.stdDevHistory.push(typeof dayData.stddevPrice === 'number' ? dayData.stddevPrice : 0);
                memData.lastRecordedDate = dayData.date;
                updated = true;

                // Enforce max history length across both arrays symmetrically
                while (memData.history.length > MAX_HISTORY_LENGTH) {
                    memData.history.shift();
                    memData.stdDevHistory.shift();
                }
            }

            // 2. Compute Volatility & Recalculate EMA ONLY if new data was ingested or overwritten
            if (updated && memData.history.length > 0) {
                const latestPrice = memData.history[memData.history.length - 1];
                const latestStdDev = memData.stdDevHistory[memData.stdDevHistory.length - 1] || 0;
                
                let cv = latestPrice > 0 ? (latestStdDev / latestPrice) : 0;
                memData.cv = cv;

                let dynamicHistoryLength = Math.round(BASE_HISTORY_LENGTH * (1 + (cv * 5)));
                dynamicHistoryLength = Math.max(MIN_HISTORY_LENGTH, Math.min(MAX_HISTORY_LENGTH, memData.history.length, dynamicHistoryLength));

                const activeHistory = memData.history.slice(-dynamicHistoryLength);
                const k = 2 / (dynamicHistoryLength + 1);

                let currentEMA = activeHistory[0];
                for (let kIdx = 1; kIdx < activeHistory.length; kIdx++) {
                    currentEMA = (activeHistory[kIdx] * k) + (currentEMA * (1 - k));
                }

                memData.averagePrice = currentEMA;
                memData.maxPrice = Math.max(...memData.history);
            }
        } 

        // 3. Compute conditional sellRate, buyRate, sellPrice, and buyPrice using solvency-aware multiplier
        const energyData = Memory.marketData[RESOURCE_ENERGY];
        const avgEnergyPrice = (energyData && energyData.averagePrice) ? energyData.averagePrice : 0;
        const isSolvent = (Memory.TreasurySolvent !== false);
        const activeMultiplier = this.getProfitMultiplier(); // 1.30 when solvent, 1.01 when insolvent

        if (avgEnergyPrice > 0) {
            for (let i = 0; i < ITEMS_TO_TRACK.length; i++) {
                const resource = ITEMS_TO_TRACK[i];
                const memData = Memory.marketData[resource];

                if (memData && memData.averagePrice > 0) {
                    const avgResourcePrice = memData.averagePrice;
                    
                    if (avgEnergyPrice > avgResourcePrice) {
                        // Low-Value Regime:
                        // Round-trip energy limit is 2 * P_E (1 inbound + 1 outbound).
                        // When solvent: 2 * P_E transport + activeMultiplier * P_E profit.
                        // When insolvent: 2 * P_E transport + 0 profit = 2.00 * P_E (exact break-even).
                        const energyMarkup = isSolvent ? (2 + activeMultiplier) : 2;
                        memData.buyRate = 1;
                        memData.sellRate = (avgResourcePrice + (energyMarkup * avgEnergyPrice)) / avgResourcePrice;
                    } else {
                        // Standard Regime:
                        // Scales sell floor up by activeMultiplier and discounts buy ceiling by 1.30.
                        memData.sellRate = ((avgResourcePrice + avgEnergyPrice) * activeMultiplier) / avgResourcePrice;
                        memData.buyRate = (avgResourcePrice - avgEnergyPrice) / (1.30 * avgResourcePrice); //always buy as if we're aiming for 30% margin
                    } 

                    memData.sellPrice = memData.sellRate * avgResourcePrice;
                    memData.buyPrice = memData.buyRate * avgResourcePrice;

                    // Cap RESOURCE_BATTERY effective buy price at 10x energy average price
                    if (resource === RESOURCE_BATTERY) {
                        const batteryParityCap = avgEnergyPrice * BATTERY_ENERGY_EQUIVALENT;
                        memData.buyPrice = Math.min(memData.buyPrice, batteryParityCap);
                        memData.buyRate = memData.buyPrice / avgResourcePrice;
                    }
                }
            }
        }

        return console.log('updated!');
    },

    setCoefficientOfVariation: function(resourceType) {
        if (!Memory.marketData || !Memory.marketData[resourceType]) return 0;
        
        const memData = Memory.marketData[resourceType];
        if (!memData.history || memData.history.length === 0) return 0;

        const latestAvg = memData.history[memData.history.length - 1];
        const latestStdDev = memData.stdDevHistory[memData.stdDevHistory.length - 1] || 0;

        let cv = latestAvg > 0 ? (latestStdDev / latestAvg) : 0;
        memData.cv = cv;
        return cv;
    },

    getCoefficientOfVariation: function(resourceType) {
        if (Memory.marketData && Memory.marketData[resourceType] && Memory.marketData[resourceType].cv !== undefined) {
            return Memory.marketData[resourceType].cv;
        }
        return this.setCoefficientOfVariation(resourceType);
    },

    get: function(resourceType) {
        if (Memory.marketData && Memory.marketData[resourceType] && Memory.marketData[resourceType].averagePrice !== undefined) {
            return Memory.marketData[resourceType].averagePrice;
        }

        if (!Memory.marketData) Memory.marketData = {};
        if (!Memory.marketData[resourceType]) {
            Memory.marketData[resourceType] = { history: [], stdDevHistory: [], averagePrice: 0, cv: 0, maxPrice: 0, sellRate: 0, buyRate: 0, sellPrice: 0, buyPrice: 0 };
        }

        return 0;
    },
    
    maxVal: function(resourceType) {
        if (Memory.marketData && Memory.marketData[resourceType] && Memory.marketData[resourceType].maxPrice !== undefined) {
            return Memory.marketData[resourceType].maxPrice;
        }
        return 0;
    },

    getSellRate: function(resourceType) {
        if (Memory.marketData && Memory.marketData[resourceType] && Memory.marketData[resourceType].sellRate !== undefined) {
            return Memory.marketData[resourceType].sellRate;
        }
        return 0;
    },

    getBuyRate: function(resourceType) {
        if (Memory.marketData && Memory.marketData[resourceType] && Memory.marketData[resourceType].buyRate !== undefined) {
            return Memory.marketData[resourceType].buyRate;
        }
        return 0;
    },

    setSellPrice: function(resourceType) {
        if (!Memory.marketData || !Memory.marketData[resourceType]) return 0;
        const memData = Memory.marketData[resourceType];
        
        if (memData.sellRate === undefined || memData.averagePrice === undefined) return 0;
        
        memData.sellPrice = memData.sellRate * memData.averagePrice;
        return memData.sellPrice;
    },

    setBuyPrice: function(resourceType) {
        if (!Memory.marketData || !Memory.marketData[resourceType]) return 0;
        const memData = Memory.marketData[resourceType];
        
        if (memData.buyRate === undefined || memData.averagePrice === undefined) return 0;
        
        let calculatedBuyPrice = memData.buyRate * memData.averagePrice;

        if (resourceType === RESOURCE_BATTERY) {
            const avgEnergyPrice = this.get(RESOURCE_ENERGY);
            if (avgEnergyPrice > 0) {
                calculatedBuyPrice = Math.min(calculatedBuyPrice, avgEnergyPrice * BATTERY_ENERGY_EQUIVALENT);
                if (memData.averagePrice > 0) {
                    memData.buyRate = calculatedBuyPrice / memData.averagePrice;
                }
            }
        }

        memData.buyPrice = calculatedBuyPrice;
        return memData.buyPrice;
    },

    getSellPrice: function(resourceType) {
        if (Memory.marketData && Memory.marketData[resourceType] && Memory.marketData[resourceType].sellPrice !== undefined) {
            return Memory.marketData[resourceType].sellPrice;
        }
        return this.setSellPrice(resourceType);
    },

    getBuyPrice: function(resourceType) {
        let buyPrice;
        if (Memory.marketData && Memory.marketData[resourceType] && Memory.marketData[resourceType].buyPrice !== undefined) {
            buyPrice = Memory.marketData[resourceType].buyPrice;
        } else {
            buyPrice = this.setBuyPrice(resourceType);
        }

        // Enforce 10x energy parity ceiling even on pre-existing cached Memory values
        if (resourceType === RESOURCE_BATTERY && buyPrice > 0) {
            const avgEnergyPrice = this.get(RESOURCE_ENERGY);
            if (avgEnergyPrice > 0) {
                return Math.min(buyPrice, avgEnergyPrice * BATTERY_ENERGY_EQUIVALENT);
            }
        }

        return buyPrice;
    }
};