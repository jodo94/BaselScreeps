const MarketData = require('MarketData');

module.exports = {
    /**
     * Analyzes the economic viability of synthesizing XGHO2 vs buying it directly,
     * calculating the final profit/loss margin ("The Afterwards").
     * @param {number} energyOverheadPerUnit - Estimated energy spent per unit on transfers/boosting.
     * @returns {Object} Action recommendation and the credit margin per unit.
     */
    evaluateXGHO2: function(energyOverheadPerUnit = 5) {
        // 1. Fetch base mineral prices from your MarketData cache
        const zPrice = MarketData.get(RESOURCE_ZYNTHIUM) || 0;
        const kPrice = MarketData.get(RESOURCE_KEANIUM) || 0;
        const uPrice = MarketData.get(RESOURCE_UTRIUM) || 0;
        const lPrice = MarketData.get(RESOURCE_LEMERGIUM) || 0;
        const oPrice = MarketData.get(RESOURCE_OXYGEN) || 0;
        const hPrice = MarketData.get(RESOURCE_HYDROGEN) || 0;
        const xPrice = MarketData.get(RESOURCE_CATALYST) || 0;

        // 2. Fetch energy price and calculate overhead
        const energyPrice = MarketData.get(RESOURCE_ENERGY) || 0;
        const overheadCost = energyOverheadPerUnit * energyPrice;

        // 3. Calculate total production cost for 1 unit of XGHO2
        const productionCost = zPrice + kPrice + uPrice + lPrice + oPrice + (hPrice * 2) + xPrice + overheadCost;

        // 4. Get current market price for finished XGHO2
        const marketPrice = MarketData.get(RESOURCE_CATALYZED_GHODIUM_ACID) || 0;

        // 5. Calculate "The Afterwards" (Profit & ROI)
        const profit = marketPrice - productionCost;
        const roi = productionCost > 0 ? ((profit / productionCost) * 100).toFixed(2) : 0;
        const absoluteDiff = Math.abs(profit).toFixed(3);

        // 6. Console Output
        console.log(`=== 🧪 XGHO2 Economic Analysis ===`);
        console.log(`🛠️ Cost to Make (1x): ${productionCost.toFixed(3)} cr`);
        console.log(`📈 Market Price (1x): ${marketPrice.toFixed(3)} cr`);
        console.log(`-----------------------------------`);
        
        if (profit > 0) {
            console.log(`🟢 THE AFTERWARDS: Profitable!`);
            console.log(`If you MAKE and SELL it, you gain ${profit.toFixed(3)} cr per unit (ROI: +${roi}%).`);
            console.log(`Recommendation: SYNTHESIZE from scratch.`);
            return { action: 'SYNTHESIZE', margin: profit };
        } else if (profit < 0) {
            console.log(`🔴 THE AFTERWARDS: Operating at a Loss!`);
            console.log(`If you MAKE it, you lose ${absoluteDiff} cr per unit compared to just buying it directly.`);
            console.log(`Recommendation: BUY DIRECT.`);
            return { action: 'BUY', margin: profit };
        } else {
            console.log(`⚪ THE AFTERWARDS: Break-even.`);
            console.log(`Costs equal market price or data is missing.`);
            return { action: 'HOLD', margin: 0 };
        }
    }
};