// dynamicCommMarket.js
const marketData = require('MarketData'); 

const LEVEL_FIVE_COMMODITIES = [
    RESOURCE_ESSENCE, RESOURCE_DEVICE, RESOURCE_CIRCUIT, 
    RESOURCE_LIQUID, RESOURCE_MACHINE
];

const VOLATILITY_CACHE = {};

module.exports = {
    tick: function(room, roomName) {
        // ---------------------------------------------------------
        // EARLY EXIT & CACHE INITIALIZATION
        // ---------------------------------------------------------
        if (!room.terminal || room.terminal.cooldown !== 0) return;

        if (!global.cachedOrders || Game.time !== global.cachedOrdersTick) {
            global.cachedOrders = Game.market.getAllOrders();
            global.cachedOrdersTick = Game.time;
        }

        const currentCredits = Game.market.credits;
        const freeCapacity = room.terminal.store.getFreeCapacity();
        let currentEnergy = room.terminal.store[RESOURCE_ENERGY] || 0;
        let spendableEnergy = Math.max(0, currentEnergy - 15000);
        
        let dealMadeThisTick = false;

        // ---------------------------------------------------------
        // RISK & ALLOCATION PARAMETERS
        // ---------------------------------------------------------
        const RISK_CAPITAL_ALLOCATION = 0.10; // Max 10% of total credits per commodity
        const MAX_SPATIAL_ALLOCATION = 0.15;  // Max 15% of terminal free space per commodity
        const BASE_MARGIN = 0.10;             // Minimum 10% mathematical spread

        // =========================================================
        // COMMODITY MARKET MAKING LOOP
        // =========================================================
        for (let res of LEVEL_FIVE_COMMODITIES) {
            if (dealMadeThisTick) break;

            let currentAmount = room.terminal.store[res] || 0;

            // 1. DYNAMIC PRICING VIA DUAL-SMA STANDARD DEVIATION
            let buyMult = 1.0 - BASE_MARGIN;
            let sellMult = 1.0 + BASE_MARGIN;

            if (!VOLATILITY_CACHE[res] || (Game.time - VOLATILITY_CACHE[res].timestamp > 1000)) {
                const history = Game.market.getHistory(res);
                if (history && history.length > 0) {
                    const days = history.length;
                    const shortTerm = Math.min(3, days);
                    
                    let shortStdDevSum = 0, longStdDevSum = 0;
                    for (let i = 0; i < days; i++) longStdDevSum += history[i].stddevPrice;
                    for (let i = days - shortTerm; i < days; i++) shortStdDevSum += history[i].stddevPrice;
                    
                    const smaLong = longStdDevSum / days;
                    const smaShort = shortStdDevSum / shortTerm;
                    
                    const recentData = history[days - 1];
                    if (recentData.avgPrice > 0 && smaLong > 0) {
                        const dynamicSensitivity = smaShort / smaLong;
                        const volIndex = recentData.stddevPrice / recentData.avgPrice;
                        const dynamicSpread = BASE_MARGIN + (dynamicSensitivity * volIndex);
                        
                        buyMult = 1.0 - dynamicSpread;
                        sellMult = 1.0 + dynamicSpread;
                    }
                }
                VOLATILITY_CACHE[res] = { timestamp: Game.time, buy: buyMult, sell: sellMult };
            }

            const cachedMultipliers = VOLATILITY_CACHE[res];
            const randomDecimal = Math.random() / 12; // 0.0833 algorithmic jitter

            const activeBuyMultiplier = cachedMultipliers.buy + randomDecimal;
            const activeSellMultiplier = cachedMultipliers.sell + randomDecimal;

            // 2. BASELINE VALUATIONS
            let resAvgPrice = marketData.get(res);
            if (resAvgPrice === 0) {
                let activeSellOrders = global.cachedOrders.filter(o => o.type === ORDER_SELL && o.resourceType === res);
                resAvgPrice = activeSellOrders.length > 0 ? activeSellOrders[0].price : 1000; 
            }

            const maxBuyPrice = resAvgPrice * activeBuyMultiplier;
            const minSellPrice = resAvgPrice * activeSellMultiplier;

            // 3. DYNAMIC TARGET CALCULATION (Solvency & Capacity)
            let affordableVolume = Math.floor((currentCredits * RISK_CAPITAL_ALLOCATION) / resAvgPrice);
            let spatialVolume = Math.floor(freeCapacity * MAX_SPATIAL_ALLOCATION);
            let targetInventory = Math.min(affordableVolume, spatialVolume);

            // =====================================================
            // EXECUTION: BUY LOGIC
            // =====================================================
            if (currentAmount < targetInventory) {
                let amountNeeded = targetInventory - currentAmount;
                let activeSellOrders = global.cachedOrders.filter(o => o.type === ORDER_SELL && o.resourceType === res);
                activeSellOrders.sort((a, b) => a.price - b.price);

                let resourceDealt = false;

                for (let i = 0; i < activeSellOrders.length; i++) {
                    let bestOrder = activeSellOrders[i];
                    if (bestOrder.price > maxBuyPrice) continue;

                    let dealAmount = Math.min(amountNeeded, bestOrder.amount);
                    let energyCost = Game.market.calcTransactionCost(dealAmount, roomName, bestOrder.roomName);

                    if (spendableEnergy < energyCost) {
                        dealAmount = Math.floor(dealAmount * (spendableEnergy / energyCost) * 0.95);
                        energyCost = Game.market.calcTransactionCost(dealAmount, roomName, bestOrder.roomName);
                    }

                    if (dealAmount > 0 && spendableEnergy >= energyCost && currentCredits >= (dealAmount * bestOrder.price)) {
                        if (Game.market.deal(bestOrder.id, dealAmount, roomName) === OK) {
                            dealMadeThisTick = true;
                            resourceDealt = true;
                            break;
                        }
                    }
                }

                // Place dynamic limit order if no deals execute
                if (!resourceDealt && !dealMadeThisTick) {
                    let myBuyOrders = _.filter(Game.market.orders, o => o.type === ORDER_BUY && o.resourceType === res && o.roomName === roomName);
                    if (myBuyOrders.length === 0) {
                        let competitivePrice = activeSellOrders.length > 0 ? Math.min(activeSellOrders[0].price, maxBuyPrice) : maxBuyPrice;
                        let fee = (amountNeeded * competitivePrice) * 0.05;

                        if (currentCredits >= fee) {
                            Game.market.createOrder({
                                type: ORDER_BUY, resourceType: res,
                                price: competitivePrice, totalAmount: amountNeeded, roomName: roomName
                            });
                        }
                    }
                }
            }

            // =====================================================
            // EXECUTION: SELL LOGIC
            // =====================================================
            if (!dealMadeThisTick && currentAmount > 0) {
                let activeBuyOrders = global.cachedOrders.filter(o => o.type === ORDER_BUY && o.resourceType === res);
                activeBuyOrders.sort((a, b) => b.price - a.price);

                let resourceDealt = false;

                for (let i = 0; i < activeBuyOrders.length; i++) {
                    let bestOrder = activeBuyOrders[i];
                    if (bestOrder.price < minSellPrice) continue;

                    let dealAmount = Math.min(currentAmount, bestOrder.amount);
                    let energyCost = Game.market.calcTransactionCost(dealAmount, roomName, bestOrder.roomName);

                    if (spendableEnergy < energyCost) {
                        dealAmount = Math.floor(dealAmount * (spendableEnergy / energyCost) * 0.95);
                        energyCost = Game.market.calcTransactionCost(dealAmount, roomName, bestOrder.roomName);
                    }

                    if (dealAmount > 0 && spendableEnergy >= energyCost) {
                        if (Game.market.deal(bestOrder.id, dealAmount, roomName) === OK) {
                            dealMadeThisTick = true;
                            resourceDealt = true;
                            break;
                        }
                    }
                }

                // Place dynamic limit order if no deals execute
                if (!resourceDealt && !dealMadeThisTick) {
                    let mySellOrders = _.filter(Game.market.orders, o => o.type === ORDER_SELL && o.resourceType === res && o.roomName === roomName);
                    if (mySellOrders.length === 0) {
                        let competitivePrice = activeBuyOrders.length > 0 ? Math.max(activeBuyOrders[0].price, minSellPrice) : minSellPrice;
                        let fee = (currentAmount * competitivePrice) * 0.05;

                        if (currentCredits >= fee) {
                            Game.market.createOrder({
                                type: ORDER_SELL, resourceType: res,
                                price: competitivePrice, totalAmount: currentAmount, roomName: roomName
                            });
                        }
                    }
                }
            }
        }
    }
};