//Treasury.MarketPriceIndex.js
//Called in Main
// might want to rename to LaspeyresIndexCalculator or ProducerPriceIndex


const marketData = require('MarketData'); 

const MPI_BASKET_TARGET_VALUE = 30000000000;

const TRACKED_RESOURCES = [
    // Foundational Economy & Baseline
    RESOURCE_ENERGY,
    RESOURCE_ENERGY,
    RESOURCE_ENERGY,
    RESOURCE_ENERGY,
    RESOURCE_CATALYZED_GHODIUM_ACID,
    RESOURCE_CATALYZED_GHODIUM_ACID,
    RESOURCE_POWER,
    CPU_UNLOCK,
    PIXEL,
    ACCESS_KEY,
    RESOURCE_BATTERY,
    RESOURCE_MACHINE, 
    RESOURCE_ORGANISM, 
    RESOURCE_DEVICE, 
    RESOURCE_ESSENCE
];

module.exports = {
    /**
     * Initializes the static basket of goods and baseline metrics in Memory.
     * To measure inflation accurately, basket quantities must remain constant 
     * after their initial proportional calculation.
     */
    setInitialMPI: function() {
        if (!Memory.banker) {
            Memory.banker = {}; 
        }

        // Establish fixed basket quantities if they do not exist
        if (!Memory.banker.basket) {
            const basket = {};

            for (const resource of TRACKED_RESOURCES) {
                const history = Game.market.getHistory(resource);
                
                if (history && history.length > 0) {
                    const avgPrice = history[history.length - 1].avgPrice;

                    if (avgPrice > 0) {
                        basket[resource] = Math.ceil(MPI_BASKET_TARGET_VALUE / avgPrice);
                    } else {
                        console.log(`⚠️ MPI Warning: Initializing ${resource} failed due to 0 avgPrice.`);
                        basket[resource] = 0; 
                    }
                } else {
                    console.log(`⚠️ MPI Warning: Initializing ${resource} failed due to missing history.`);
                    basket[resource] = 0; 
                }
            }
            Memory.banker.basket = basket;
            console.log(`🏦 Banker: New fixed MPI basket quantities established in Memory.`);
        }
        
        // Establish baseline cost using the newly fixed basket
        if  (!Memory.banker.baselineMPI) {
            Memory.banker.baselineMPI = this.getCurrentMPI();
            Memory.banker.initTime = Game.time; 
            console.log(`🏦 Banker: Baseline MPI set to ${Memory.banker.baselineMPI.toLocaleString()} at tick ${Game.time}`);
        } else {
            console.log(`🏦 Banker: Baseline MPI is already set at ${Memory.banker.baselineMPI.toLocaleString()}`);
        }
    },

    /**
     * Calculates the current cost of the defined MPI Basket using fixed quantities.
     * @returns {number} The aggregate cost of the basket at current market prices.
     */
    getCurrentMPI: function() {
        // Ensure the basket exists in memory prior to calculation
        if (!Memory.banker || !Memory.banker.basket) {
            return 0; 
        }

        let totalBasketCost = 0;
        const basket = Memory.banker.basket;

        for (const resource in basket) {
            const avgPrice = marketData.get(resource);
            
            if (avgPrice > 0) {
                totalBasketCost += (avgPrice * basket[resource]);
            } else {
                console.log(`⚠️ MPI Warning: No current SMA data for ${resource}`);
            }
        }

        return totalBasketCost;
    },
    
    /**
     * Retrieves the baseline MPI data safely.
     * @returns {Object|null} An object with baselineMPI and initTime, or null if not set.
     */
    getInitialMPI: function() {
        if (Memory.banker && Memory.banker.baselineMPI && Memory.banker.initTime && Memory.banker.basket) {
            return {
                baselineMPI: Memory.banker.baselineMPI,
                initTime: Memory.banker.initTime
            };
        }
        return null;
    },
    
    /**
     * Calculates all inflation metrics without logging or notifying.
     * Utilized for internal logic checks within other modules.
     * @returns {Object|null} Data object with currentCost, totalInflation, and periodicInflation.
     */
    getMPIResults: function() {
        const initialData = this.getInitialMPI();

        if (!initialData) {
            return null; 
        }

        const currentCost = this.getCurrentMPI();
        const inflationMultiplier = currentCost / initialData.baselineMPI;
        const totalInflationPercent = ((inflationMultiplier - 1) * 100);
        
        const elapsedTicks = Game.time - initialData.initTime;
        const periods = elapsedTicks / 57600;
        
        let periodicInflationPercent = 0;
        if (periods > 0) {
            const ratePerPeriod = Math.pow(inflationMultiplier, 1 / periods) - 1;
            periodicInflationPercent = (ratePerPeriod * 100);
            Memory.periodicInflationPercent = periodicInflationPercent;
        }

        return {
            currentCost: currentCost,
            totalInflationPercent: totalInflationPercent,
            periodicInflationPercent: periodicInflationPercent,
            elapsedTicks: elapsedTicks
        };
    },
    
    /**
     * Handles console logging and email notifications using getMPIResults().
     */
    report: function() {
        const results = this.getMPIResults();

        // Initialize baseline if metrics are missing
        if (!results) {
            this.setInitialMPI();
            return;
        }

        const totalDisp = results.totalInflationPercent.toFixed(2);
        const periodDisp = results.periodicInflationPercent.toFixed(2);

        console.log(`📊 Current Screeps MPI (Standard Basket): ${results.currentCost.toLocaleString()} credits`);
        console.log(`📈 Total Economy Inflation: ${results.totalInflationPercent > 0 ? '+' : ''}${totalDisp}%`);
        console.log(`⏱️ Est. Inflation per 57600 ticks: ${results.periodicInflationPercent > 0 ? '+' : ''}${periodDisp}%`);
        
        Game.notify(`[${Game.shard.name}] INFLATION REPORT: Total: ${results.totalInflationPercent > 0 ? '+' : ''}${totalDisp}% | Per 57600 Ticks: ${results.periodicInflationPercent > 0 ? '+' : ''}${periodDisp}%`, 1);
    },
    /**
     * Deletes all previous MPI tracking history and initializes a new baseline.
     * Recalculates the basket quantities and resets the tracking timer to the current tick.
     */
    reset: function() {
        if (Memory.banker) {
            // Safely delete only the MPI-specific properties in case Memory.banker is used elsewhere
            delete Memory.banker.basket;
            delete Memory.banker.baselineMPI;
            delete Memory.banker.initTime;
        }
        
        console.log(`🏦 Banker: Purging previous MPI data and establishing a new baseline...`);
        this.setInitialMPI();
    }
};