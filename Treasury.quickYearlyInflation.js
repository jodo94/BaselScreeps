/**
 *  ==============================================================================
 *  MODULE: Treasury.SyntheticInflationIndex
 *  ==============================================================================
 *  Macroeconomic Overview: 
 *  This module merges the Synthetic Baseline weighting with Multi-Horizon CAGR.
 *  It calculates the exact physical quantity of assets needed to equal the 
 *  TARGET_BASE_VALUE on Day 0. It then prices that exact identical basket using 
 *  today's market data to find the aggregate macroeconomic growth multiplier, 
 *  which is then compounded across Daily, Weekly, Monthly, and Yearly horizons.
 *  ==============================================================================
 */
const marketData = require('MarketData');


// Fallback to 300,000,000 if not explicitly defined in Basel
const TARGET_BASE_VALUE = 30000000000; 

// Foundational Economy & Baseline standard
const TRACKED_RESOURCES = [
    RESOURCE_ENERGY,
    RESOURCE_ENERGY,
    RESOURCE_ENERGY,
    RESOURCE_ENERGY,
    RESOURCE_CATALYZED_GHODIUM_ACID,
    RESOURCE_CATALYZED_GHODIUM_ACID,
    RESOURCE_POWER,
    RESOURCE_BATTERY,
    RESOURCE_MACHINE, 
    RESOURCE_ORGANISM, 
    RESOURCE_DEVICE, 
    RESOURCE_ESSENCE, 
    CPU_UNLOCK,
    PIXEL,
    ACCESS_KEY

]; 

module.exports = {
    /**
     * Calculates the dynamically weighted baseline and resulting compound inflation.
     * @returns {Object} Total basket values and the compounded rates object.
     */
    calculateRates: function() {
        if (!Memory.marketData) {
            console.log("🏦 Treasury: MarketData archive is not yet initialized.");
            return null;
        }

        let totalBaselineValue = 0;
        let totalCurrentValue = 0;
        let totalDaysTracked = 0;
        let validItems = 0;

        console.log(`\n=== 📉 SYNTHETIC NUMÉRAIRE BASELINE & INFLATION ===`);

        TRACKED_RESOURCES.forEach(resource => {
            const data = Memory.marketData[resource];
            
            // Validate the presence of historical data
            if (data && data.history && data.history.length >= 2 && data.history[0] > 0) {
                const history = data.history;
                const daysTracked = history.length;
                
                const oldestPrice = history[0];
                const newestPrice = history[history.length - 1];
                
                // 1. Dynamic Weighting: quantity * oldestPrice == TARGET_BASE_VALUE
                const quantityWeight = TARGET_BASE_VALUE / oldestPrice;
                
                // 2. Value the Basket: Day 0 vs Current Day
                // By definition, itemBaselineValue will always equal TARGET_BASE_VALUE
                const itemBaselineValue = oldestPrice * quantityWeight; 
                const itemCurrentValue = newestPrice * quantityWeight;

                totalBaselineValue += itemBaselineValue;
                totalCurrentValue += itemCurrentValue;
                totalDaysTracked += daysTracked;
                validItems++;

                console.log(`${resource.padEnd(18)} | Wgt: ${Math.round(quantityWeight).toLocaleString()} | Current Value: ${Math.round(itemCurrentValue).toLocaleString()}`);
            }
        });

        if (validItems > 0) {
            const averageDaysTracked = totalDaysTracked / validItems;
            
            // 3. Macroeconomic Basket Growth (Total Current / Total Day 0)
            const aggregateGrowth = totalCurrentValue / totalBaselineValue;
            
            // 4. Establish the unified daily compounding multiplier
            const dailyMultiplier = Math.pow(aggregateGrowth, 1 / averageDaysTracked);

            // 5. Derive all other time horizons from this single compound rate
            const avgDaily   = (dailyMultiplier - 1) * 100;
            const avgWeekly  = (Math.pow(dailyMultiplier, 7) - 1) * 100;
            const avgMonthly = (Math.pow(dailyMultiplier, 30) - 1) * 100;
            const avgYearly  = (Math.pow(dailyMultiplier, 365) - 1) * 100;

            console.log(`========================================`);
            console.log(`🏦 Day 0 Target Basket: ${Math.round(totalBaselineValue).toLocaleString()} credits`);
            console.log(`🏦 Current Basket Val:  ${Math.round(totalCurrentValue).toLocaleString()} credits`);
            console.log(`----------------------------------------`);
            console.log(`🏦 Aggregate Daily:   ${avgDaily > 0 ? '+' : ''}${avgDaily.toFixed(4)}%`);
            console.log(`🏦 Aggregate Weekly:  ${avgWeekly > 0 ? '+' : ''}${avgWeekly.toFixed(2)}%`);
            console.log(`🏦 Aggregate Monthly: ${avgMonthly > 0 ? '+' : ''}${avgMonthly.toFixed(2)}%`);
            console.log(`🏦 Aggregate Yearly:  ${avgYearly > 0 ? '+' : ''}${avgYearly.toFixed(2)}%`);
            console.log(`========================================\n`);

            return {
                baselineValue: totalBaselineValue,
                currentValue: totalCurrentValue,
                horizon: Math.round(averageDaysTracked),
                rates: {
                    daily: avgDaily,
                    weekly: avgWeekly,
                    monthly: avgMonthly,
                    yearly: avgYearly
                }
            };
        }

        return null;
    }
};