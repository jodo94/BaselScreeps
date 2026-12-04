/**
 * ==============================================================================
 * MODULE: Treasury
 * ==============================================================================
 * Macroeconomic Overview:
 * Evaluates aggregate empire performance against nominal market inflation (MPI),
 * tracking Fiat Currency purchasing power, Liquid Capital appreciation, and 
 * systemic liquidity/solvency ratios across eras.
 * ==============================================================================
 */
const mpi = require('Treasury.MarketPriceIndex');
const energyWealthCalculator = require('Treasury.EnergyWealthCalculator');
const wealthCalculator = require('Treasury.WealthCalculator');
const traderLedger = require('Treasury.TraderLedger');
const quickYearlyInflation = require('Treasury.quickYearlyInflation');

// Default minimum ratio of Fiat Currency (Credits) to Total Nominal Wealth:
// 50% on all shards, except when a shard is at war, then it's 5%
const BASE_SOLVENCY_TARGET = 0.05;
const DEFAULT_SOLVENCY_TARGET = (Memory.atWar == 1)
    ? (BASE_SOLVENCY_TARGET / 10)
    : BASE_SOLVENCY_TARGET;

module.exports = {
    /**
     * Macroeconomic Meta-Report
     * Executes reporting across all Treasury sub-modules.
     */
    report: function() {
        mpi.report();
        wealthCalculator.report();
        energyWealthCalculator.report();
        this.checkPower();
    },
    
    qadInflation: function() {
        quickYearlyInflation.calculateRates();
    },

    /**
     * Combined Macroeconomic Evaluation: Verifies purchasing power, 
     * total asset power against inflation, and fiat solvency ratio.
     * Memory.TreasuryonTarget is set to true ONLY if all metrics are on target.
     */
    checkPower: function() {
        const purchasingResult = this.checkPurchasingPower();
        const assetResult = this.checkAssetPower();
        const solvencyResult = this.checkSolvency();

        if (!purchasingResult || !assetResult || !solvencyResult) {
            return;
        }

        // Purchasing power, asset power, and solvency must all be on target
        if (purchasingResult.onTarget && assetResult.onTarget && solvencyResult.onTarget) {
            Memory.TreasuryonTarget = true;
            console.log(`🟢 Macroeconomic Consensus: ON TARGET on ${Game.shard.name}. Purchasing power, physical assets, and solvency ratio are all healthy.`);
            Game.notify(`🟢 Macroeconomic Consensus: ON TARGET on ${Game.shard.name}. Purchasing power, physical assets, and solvency ratio are all healthy.`, 1);
        } else {
            Memory.TreasuryonTarget = false;
            console.log(`🔴 Macroeconomic Consensus: OFF TARGET on ${Game.shard.name}. One or more wealth or solvency metrics are failing.`);
            Game.notify(`🔴 Macroeconomic Consensus: OFF TARGET on ${Game.shard.name}. One or more wealth or solvency metrics are failing.`, 1);
        }

        return {
            purchasingPower: purchasingResult,
            assetPower: assetResult,
            solvency: solvencyResult,
            onTarget: Memory.TreasuryonTarget
        };
    },

    /**
     * Evaluates Empire Solvency / Liquidity Ratio:
     * Ensures Fiat Currency (Game.market.credits) represents at least the target 
     * percentage (0.29 on shard3, 0.029 on shardX) of Total Nominal Wealth.
     * 
     * Formula: Solvency Ratio = Fiat Currency / (Fiat Currency + Liquid Capital)
     * 
     * @param {number} [targetRatio=DEFAULT_SOLVENCY_TARGET] - Minimum required credit-to-total-wealth ratio.
     * @returns {Object} Detailed solvency metrics and target status.
     */
    checkSolvency: function(targetRatio = DEFAULT_SOLVENCY_TARGET) {
        // --- 1. FIAT CURRENCY & TOTAL WEALTH VALUATION ---
        const fiatCredits = Game.market.credits || 0;
        const totalNominalWealth = wealthCalculator.getCurrentWealth() || 0;

        // --- 2. SOLVENCY RATIO CALCULATION ---
        // Solvency ratio measures immediate liquid purchasing power relative to total empire wealth
        const currentRatio = totalNominalWealth > 0 ? (fiatCredits / totalNominalWealth) : 1;
        const requiredCredits = totalNominalWealth * targetRatio;
        const creditSurplusOrDeficit = fiatCredits - requiredCredits;
        const onTarget = currentRatio >= targetRatio;

        Memory.TreasurySolvent = onTarget;

        // --- 3. TELEMETRY & FINANCIAL REPORTING ---
        const currentPct = (currentRatio * 100).toFixed(2);
        const targetPct = (targetRatio * 100).toFixed(2);

        console.log(`=== 🏦 TREASURY SOLVENCY REPORT ===`);
        console.log(`Fiat Currency (Credits): ${Math.round(fiatCredits).toLocaleString()}`);
        console.log(`Total Nominal Wealth:    ${Math.round(totalNominalWealth).toLocaleString()}`);
        console.log(`Liquidity / Solvency:    ${currentPct}% (Target: >= ${targetPct}%)`);

        if (onTarget) {
            console.log(`🟢 Status: SOLVENT on ${Game.shard.name}. Fiat reserve exceeds target by ${Math.round(creditSurplusOrDeficit).toLocaleString()} credits.`);
        } else {
            console.log(`🔴 Status: ILLIQUID / INSOLVENT on ${Game.shard.name}. Fiat reserve is short by ${Math.round(Math.abs(creditSurplusOrDeficit)).toLocaleString()} credits to hit ${targetPct}% solvency.`);
        }

        return {
            fiatCredits: fiatCredits,
            totalWealth: totalNominalWealth,
            solvencyRatio: currentRatio,
            targetRatio: targetRatio,
            creditDelta: creditSurplusOrDeficit,
            onTarget: onTarget
        };
    },

    /**
     * Checks if current live credits have successfully outpaced inflation
     * relative to your starting wallet balance.
     */
    checkPurchasingPower: function() {
        // 1. Ensure we have our starting baseline
        if (!Memory.wallet) {
            Memory.wallet = Game.market.credits + 1;
        }

        // 2. Fetch the silent data object from your MPI module
        const mpiData = mpi.getMPIResults();

        if (!mpiData) {
            console.log("🏦 Treasury: Waiting for MPI baseline to initialize...");
            return null;
        }

        // 3. Calculate the Inflation Multiplier
        const inflationMultiplier = 1 + (mpiData.totalInflationPercent / 100);

        // 4. Calculate exactly how many credits you NEED right now to break even
        const targetBalance = (Memory.wallet) * inflationMultiplier;

        // 5. Compare against your actual live credits
        const actualBalance = Game.market.credits;
        const netPurchasingPower = actualBalance - targetBalance;
        const onTarget = netPurchasingPower >= 0;

        // --- Console Output ---
        console.log(`=== 🏦 TREASURY REPORT ===`);
        console.log(`Initial Wallet: ${Memory.wallet.toLocaleString()}`);
        console.log(`Target Balance: ${targetBalance.toLocaleString()} (Adjusted for ${mpiData.totalInflationPercent.toFixed(2)}% inflation)`);
        console.log(`Actual Balance: ${actualBalance.toLocaleString()}`);

        if (onTarget) {
            console.log(`🟢 Status: PROFITABLE on ${Game.shard.name}. You beat inflation by ${netPurchasingPower.toLocaleString()} real credits!`);
        } else {
            console.log(`🔴 Status: LOSING POWER on ${Game.shard.name}. You are falling behind by ${netPurchasingPower.toLocaleString()} real credits.`);
        }

        return {
            targetBalance: targetBalance,
            actualBalance: actualBalance,
            realProfit: netPurchasingPower,
            onTarget: onTarget
        };
    },

    checkAssetPower: function() {
        // 1. Ensure WealthCalculator has initialized its baseline in memory
        let initialWealthData = wealthCalculator.getInitialWealth();
        if (!initialWealthData) {
            wealthCalculator.setInitialWealth();
            initialWealthData = wealthCalculator.getInitialWealth();
        }
        const baselineWealth = initialWealthData ? initialWealthData.baselineWealth : (wealthCalculator.getCurrentWealth() || 1);

        // 2. Fetch the silent data object from your MPI module
        const mpiData = mpi.getMPIResults();

        if (!mpiData) {
            console.log("🏦 Treasury: Waiting for MPI baseline to initialize...");
            return null;
        }

        // 3. Calculate the Inflation Multiplier
        const inflationMultiplier = 1 + (mpiData.totalInflationPercent / 100);

        // 4. Calculate exactly how much asset wealth you NEED right now to break even with inflation
        const targetWealth = baselineWealth * inflationMultiplier;

        // 5. Compare against actual live total asset wealth pulled via WealthCalculator
        const actualWealth = wealthCalculator.getCurrentWealth();
        const netAssetPower = actualWealth - targetWealth;
        const onTarget = netAssetPower >= 0;

        // --- Console Output ---
        console.log(`=== 🏦 TREASURY ASSET POWER REPORT ===`);
        console.log(`Initial Asset Baseline: ${Math.round(baselineWealth).toLocaleString()}`);
        console.log(`Target Wealth: ${Math.round(targetWealth).toLocaleString()} (Adjusted for ${mpiData.totalInflationPercent.toFixed(2)}% inflation)`);
        console.log(`Actual Wealth: ${Math.round(actualWealth).toLocaleString()}`);

        if (onTarget) {
            console.log(`🟢 Status: ASSET PROFITABLE on ${Game.shard.name}. Total wealth beat inflation by ${Math.round(netAssetPower).toLocaleString()} value units!`);
        } else {
            console.log(`🔴 Status: ASSET DEPRECIATING on ${Game.shard.name}. Total wealth is falling behind by ${Math.round(Math.abs(netAssetPower)).toLocaleString()} value units.`);
        }

        return {
            targetWealth: targetWealth,
            actualWealth: actualWealth,
            realAssetProfit: netAssetPower,
            onTarget: onTarget
        };
    },

    /**
     * Exports the Deca-Era macroeconomic archive as a CSV string
     * for easy copy-pasting into Excel or Google Sheets.
     */
    exportArchive: function() {
        if (!Memory.treasuryArchive || Memory.treasuryArchive.length === 0) {
            return "No historical data archived yet.";
        }

        // Setup the CSV headers to include your new baselines
        let csv = "Era,Tick,Inflation (%),Credits Wealth Growth (%),Energy Wealth Growth (%),Wealth Baseline,Energy Baseline\n";

        // Loop through history and append rows
        Memory.treasuryArchive.forEach(record => {
            csv += `${record.era},${record.tick},${record.inflation},${record.wealthGrowth},${record.energyWealthGrowth},${record.wealthBaselineValue},${record.energyBaselineValue}\n`;
        });

        console.log(csv);
        return "Success: CSV data printed above. Copy and paste directly into Excel/Sheets!";
    },

    /**
     * Archives the current macroeconomic metrics into the permanent ledger
     * prior to a systemic reset.
     */
    archive: function() {
        if (!Memory.treasuryArchive) {
            Memory.treasuryArchive = [];
        }

        // Fetch the raw results before the memory wipe
        const mpiData = mpi.getMPIResults();
        const wealthData = wealthCalculator.getWealthResults();
        const energyData = energyWealthCalculator.getWealthResults();
        const wealthInit = wealthCalculator.getInitialWealth();
        const energyInit = energyWealthCalculator.getInitialWealth();

        // Push to our new permanent ledger
        Memory.treasuryArchive.push({
            era: Memory.Era || 0,
            tick: Game.time,
            inflation: mpiData ? parseFloat(mpiData.totalInflationPercent.toFixed(2)) : 0,
            wealthGrowth: wealthData ? parseFloat(wealthData.totalGrowthPercent.toFixed(2)) : 0,
            energyWealthGrowth: energyData ? parseFloat(energyData.totalGrowthPercent.toFixed(2)) : 0,
            wealthBaselineValue: wealthInit ? Math.round(wealthInit.baselineWealth) : 0,
            energyBaselineValue: energyInit ? Math.round(energyInit.baselineWealth) : 0
        });

        console.log(`🏦 Treasury: Saved Deca-Era performance metrics to Memory.treasuryArchive. Current archive length: ${Memory.treasuryArchive.length}`);
    },

    /**
     * Comprehensive System Reset: Purges and re-initializes memory across
     * all Treasury sub-modules. Now safely archives data before wiping.
     */
    reset: function() {
        console.log("🏦 Treasury: Initiating complete economic system reset...");

        // --- Archive Data Before Wiping ---
        this.archive();

        // 1. Reset Core Treasury & Baselines
        delete Memory.wallet;
        delete Memory.assetBaseline;
        delete Memory.TreasuryonTarget;
        delete Memory.TreasurySolvent;

        Memory.wallet = Game.market.credits;
        Memory.assetBaseline = wealthCalculator.calculateTotalRoomWealth();

        mpi.reset();
        energyWealthCalculator.reset();
        wealthCalculator.reset();

        console.log("🏦 Treasury: All associated tracking modules have been successfully purged and re-initialized.");
    }
};