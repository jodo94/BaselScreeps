const MarketData = require('MarketData');

module.exports = {
    /**
     * Executes the ACCESS_KEY market strategy.
     */
    run: function(treasuryOnTarget) {
        // Restrict execution to the designated shard
        if (Game.shard.name === 'shardX') {
          
 
            // Retrieve the Simple Moving Average
            let historicalAvg = MarketData.get(ACCESS_KEY);
            
            // Validate data availability prior to calculation
            if (historicalAvg > 0) {
                
                let maxAcceptableBuyPrice = historicalAvg * 0.5;
                let minAcceptableSellPrice = historicalAvg * 1.5; 
                
                if (!treasuryOnTarget || Game.resources[ACCESS_KEY] > 200) {
                    minAcceptableSellPrice = historicalAvg * 1.1;
                }
         
                // ==========================================
                // --- IMMEDIATE BUYING LOGIC ---
                // ==========================================
                let sellOrders = Game.market.getAllOrders({type: ORDER_SELL, resourceType: ACCESS_KEY})
                                            .sort((a, b) => a.price - b.price);
                
                if (sellOrders.length > 0) {
                    let lowestSellOrder = sellOrders[0];
                    
                    if (lowestSellOrder.price <= maxAcceptableBuyPrice) {
                        if (Game.market.credits >= lowestSellOrder.price) {
                            let result = Game.market.deal(lowestSellOrder.id, 1);
                            
                            if (result === OK) {
                                console.log(`Market transaction executed: Purchased 1 ACCESS_KEY at ${lowestSellOrder.price}.`);
                            } else {
                                console.log(`Transaction failure: ACCESS_KEY purchase error code ${result}.`);
                            }
                        } else {
                            console.log(`Insufficient credits for ACCESS_KEY at ${lowestSellOrder.price}. Current balance: ${Game.market.credits.toFixed(2)}.`);
                        }
                    }
                }

                // Retrieve all active player orders once for both buy and sell checks
                let activeOrders = Object.values(Game.market.orders);

                // ==========================================
                // --- BUY ORDER POSTING LOGIC ---
                // ==========================================
                let existingBuyOrder = activeOrders.some(order => order.type === ORDER_BUY && order.resourceType === ACCESS_KEY);

                if (!existingBuyOrder) {
                    let buyOrderResult = Game.market.createOrder({
                        type: ORDER_BUY,
                        resourceType: ACCESS_KEY,
                        price: maxAcceptableBuyPrice,
                        totalAmount: 1
                    });

                    if (buyOrderResult === OK) {
                        console.log(`Market order posted: Buy 1 ACCESS_KEY at ${maxAcceptableBuyPrice.toFixed(2)}.`);
                    } else {
                        console.log(`Order creation failure: ACCESS_KEY buy order error code ${buyOrderResult}.`);
                    }
                }

                // ==========================================
                // --- IMMEDIATE SELLING LOGIC ---
                // ==========================================
                // Verify inventory before attempting a sale or posting a sell order
                if (Game.resources[ACCESS_KEY] && Game.resources[ACCESS_KEY] > 0) {
                    
                    let buyOrders = Game.market.getAllOrders({type: ORDER_BUY, resourceType: ACCESS_KEY})
                                                .sort((a, b) => b.price - a.price); 
                    
                    if (buyOrders.length > 0) {
                        let highestBuyOrder = buyOrders[0];
                        
                        if (highestBuyOrder.price >= minAcceptableSellPrice) {
                            let result = Game.market.deal(highestBuyOrder.id, 1);
                            
                            if (result === OK) {
                                console.log(`Market transaction executed: Sold 1 ACCESS_KEY at ${highestBuyOrder.price}.`);
                            } else {
                                console.log(`Transaction failure: ACCESS_KEY sale error code ${result}.`);
                            }
                        }
                    }

                    // ==========================================
                    // --- SELL ORDER POSTING LOGIC ---
                    // ==========================================
                    let existingSellOrder = activeOrders.some(order => order.type === ORDER_SELL && order.resourceType === ACCESS_KEY);

                    if (!existingSellOrder) {
                        let sellOrderResult = Game.market.createOrder({
                            type: ORDER_SELL,
                            resourceType: ACCESS_KEY,
                            price: minAcceptableSellPrice,
                            totalAmount: 1
                        });

                        if (sellOrderResult === OK) {
                            console.log(`Market order posted: Sell 1 ACCESS_KEY at ${minAcceptableSellPrice.toFixed(2)}.`);
                        } else {
                            console.log(`Order creation failure: ACCESS_KEY sell order error code ${sellOrderResult}.`);
                        }
                    }
                }

            } else {
                console.log('MarketData unavailable for ACCESS_KEY. Strategy suspended.');
            }
        }
    }
};