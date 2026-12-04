const MarketData = require('MarketData');

module.exports = {
    /**
     * Runs the pixel arbitrage logic (Generate and drip-sell on premium) across any shard
     */
    run: function(treasurySolvent) {
        // --- 0. CLEAR FULFILLED ORDERS ---
        for (let id in Game.market.orders) {
            let order = Game.market.orders[id];
            if (order.remainingAmount === 0) {
                let cancelResult = Game.market.cancelOrder(id);
                if (cancelResult === OK) {
                    console.log(`[Market] Cleared fulfilled order ID ${id} (${order.resourceType}, ${order.type}).`);
                }
            }
        }
        
        if ( Game.cpu.bucket === 10000) {
            this.handleGeneration();
        }
        else {this.handleTrading(treasurySolvent);}
    },

    handleGeneration: function() {
        Game.cpu.generatePixel();
       
        console.log(`🎮 Successfully generated a pixel on ${Game.shard.name}!`);
    },

    handleTrading: function(treasurySolvent) {
        let historicalAvg = MarketData.get(PIXEL);
        
        // Guard clause: Ensure we actually have data before doing math
        if (!historicalAvg || historicalAvg <= 0) return;

        let maxAcceptableBuyPrice = historicalAvg * 0.5;// 50% discount
        let minAcceptableSellPrice = historicalAvg * 1.5; // 50% premium
        let Era = Memory.Era
        const pixelCount = (Game.resources && Game.resources[PIXEL]) || (Game.market && Game.market.credits ? 0 : 0); // fallback safety
        let currentPixels = Game.resources && Game.resources[PIXEL] ? Game.resources[PIXEL] : 0;

        if (Era % 222 == 0 || !Memory.TreasurySolvent  ) {
            minAcceptableSellPrice = Math.min(historicalAvg * 0.66);
        }
        
        this.buyPixels(maxAcceptableBuyPrice);
        this.sellPixels(minAcceptableSellPrice);
    },

    buyPixels: function(maxPrice) {
        // Fetch, filter for cheap prices, and sort lowest to highest
        let validSellOrders = Game.market.getAllOrders({type: ORDER_SELL, resourceType: PIXEL})
            .filter(order => order.price <= maxPrice)
            .sort((a, b) => a.price - b.price);

        if (validSellOrders.length === 0) return;

        let bestOrder = validSellOrders[0];

        // Guard clause: Check for sufficient credits
        if (Game.market.credits < bestOrder.price) {
            console.log(`⚠️ Cheap PIXEL found at ${bestOrder.price}, but you only have ${Game.market.credits.toFixed(2)} credits!`);
            return;
        }

        let result = Game.market.deal(bestOrder.id, 1);
        if (result === OK) {
            console.log(`🛒 AUTOMATED BUY (${Game.shard.name}): Sniped 1 PIXEL at ${bestOrder.price} (Target max was ${maxPrice.toFixed(2)}).`);
        } else {
            console.log(`❌ Failed to buy PIXEL on ${Game.shard.name}. Error code: ${result}`);
        }
    },

    sellPixels: function(minPrice) {
        let currentPixels = Game.resources && Game.resources[PIXEL] ? Game.resources[PIXEL] : 0;
        if (currentPixels < 1) return;

        // Fetch, filter for high prices, and sort highest to lowest
        let validBuyOrders = Game.market.getAllOrders({type: ORDER_BUY, resourceType: PIXEL})
            .filter(order => order.price >= minPrice)
            .sort((a, b) => b.price - a.price); 

        if (validBuyOrders.length === 0) return;

        let bestOrder = validBuyOrders[0];
        let result = Game.market.deal(bestOrder.id, 1);
        
        if (result === OK) {
            console.log(`💰 AUTOMATED SALE (${Game.shard.name}): Dumped 1 PIXEL at ${bestOrder.price}.`);
        } else {
            console.log(`❌ Failed to sell PIXEL on ${Game.shard.name}. Error code: ${result}`);
        }
    }
};