const MarketData = require('MarketData');

module.exports = {
    /**
     * Executes the CPU_UNLOCK market strategy.
     */
    run: function(treasuryOnTarget) {
        // Restrict execution to the designated shard
        if (Game.shard.name === 'shardX') {

            // Retrieve the Simple Moving Average
            let historicalAvg = MarketData.get(CPU_UNLOCK);
            
            // Validate data availability prior to calculation
            if (historicalAvg > 0) {
                
                let maxAcceptableBuyPrice = historicalAvg * 0.45;
                let minAcceptableSellPrice = historicalAvg * 1.5; 
                
                if (!treasuryOnTarget || Game.resources[CPU_UNLOCK] > 200) {
                    minAcceptableSellPrice = historicalAvg * 1.1;}
                // ==========================================
                // --- IMMEDIATE BUYING LOGIC ---
                // ==========================================
                let sellOrders = Game.market.getAllOrders({type: ORDER_SELL, resourceType: CPU_UNLOCK})
                                            .sort((a, b) => a.price - b.price);
                
                if (sellOrders.length > 0) {
                    let lowestSellOrder = sellOrders[0];
                    
                    if (lowestSellOrder.price <= maxAcceptableBuyPrice) {
                        if (Game.market.credits >= lowestSellOrder.price) {
                            let result = Game.market.deal(lowestSellOrder.id, 1);
                            
                            if (result === OK) {
                                console.log(`Market transaction executed: Purchased 1 CPU_UNLOCK at ${lowestSellOrder.price}.`);
                            } else {
                                console.log(`Transaction failure: CPU_UNLOCK purchase error code ${result}.`);
                            }
                        } else {
                            console.log(`Insufficient credits for CPU_UNLOCK at ${lowestSellOrder.price}. Current balance: ${Game.market.credits.toFixed(2)}.`);
                        }
                    }
                }

                // Retrieve all active player orders once for both buy and sell checks
                let activeOrders = Object.values(Game.market.orders);

                // ==========================================
                // --- BUY ORDER POSTING LOGIC ---
                // ==========================================
                let existingBuyOrder = activeOrders.some(order => order.type === ORDER_BUY && order.resourceType === CPU_UNLOCK);

                if (!existingBuyOrder) {
                    let buyOrderResult = Game.market.createOrder({
                        type: ORDER_BUY,
                        resourceType: CPU_UNLOCK,
                        price: maxAcceptableBuyPrice,
                        totalAmount: 1
                    });

                    if (buyOrderResult === OK) {
                        console.log(`Market order posted: Buy 1 CPU_UNLOCK at ${maxAcceptableBuyPrice.toFixed(2)}.`);
                    } else {
                        console.log(`Order creation failure: CPU_UNLOCK buy order error code ${buyOrderResult}.`);
                    }
                }

                // ==========================================
                // --- IMMEDIATE SELLING LOGIC ---
                // ==========================================
                // Verify inventory before attempting a sale or posting a sell order
                if (Game.resources[CPU_UNLOCK] && Game.resources[CPU_UNLOCK] > 0) {
                    
                    let buyOrders = Game.market.getAllOrders({type: ORDER_BUY, resourceType: CPU_UNLOCK})
                                                .sort((a, b) => b.price - a.price); 
                    
                    if (buyOrders.length > 0) {
                        let highestBuyOrder = buyOrders[0];
                        
                        if (highestBuyOrder.price >= minAcceptableSellPrice) {
                            let result = Game.market.deal(highestBuyOrder.id, 1);
                            
                            if (result === OK) {
                                console.log(`Market transaction executed: Sold 1 CPU_UNLOCK at ${highestBuyOrder.price}.`);
                            } else {
                                console.log(`Transaction failure: CPU_UNLOCK sale error code ${result}.`);
                            }
                        }
                    }

                    // ==========================================
                    // --- SELL ORDER POSTING LOGIC ---
                    // ================================
                    let existingSellOrder = activeOrders.some(order => order.type === ORDER_SELL && order.resourceType === CPU_UNLOCK && order.remainingAmount > 0);

                    if (!existingSellOrder) {
                        // Find competing sell orders to undercut/match intelligently using Math.max
                        let competingSellOrders = Game.market.getAllOrders({type: ORDER_SELL, resourceType: CPU_UNLOCK})
                            .sort((a, b) => a.price - b.price);
                        
                        let targetSellPrice = minAcceptableSellPrice;
                        if (competingSellOrders.length > 0) {
                            let lowestCompetitor = competingSellOrders[0].price;
                            targetSellPrice = Math.max(((lowestCompetitor + minAcceptableSellPrice)/2), minAcceptableSellPrice);
                        }

                        let sellOrderResult = Game.market.createOrder({
                            type: ORDER_SELL,
                            resourceType: CPU_UNLOCK,
                            price: targetSellPrice,
                            totalAmount: 1
                        });
                        

                        if (sellOrderResult === OK) {
                            console.log(`Market order posted: Sell 1 CPU_UNLOCK at ${targetSellPrice.toFixed(2)}.`);
                        } else {
                            console.log(`Order creation failure: CPU_UNLOCK sell order error code ${sellOrderResult}.`);
                        }
                    }
                }

            } else {
                console.log('MarketData unavailable for CPU_UNLOCK. Strategy suspended.');
            }
        }
    }
};