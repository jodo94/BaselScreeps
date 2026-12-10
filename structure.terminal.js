/**
 * @file structure.terminal.js
 * @description Manages room terminal commerce, resource balancing, and market arbitrage.
 * 
 * Execution Priority Hierarchy (Maximum 1 market deal per tick per terminal):
 *   1. Survival Energy Purchase: Replenishes terminal energy up to target buffer.
 *   2. Reagent & Mineral Sales: Liquidates emergency overstocks or sells surplus above cost basis.
 *   3. Lab Reagent Purchasing: Acquires required lab/factory inputs below dynamic buy ceilings.
 *   4. Premium Energy Sales: Sells surplus energy during high-price market spikes if towers are full.
 *   5. Empire Funneling: Periodically ships local minerals to a central hub on shardX.
 */

// ==========================================
// MODULE IMPORTS
// ==========================================
const storageEnergyManagement = require('tick.storageEnergyManagement');
const marketData = require('MarketData');
const defenseManagement = require('tick.defenseMode');
const towerState = require('tick.towerEnergyManagement');
const terminalState = require('tick.terminalEnergyManagement');
const isLocalMineralProfitable = require('tick.isLocalMineralProfitable');
const isHarvestingExhaustingCPU = require('tick.isHarvestingExhaustingCPU');
const resolutionManagement = require('tick.resolutionManagement');

// ==========================================
// CONSTANTS & CONFIGURATION
// ==========================================

/** Synchronized profit margin and market creation fee from MarketData. */
const PROFIT_MARGIN = marketData.PROFIT_MARGIN !== undefined ? marketData.PROFIT_MARGIN : 0.05;
const PROFIT_MULTIPLIER = 1 + PROFIT_MARGIN;
const MARKET_FEE = marketData.MARKET_FEE !== undefined ? marketData.MARKET_FEE : 0.05;

/** Master list of resources actively maintained in the terminal for labs and factories. */
const REQUIRED_REAGENTS = [
    // Base Minerals
    RESOURCE_ZYNTHIUM, RESOURCE_KEANIUM, RESOURCE_UTRIUM, RESOURCE_LEMERGIUM,
    RESOURCE_OXYGEN, RESOURCE_HYDROGEN,
    RESOURCE_CATALYST,
    // Tier 1 Compounds
    RESOURCE_ZYNTHIUM_KEANITE, RESOURCE_UTRIUM_LEMERGITE, RESOURCE_HYDROXIDE,
    // Ghodium & Upgrade Reaction Chain
    RESOURCE_GHODIUM, RESOURCE_GHODIUM_HYDRIDE, RESOURCE_GHODIUM_ACID,
    RESOURCE_CATALYZED_GHODIUM_ACID,
    // Compressed Energy
    RESOURCE_BATTERY,
    // POWER && OPPS
    RESOURCE_POWER,
    RESOURCE_OPS
];

/** O(1) lookup set used during sales sweeps to protect required reagents from full liquidation. */
const REQUIRED_REAGENTS_SET = new Set(REQUIRED_REAGENTS);

/** Energy floor below which non-essential market transactions and reagent buys are halted. */
const ENERGY_CRITICAL_THRESHOLD = 15000;

/** Maximum baseline energy capacity targeted by the terminal before reagent buffers are deducted. */
const ENERGY_TARGET_MAX = 250000;

/** Inventory threshold for standard resources that triggers immediate market dumping. */
const TERMINAL_EMERGENCY_OVERSTOCK = 10000;

/** Inventory threshold for the room's native mineral that triggers immediate market dumping. */
const LOCAL_MINERAL_OVERSTOCK = 50000;

/** 
 * Dynamic inventory targets for required reagents. 
 * Mutated per room in tick() based on whether local mineral harvesting is currently profitable.
 */
let REAGENT_TARGET_BASE = 1600; // Standard inventory level to maintain
let REAGENT_TARGET_HIGH = 3600; // Stockpile target when market sell prices are deeply discounted
let REAGENT_TARGET_MID  = 2400; // Moderate stockpile target when market prices are moderately low
let REAGENT_TARGET_LOW  = 800;  // Reduced target when market buy prices are exceptionally high

/** Minimum quantity of the room's native mineral retained before surplus is sold on the market. */
const MINERAL_RESERVE_MINIMUM = 20000;

/** Energy capacity reserved per tracked reagent to ensure space/energy for trade operations. */
const ENERGY_REAGENT_BUFFER = 4800;

/** Unused buffer constant preserved for structural compatibility. */
const ENERGY_SURPLUS_BUFFER = 3600;

// Empire Funneling Configuration
const EMPIRE_FUNNEL_INTERVAL = 48000;        // Ticks between inter-room mineral shipments
const EMPIRE_FUNNEL_TARGET = 'E45S48';       // Destination room for funneled minerals
const EMPIRE_FUNNEL_AMOUNT = 5000;           // Quantity of native mineral sent per shipment
const EMPIRE_FUNNEL_ENERGY_RESERVE = 5000;   // Minimum energy left in terminal after paying transfer fee


module.exports = {

    /**
     * Main terminal execution loop called once per room per tick.
     * 
     * @param {Room} room - The Screeps Room object.
     * @param {string} roomName - The name of the room.
     * @param {number} currentRCL - Current Room Controller Level.
     * @param {number} bucket - Current CPU bucket level.
     * @param {number} gameTime - Current Game.time tick.
     */
    tick: function(room, roomName, currentRCL, bucket, gameTime) {
        
        // ---------------------------------------------------------
        // 1. EARLY EXIT & STATE VALIDATION
        // ---------------------------------------------------------
        const terminal = room.terminal;
        
        // Exit immediately if the room lacks a terminal or the terminal is on transfer cooldown
        if (!terminal || terminal.cooldown !== 0) return;

        // Suspend market operations if the global CPU bucket is critically depleted
        if (Game.cpu.bucket < 1000) return;

        // Refresh the cached global market order book using dynamic resolution TTL
        this._updateGlobalOrderCache();
        
        // Ensure the room's native mineral type is identified and stored in room memory
        this._initializeRoomMemory(room);

        // Double reagent stockpiling targets if local mineral extraction is unprofitable
        if (!isLocalMineralProfitable.get(roomName)) {
            REAGENT_TARGET_BASE = 3200;
            REAGENT_TARGET_HIGH = 7200;
            REAGENT_TARGET_MID  = 4800;
            REAGENT_TARGET_LOW  = 1600;
        } else {
            REAGENT_TARGET_BASE = 1600;
            REAGENT_TARGET_HIGH = 3600;
            REAGENT_TARGET_MID  = 2400;
            REAGENT_TARGET_LOW  = 800;
        }

        // Synchronize the reagent tracking list into global Memory if missing or outdated
        if (!Memory.REQUIRED_REAGENTS || Memory.REQUIRED_REAGENTS.length !== REQUIRED_REAGENTS.length) {
            Memory.REQUIRED_REAGENTS = REQUIRED_REAGENTS;
        }

        // Clean up fulfilled orders belonging to this room and return remaining active orders
        const activeLocalOrders = this._processLocalOrders(roomName);


        // ---------------------------------------------------------
        // 2. MARKET PRICING & MODIFIER LOGIC
        // ---------------------------------------------------------
        
        // Identify the highest external buy order for energy to establish raw spot value
        const energyBuyOrders = (global.buyOrders[RESOURCE_ENERGY] || []).filter(o => o.roomName !== roomName);
        const rawSpotEnergy = energyBuyOrders.length > 0 ? energyBuyOrders[0].price : 0.01;
        
        // Retrieve the long-term exponential moving average (EMA) price of energy, falling back to spot value
        const energyAvgPrice = marketData.get(RESOURCE_ENERGY) || rawSpotEnergy;

        // SAFEGUARD 1: Anchor energy opportunity cost to at least the EMA so empty/lowball order books
        // never trick the terminal into burning transfer energy below its true EMA value.
        const energyValue = Math.max(rawSpotEnergy, energyAvgPrice);
        
        // Check current room defense posture (0 = peaceful, >8 = heavy siege)
        const currentDefenseLevel = defenseManagement.get 
            ? defenseManagement.get(roomName) 
            : (Memory.rooms[roomName].defenseMode || 0);

        // Generate a randomized price jitter every 1000 ticks (0.00 to ~0.33)
        if (typeof global.marketFuzz === 'undefined' || Game.time % 1000 === 0) {
            global.marketFuzz = Math.random() / 3;
        }
        let randomDecimal = global.marketFuzz;
       
        // Retrieve baseline energy buy ceiling and sell floor from MarketData (with dynamic PROFIT_MULTIPLIER fallbacks)
        let maxEnergyBuyPrice  =  (energyAvgPrice / (2 * PROFIT_MULTIPLIER)) + ( Memory.atWar * energyAvgPrice);
        let minEnergySellPrice = marketData.getSellPrice(RESOURCE_ENERGY) || (energyAvgPrice * 2 * PROFIT_MULTIPLIER);

        // Determine whether this room is exempt from profit-seeking constraints
        const doesNotNeedToBeProfitable = 
            currentRCL < 8 || 
            (Memory.claimRoomName == roomName && Memory.needClaim == 1) 
            //|| Game.shard.name === 'shardX' 
            || currentDefenseLevel > 8;

        // Dynamic profit parameters: seek PROFIT_MARGIN normally, or 0% (break-even) when exempt
        const activeProfitMargin = doesNotNeedToBeProfitable ? 0 : PROFIT_MARGIN;
        const activeProfitMultiplier = 1 + activeProfitMargin;

        // Override 1: If profit is not required, aggressively buy energy up to full replacement cost and restrict energy sales
        if (doesNotNeedToBeProfitable && false) {
            maxEnergyBuyPrice  = (energyAvgPrice * 2 * PROFIT_MULTIPLIER);
            minEnergySellPrice = (energyAvgPrice * 2 * PROFIT_MULTIPLIER) * 3;
        }


        // ---------------------------------------------------------
        // 3. TERMINAL INVENTORY ASSESSMENT & COMMERCE EXECUTION
        // ---------------------------------------------------------
        let dealMadeThisTick = false;
        const terminalStore = terminal.store;
        const currentEnergy = terminalStore[RESOURCE_ENERGY] || 0;
        
        // Energy available for transaction transfer fees without breaching the critical survival floor
        const spendableEnergy = Math.max(0, currentEnergy - ENERGY_CRITICAL_THRESHOLD);
        const isEnergyCritical = currentEnergy < ENERGY_CRITICAL_THRESHOLD;
        const localMineralType = room.memory.mineralType;

        // Scan inventory to determine if any non-energy resource exceeds emergency capacity limits
        let isEmergencyOverstock = false;
        for (const resType in terminalStore) {
            if (resType === RESOURCE_ENERGY) continue;
            
            const activeThreshold = (resType === localMineralType) 
                ? LOCAL_MINERAL_OVERSTOCK 
                : TERMINAL_EMERGENCY_OVERSTOCK;
                
            if (terminalStore[resType] > activeThreshold) {
                isEmergencyOverstock = true;
                break;
            }
        }

        // Initialize historical purchase price tracking (Weighted Average Cost Basis) for this room
        if (!Memory.rooms[roomName].costBasis) Memory.rooms[roomName].costBasis = {};
        const costBasis = Memory.rooms[roomName].costBasis;

        // Calculate deficit below desired energy cap (250,000 minus 4,800 per tracked reagent = 178,000 target)
        const energyNeeded = (ENERGY_TARGET_MAX - (REQUIRED_REAGENTS.length * ENERGY_REAGENT_BUFFER)) - currentEnergy;
        
        // Retrieve room energy state (1 = energy surplus/export mode; 0 = standard/deficit mode)
        const currentTerminalState = terminalState.get(roomName);

        // --- PRIORITY 1: Survival Energy Purchase ---
        if (!dealMadeThisTick && energyNeeded > 0 && currentTerminalState !== 1) {
            dealMadeThisTick = this._executeEnergyPurchase(
                roomName, currentEnergy, energyNeeded, maxEnergyBuyPrice, rawSpotEnergy, activeLocalOrders
            );
        }

        // --- PRIORITY 2: Reagent Sales & Overstock Liquidation ---
        if ((!dealMadeThisTick && !isEnergyCritical) || isEmergencyOverstock) {
            dealMadeThisTick = this._executeReagentSales(
                room, roomName, terminalStore, spendableEnergy, energyValue,
                energyAvgPrice, localMineralType, costBasis, activeLocalOrders,
                doesNotNeedToBeProfitable, activeProfitMargin, activeProfitMultiplier
            );
        }

        // --- PRIORITY 3: Lab Reagent Purchasing ---
        if (!dealMadeThisTick && !isEnergyCritical) {
            dealMadeThisTick = this._executeReagentPurchasing(
                room, roomName, spendableEnergy, energyValue, energyAvgPrice, costBasis, activeLocalOrders,
                doesNotNeedToBeProfitable, activeProfitMultiplier
            );
        }

        // --- PRIORITY 4: Premium Energy Sales ---
        if (!dealMadeThisTick && !isEnergyCritical && currentTerminalState === 1 && storageEnergyManagement.get(roomName) == 0) {
            dealMadeThisTick = this._executePremiumEnergySale(
                roomName, spendableEnergy, currentEnergy, energyAvgPrice, maxEnergyBuyPrice, minEnergySellPrice,
                energyBuyOrders, currentTerminalState, activeLocalOrders, activeProfitMultiplier
            );
        }


        // ---------------------------------------------------------
        // 4. EMPIRE FUNNELING LOGIC (ShardX)
        // ---------------------------------------------------------
        if (!dealMadeThisTick && Game.shard.name === 'shardX' && Game.time % EMPIRE_FUNNEL_INTERVAL === 0) {
            this._executeEmpireFunneling(room, roomName, localMineralType);
        }
    },


    // =========================================================
    // PRIVATE HELPER METHODS
    // =========================================================

    _updateGlobalOrderCache: function() {
        const orderCacheTTL = resolutionManagement.getOrderCacheTTL();

        if (!global.cachedOrdersTick || (Game.time - global.cachedOrdersTick) >= orderCacheTTL) {
            const allOrders = Game.market.getAllOrders();

            global.cachedOrdersTick = Game.time;
            global.buyOrders = {};
            global.sellOrders = {};

            for (let i = 0; i < allOrders.length; i++) {
                const order = allOrders[i];
                if (order.amount <= 0) continue;

                if (order.type === ORDER_BUY) {
                    if (!global.buyOrders[order.resourceType]) global.buyOrders[order.resourceType] = [];
                    global.buyOrders[order.resourceType].push(order);
                } else if (order.type === ORDER_SELL) {
                    if (!global.sellOrders[order.resourceType]) global.sellOrders[order.resourceType] = [];
                    global.sellOrders[order.resourceType].push(order);
                }
            }

            for (const res in global.buyOrders) {
                global.buyOrders[res].sort((a, b) => b.price - a.price);
            }
            for (const res in global.sellOrders) {
                global.sellOrders[res].sort((a, b) => a.price - b.price);
            }
        }
    },

    _initializeRoomMemory: function(room) {
        if (!room.memory.mineralType) {
            const localMinerals = room.find(FIND_MINERALS);
            if (localMinerals.length > 0) {
                room.memory.mineralType = localMinerals[0].mineralType;
            }
        }
    },

    _processLocalOrders: function(roomName) {
        const activeLocalOrders = [];
        for (const orderId in Game.market.orders) {
            const order = Game.market.orders[orderId];
            if (order.roomName !== roomName) continue;

            if (order.remainingAmount === 0) {
                Game.market.cancelOrder(orderId);
            } else {
                activeLocalOrders.push(order);
            }
        }
        return activeLocalOrders;
    },

    _calculateAffordableDeal: function(desiredAmount, roomName, targetRoomName, availableEnergy, isEnergyTrade = false) {
        if (desiredAmount <= 0 || availableEnergy <= 0) return { dealAmount: 0, energyCost: 0 };

        let energyCost = Game.market.calcTransactionCost(desiredAmount, roomName, targetRoomName);
        let totalEnergyRequired = isEnergyTrade ? (desiredAmount + energyCost) : energyCost;

        if (availableEnergy >= totalEnergyRequired) {
            return { dealAmount: desiredAmount, energyCost: energyCost };
        }

        let adjustedAmount;
        if (isEnergyTrade) {
            let transferRatio = energyCost / desiredAmount;
            adjustedAmount = Math.floor((availableEnergy / (1 + transferRatio)) * 0.95);
        } else {
            adjustedAmount = Math.floor(desiredAmount * (availableEnergy / energyCost) * 0.95);
        }

        if (adjustedAmount <= 0) return { dealAmount: 0, energyCost: 0 };
        
        return {
            dealAmount: adjustedAmount,
            energyCost: Game.market.calcTransactionCost(adjustedAmount, roomName, targetRoomName)
        };
    },

    /**
     * Priority 1: Attempts to purchase energy immediately from existing sell orders if the effective
     * cost per net energy gained is below `maxBuyPrice` (which is already profit-adjusted or overridden
     * by `doesNotNeedToBeProfitable` in `tick()`).
     */
    _executeEnergyPurchase: function(roomName, currentEnergy, energyNeeded, maxBuyPrice, rawSpotEnergy, activeLocalOrders) {
        const orders = global.sellOrders[RESOURCE_ENERGY] || [];

        for (const order of orders) {
            if (order.price > maxBuyPrice) break;

            let initialDealAmount = Math.min(energyNeeded, order.amount);
            let { dealAmount, energyCost } = this._calculateAffordableDeal(initialDealAmount, roomName, order.roomName, currentEnergy, false);

            if (energyCost >= dealAmount || dealAmount <= 0) continue;

            let netEnergyGained = dealAmount - energyCost;
            let effectivePrice = (order.price * dealAmount) / netEnergyGained;
            if (effectivePrice > maxBuyPrice) continue;

            if (currentEnergy >= energyCost && Game.market.deal(order.id, dealAmount, roomName) === OK) {
                order.amount -= dealAmount;
                return true;
            }
        }

        // Fallback: Create a passive BUY order discounted by (1 + MARKET_FEE) to absorb the 5% fee
        const hasActiveBuyOrder = activeLocalOrders.some(o => o.type === ORDER_BUY && o.resourceType === RESOURCE_ENERGY);
        if (!hasActiveBuyOrder) {
            let feeAdjustedMaxBuy = maxBuyPrice / (1 + MARKET_FEE);
            let competitivePrice = Math.min(rawSpotEnergy, feeAdjustedMaxBuy);
            let fee = (energyNeeded * competitivePrice) * MARKET_FEE;
            
            if (competitivePrice >= 0.001 && Game.market.credits >= fee) {
                Game.market.createOrder({
                    type: ORDER_BUY,
                    resourceType: RESOURCE_ENERGY,
                    price: competitivePrice,
                    totalAmount: energyNeeded,
                    roomName: roomName
                });
            }
        }

        return false;
    },

    /**
     * Priority 4: Sells surplus energy when the room is in export mode (`currentTerminalState === 1`)
     * and room towers do not require energy (`towerState === 0`).
     */
    _executePremiumEnergySale: function(roomName, surplusEnergy, currentEnergy, energyAvgPrice, maxEnergyBuyPrice, minEnergySellPrice, buyOrders, currentTerminalState, activeLocalOrders, activeProfitMultiplier) {
        if (currentTerminalState !== 1 || Memory.atWar == 1) return false;

        if (towerState.get(roomName) === 0) {
            const energyCV = marketData.getCoefficientOfVariation(RESOURCE_ENERGY) || 0;
            const energySellRate = minEnergySellPrice / (energyAvgPrice || 1);
            const premiumMarkup = 1 * activeProfitMultiplier; // CHANGED THIS FROM 1.5 *activePrrofitMultiplier on 1.11.26
            
            const insanelyHighPremium = Math.min( //CHANGED THIS TO MINIMUM ON 1.11.26
                energySellRate * marketData.get(RESOURCE_BATTERY) / 10,
                minEnergySellPrice,
                premiumMarkup * maxEnergyBuyPrice,
                ((premiumMarkup * energyAvgPrice) + (energyCV * energyAvgPrice)) / 2
            );

            if (buyOrders.length > 0 && buyOrders[0].price >= insanelyHighPremium) {
                for (const order of buyOrders) {
                    if (order.price < insanelyHighPremium) break;

                    let initialDealAmount = Math.min(surplusEnergy, order.amount);
                    let { dealAmount, energyCost } = this._calculateAffordableDeal(initialDealAmount, roomName, order.roomName, surplusEnergy, true);

                    if (dealAmount > 0 && currentEnergy >= (dealAmount + energyCost) && Game.market.deal(order.id, dealAmount, roomName) === OK) {
                        order.amount -= dealAmount;
                        return true;
                    }
                }
            }

            // Fallback: Post a passive SELL order grossed up by (1 - MARKET_FEE) to cover the 5% fee
            const hasActiveSellOrder = activeLocalOrders.some(o => o.type === ORDER_SELL && o.resourceType === RESOURCE_ENERGY);
            if (!hasActiveSellOrder) {
                const activeSellOrders = global.sellOrders[RESOURCE_ENERGY] || [];
                let lowestCompetitor = activeSellOrders.length > 0 ? activeSellOrders[0].price : energyAvgPrice * 2;
                let feeAdjustedFloor = insanelyHighPremium / (1 - MARKET_FEE);
                let competitivePrice = Math.max(lowestCompetitor - 0.001, feeAdjustedFloor);
                let fee = (surplusEnergy * competitivePrice) * MARKET_FEE;

                if (Game.market.credits >= fee) {
                    Game.market.createOrder({
                        type: ORDER_SELL,
                        resourceType: RESOURCE_ENERGY,
                        price: competitivePrice,
                        totalAmount: surplusEnergy,
                        roomName: roomName
                    });
                }
            }
        }
        return false;
    },

    /**
     * Priority 3: Iterates through `REQUIRED_REAGENTS` to maintain lab/factory stockpiles.
     * When `doesNotNeedToBeProfitable` is true, bypasses the profit discount and buys up to
     * `resAvgPrice` (nominal) / `resAvgPrice + energyAvgPrice` (effective after transport energy).
     */
    _executeReagentPurchasing: function(room, roomName, spendableEnergy, energyValue, energyAvgPrice, costBasis, activeLocalOrders, doesNotNeedToBeProfitable, activeProfitMultiplier) {
        const terminalStore = room.terminal.store;

        for (const res of REQUIRED_REAGENTS) {
            const currentAmount = terminalStore[res] || 0;
            const activeSellOrders = global.sellOrders[res] || [];
            const activeBuyOrders = global.buyOrders[res] || [];

            let resAvgPrice = marketData.get(res);
            if (!resAvgPrice || resAvgPrice === 0) {
                resAvgPrice = activeSellOrders.length > 0 ? activeSellOrders[0].price : energyValue;
            }

            // When profit-seeking: use MarketData's profit-discounted buyPrice (or dynamic fallback).
            // When doesNotNeedToBeProfitable: allow buying at full EMA (resAvgPrice) without requiring a discount.
            const maxBuyPrice = doesNotNeedToBeProfitable
                ? resAvgPrice
                : (marketData.getBuyPrice(res) || (resAvgPrice / (2 * activeProfitMultiplier)));

            // Effective ceiling including inbound transfer energy (capped at 1 * P_E under accepted cost limits):
            // - Profit-seeking Standard Regime: maxBuyPrice already accounts for inbound energy and margin.
            // - Profit-seeking Low-Value Regime OR doesNotNeedToBeProfitable: allow nominal price up to maxBuyPrice
            //   plus up to 1 * energyAvgPrice for transport energy.
            const effectiveBuyCeiling = (doesNotNeedToBeProfitable || energyAvgPrice > resAvgPrice)
                ? (maxBuyPrice + energyAvgPrice)
                : maxBuyPrice;

            const lowestAvailableSellPrice = activeSellOrders.length > 0 ? activeSellOrders[0].price : resAvgPrice;
            const highestAvailableBuyPrice = activeBuyOrders.length > 0 ? activeBuyOrders[0].price : 0;

            let targetAmount = REAGENT_TARGET_BASE;
            if (lowestAvailableSellPrice <= maxBuyPrice / 2)        targetAmount = REAGENT_TARGET_HIGH;
            else if (lowestAvailableSellPrice <= maxBuyPrice / 1.5) targetAmount = REAGENT_TARGET_MID;
            else if (highestAvailableBuyPrice >= maxBuyPrice * 2)   targetAmount = REAGENT_TARGET_LOW;

            if (currentAmount < targetAmount) {
                let amountNeeded = targetAmount - currentAmount;

                for (const order of activeSellOrders) {
                    if (order.price > maxBuyPrice) break;

                    let initialDealAmount = Math.min(amountNeeded, order.amount);
                    let { dealAmount, energyCost } = this._calculateAffordableDeal(initialDealAmount, roomName, order.roomName, spendableEnergy, false);

                    if (dealAmount <= 0) continue;

                    let energyValueCredits = energyCost * energyValue;
                    let totalCostCredits = (dealAmount * order.price) + energyValueCredits;
                    let effectivePrice = totalCostCredits / dealAmount;

                    if (effectivePrice > effectiveBuyCeiling) continue;

                    if (spendableEnergy >= energyCost && Game.market.deal(order.id, dealAmount, roomName) === OK) {
                        order.amount -= dealAmount;
                        
                        let currentBasis = costBasis[res] || resAvgPrice;
                        let totalCurrentValue = currentAmount * currentBasis;
                        costBasis[res] = (totalCurrentValue + totalCostCredits) / (currentAmount + dealAmount);
                        return true;
                    }
                }

                // Fallback: Place a passive BUY order discounted by (1 + MARKET_FEE) to absorb the 5% fee
                const hasActiveBuyOrder = activeLocalOrders.some(o => o.type === ORDER_BUY && o.resourceType === res);
                if (!hasActiveBuyOrder) {
                    let feeAdjustedMaxBuy = maxBuyPrice / (1 + MARKET_FEE);
                    let competitivePrice = Math.min(lowestAvailableSellPrice, feeAdjustedMaxBuy);
                    let fee = (amountNeeded * competitivePrice) * MARKET_FEE;
                    
                    if (competitivePrice >= 0.001 && Game.market.credits >= fee) {
                        Game.market.createOrder({
                            type: ORDER_BUY,
                            resourceType: res,
                            price: competitivePrice,
                            totalAmount: amountNeeded,
                            roomName: roomName
                        });
                    }
                }
            }
        }
        return false;
    },

    /**
     * Priority 2: Scans terminal inventory for non-energy resources exceeding reserve thresholds.
     * Scales minimum sell floors and deal revenue checks by `activeProfitMultiplier` (1 + PROFIT_MARGIN
     * normally, or 1.0 break-even when `doesNotNeedToBeProfitable` is true).
     */
    _executeReagentSales: function(room, roomName, terminalStore, spendableEnergy, energyValue, energyAvgPrice, localMineralType, costBasis, activeLocalOrders, doesNotNeedToBeProfitable, activeProfitMargin, activeProfitMultiplier) {
        for (const resourceType in terminalStore) {
            if (resourceType === RESOURCE_ENERGY || terminalStore[resourceType] <= 0) continue;

            let amountToSell = Math.floor(terminalStore[resourceType]);

            if (REQUIRED_REAGENTS_SET.has(resourceType)) amountToSell -= REAGENT_TARGET_BASE;
            if (resourceType === localMineralType)       amountToSell -= MINERAL_RESERVE_MINIMUM;

            if (amountToSell <= 0) continue;

            const activeSellOrders = global.sellOrders[resourceType] || [];
            const activeBuyOrders = global.buyOrders[resourceType] || [];

            let resAvgPrice = marketData.get(resourceType);
            if (!resAvgPrice || resAvgPrice === 0) {
                resAvgPrice = activeSellOrders.length > 0 ? activeSellOrders[0].price : 15.0;
            }

            // =====================================================
            // MODE A: EMERGENCY OVERSTOCK DUMP LOGIC
            // =====================================================
            const activeOverstockThreshold = (resourceType === localMineralType)
                ? LOCAL_MINERAL_OVERSTOCK
                : TERMINAL_EMERGENCY_OVERSTOCK;

            if (terminalStore[resourceType] > activeOverstockThreshold) {
                if (room.terminal.cooldown > 0) return true;

                for (const order of activeBuyOrders) {
                    if (order.price <= 0) break;

                    let initialDealAmount = Math.min(amountToSell, order.amount);
                    let { dealAmount, energyCost } = this._calculateAffordableDeal(initialDealAmount, roomName, order.roomName, spendableEnergy, false);

                    if (dealAmount <= 0) continue;

                    let revenue = dealAmount * order.price;
                    let costEquivalent = energyCost * energyValue;
                    if (revenue <= costEquivalent) continue;

                    if (spendableEnergy >= energyCost && Game.market.deal(order.id, dealAmount, roomName) === OK) {
                        order.amount -= dealAmount;
                        return true;
                    }
                }

                const myActiveOrders = activeLocalOrders.filter(o => o.type === ORDER_SELL && o.resourceType === resourceType);
                let dumpPrice = resAvgPrice * 0.33;

                if (myActiveOrders.length === 0) {
                    let fee = (amountToSell * dumpPrice) * MARKET_FEE;
                    if (Game.market.credits >= fee) {
                        Game.market.createOrder({
                            type: ORDER_SELL,
                            resourceType: resourceType,
                            price: dumpPrice,
                            totalAmount: amountToSell,
                            roomName: roomName
                        });
                    }
                } else if (myActiveOrders[0].price > dumpPrice * 1.15) {
                    Game.market.cancelOrder(myActiveOrders[0].id);
                }
                continue;
            }

            // =====================================================
            // MODE B: STANDARD PROFITABLE SELL LOGIC
            // =====================================================
            let coefficient = marketData.getCoefficientOfVariation(resourceType) || 0;
            let currentBasis = costBasis[resourceType] || resAvgPrice;
            
            // SAFEGUARD 3A: Linearly combine historical costBasis with worst-case outbound energy (1 * P_E)
            // and the active profit margin:
            // - Low-value regime: covers currentBasis + 1*P_E outbound energy + activeProfitMultiplier*P_E profit
            //   (or simply currentBasis + 1*P_E outbound energy if doesNotNeedToBeProfitable is true).
            // - Standard regime: covers (currentBasis + 1*P_E) * activeProfitMultiplier.
            let basisFloor = (energyAvgPrice > resAvgPrice)
                ? (currentBasis + ((doesNotNeedToBeProfitable ? 1 : (1 + activeProfitMultiplier)) * energyAvgPrice))
                : ((currentBasis + energyAvgPrice) * activeProfitMultiplier);

            let volatilityScalar = 1 + (coefficient * activeProfitMargin);
            
            // When doesNotNeedToBeProfitable is true, do not enforce MarketData's profit-inflated sellPrice floor;
            // only require covering the break-even basisFloor and energyAvgPrice.
            let marketSellFloor = doesNotNeedToBeProfitable ? 0 : marketData.getSellPrice(resourceType);
            let minSellPrice = Math.max(
                marketSellFloor, 
                basisFloor * volatilityScalar, 
                energyAvgPrice
            );

            for (const order of activeBuyOrders) {
                if (order.price < minSellPrice) break;
                
                if (terminalStore[resourceType] > 20000 && order.amount < 100) continue;

                let initialDealAmount = Math.min(amountToSell, order.amount);
                let { dealAmount, energyCost } = this._calculateAffordableDeal(initialDealAmount, roomName, order.roomName, spendableEnergy, false);

                if (dealAmount <= 0) continue;

                // SAFEGUARD 3B: Verify gross deal revenue covers costBasis + actual outbound energy * activeProfitMultiplier
                let revenue = dealAmount * order.price;
                let totalDealCost = (dealAmount * currentBasis) + (energyCost * energyValue);
                if (revenue < totalDealCost * activeProfitMultiplier) continue;

                if (spendableEnergy >= energyCost && Game.market.deal(order.id, dealAmount, roomName) === OK) {
                    order.amount -= dealAmount;
                    return true;
                }
            }

            // Fallback: Post a passive SELL order undercut by 0.001 credits below the lowest competitor
            const hasActiveSellOrder = activeLocalOrders.some(o => o.type === ORDER_SELL && o.resourceType === resourceType);
            if (!hasActiveSellOrder) {
                let lowestCompetitor = activeSellOrders.length > 0 ? activeSellOrders[0].price : currentBasis * 1.5;
                
                // SAFEGUARD 2D: Buyer pays transfer energy on passive orders, so we cover currentBasis + active profit margin,
                // grossed up by (1 - MARKET_FEE) to absorb Screeps' 5% order creation fee.
                let passiveProfitFloor = (energyAvgPrice > resAvgPrice)
                    ? ((currentBasis + (doesNotNeedToBeProfitable ? 0 : (activeProfitMultiplier * energyAvgPrice))) / (1 - MARKET_FEE))
                    : ((currentBasis * activeProfitMultiplier) / (1 - MARKET_FEE));
                let feeAdjustedMinSell = Math.max(minSellPrice, passiveProfitFloor);
                let competitivePrice = Math.max(lowestCompetitor - 0.001, feeAdjustedMinSell);
                let fee = (amountToSell * competitivePrice) * MARKET_FEE;

                if (Game.market.credits >= fee) {
                    Game.market.createOrder({
                        type: ORDER_SELL,
                        resourceType: resourceType,
                        price: competitivePrice,
                        totalAmount: amountToSell,
                        roomName: roomName
                    });
                }
            }
        }
        return false;
    },

    _executeEmpireFunneling: function(room, roomName, localMineralType) {
        if (localMineralType && EMPIRE_FUNNEL_AMOUNT > 0) {
            const cost = Game.market.calcTransactionCost(EMPIRE_FUNNEL_AMOUNT, roomName, EMPIRE_FUNNEL_TARGET);
            const totalEnergyNeeded = cost + EMPIRE_FUNNEL_ENERGY_RESERVE;

            if (
                room.terminal.store[localMineralType] >= EMPIRE_FUNNEL_AMOUNT &&
                room.terminal.store[RESOURCE_ENERGY] >= totalEnergyNeeded
            ) {
                if (room.terminal.send(localMineralType, EMPIRE_FUNNEL_AMOUNT, EMPIRE_FUNNEL_TARGET) === OK) {
                    const logMsg = `[Terminal] Funneled ${EMPIRE_FUNNEL_AMOUNT} ${localMineralType}. Fee: ${cost} energy.`;
                    console.log(logMsg);
                    Game.notify(logMsg);
                }
            } else {
                Memory.rooms[roomName].terminalNeedsEnergy = 1;
            }
        }
    }
};