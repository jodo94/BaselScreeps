/**
 * ==============================================================================
 * MODULE: Treasury.TraderLedger
 * ==============================================================================
 * Objective: Aggregates and ranks market transaction volumes per user and per shard.
 * Features TWO independent ledgers:
 *   1. Rolling Ledger: Built to reset every 4 Eras for short-term analysis.
 *   2. Permanent Ledger: Tracks all-time macroeconomic history.
 * ==============================================================================
 */

module.exports = {
    /**
     * Unified single-pass processor. Ingests native market transaction buffers
     * and updates both the rolling and permanent ledgers simultaneously in O(N) time.
     */
    update: function() {
        if (!Memory.traderLedger) Memory.traderLedger = { lastUpdateTick: 0, shards: {} };
        if (!Memory.traderLedgerPerma) Memory.traderLedgerPerma = { lastUpdateTick: 0, shards: {} };
        
        const shardName = Game.shard.name;
        if (!Memory.traderLedger.shards[shardName]) Memory.traderLedger.shards[shardName] = {};
        if (!Memory.traderLedgerPerma.shards[shardName]) Memory.traderLedgerPerma.shards[shardName] = {};

        const mySpawn = Object.values(Game.spawns)[0];
        const myUsername = mySpawn ? mySpawn.owner.username : null;
        if (!myUsername) return;

        const allTransactions = [...Game.market.incomingTransactions, ...Game.market.outgoingTransactions];
        
        const rollingLedger = Memory.traderLedger.shards[shardName];
        const permaLedger = Memory.traderLedgerPerma.shards[shardName];
        
        const rollingLastTick = Memory.traderLedger.lastUpdateTick;
        const permaLastTick = Memory.traderLedgerPerma.lastUpdateTick;
        
        let newRollingTick = rollingLastTick;
        let newPermaTick = permaLastTick;

        for (const tx of allTransactions) {
            if (!tx.order || !tx.order.price) continue;

            const senderName = tx.sender ? tx.sender.username : 'NPC';
            const recipientName = tx.recipient ? tx.recipient.username : 'NPC';
            const partner = (senderName === myUsername) ? recipientName : senderName;
            const tradeVolume = tx.amount * tx.order.price;

            // 1. Ingest into Rolling Ledger
            if (tx.time > rollingLastTick) {
                if (!rollingLedger[partner]) rollingLedger[partner] = 0;
                rollingLedger[partner] += tradeVolume;
                if (tx.time > newRollingTick) newRollingTick = tx.time;
            }
            
            // 2. Ingest into Permanent Ledger
            if (tx.time > permaLastTick) {
                if (!permaLedger[partner]) permaLedger[partner] = 0;
                permaLedger[partner] += tradeVolume;
                if (tx.time > newPermaTick) newPermaTick = tx.time;
            }
        }
        
        Memory.traderLedger.lastUpdateTick = newRollingTick;
        Memory.traderLedgerPerma.lastUpdateTick = newPermaTick;
     
    },

    // ==========================================================================
    // --- ROLLING LEDGER METHODS (4-Era Cycle) ---
    // ==========================================================================
    report: function() {
        if (!Memory.traderLedger || !Memory.traderLedger.shards) {
            console.log("🏦 [Trader Ledger] No rolling data collected yet.");
            return;
        }

        console.log(`\n🏦 === 4-ERA COUNTERPARTY RANKINGS ===`);
        for (const shard in Memory.traderLedger.shards) {
            const ledger = Memory.traderLedger.shards[shard];
            const sortedPartners = Object.keys(ledger)
                .map(partner => ({ name: partner, volume: ledger[partner] }))
                .sort((a, b) => b.volume - a.volume);

            console.log(`\n🌐 [${shard}] Top Trading Partners by Fiat Volume:`);
            if (sortedPartners.length === 0) {
                console.log(`  - No market data recorded yet.`);
                continue;
            }
            sortedPartners.forEach((partner, index) => {
                console.log(`  ${index + 1}. ${partner.name.padEnd(15)} | ${partner.volume.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} credits`);
            });
        }
        console.log(`==============================================\n`);
    },

    reset: function() {
        if (Memory.traderLedger) delete Memory.traderLedger;
        console.log(`🏦 [Trader Ledger] Purging 4-Era volume data and establishing a new baseline...`);
        this.update();
    },

    archive: function() {
        if (!Memory.traderLedgerArchive) Memory.traderLedgerArchive = [];
        if (!Memory.traderLedger || !Memory.traderLedger.shards) return;

        const ledgerSnapshot = JSON.parse(JSON.stringify(Memory.traderLedger.shards));
        Memory.traderLedgerArchive.push({
            era: Memory.Era || 0,
            tick: Game.time,
            ledgerData: ledgerSnapshot
        });
        console.log(`🏦 [Trader Ledger] Archived rolling ledger. Archive length: ${Memory.traderLedgerArchive.length}`);
    },

    exportArchive: function() {
        if (!Memory.traderLedgerArchive || Memory.traderLedgerArchive.length === 0) {
            console.log("🏦 [Trader Ledger] Export failed: Rolling archive is empty.");
            return null;
        }
        const exportData = JSON.stringify(Memory.traderLedgerArchive);
        
        console.log(`\n🏦 === TRADER LEDGER ROLLING ARCHIVE EXPORT ===\n${exportData}\n==============================================\n`);
        return exportData;
    },

    // ==========================================================================
    // --- PERMANENT LEDGER METHODS (All-Time History) ---
    // ==========================================================================
    reportPerma: function() {
        if (!Memory.traderLedgerPerma || !Memory.traderLedgerPerma.shards) {
            console.log("🏦 [Trader Ledger Perma] No all-time data collected yet.");
            return;
        }

        console.log(`\n🏦 === ALL-TIME MACROECONOMIC COUNTERPARTY RANKINGS ===`);
        for (const shard in Memory.traderLedgerPerma.shards) {
            const ledger = Memory.traderLedgerPerma.shards[shard];
            const sortedPartners = Object.keys(ledger)
                .map(partner => ({ name: partner, volume: ledger[partner] }))
                .sort((a, b) => b.volume - a.volume);

            console.log(`\n🌐 [${shard}] All-Time Top Trading Partners by Fiat Volume:`);
            if (sortedPartners.length === 0) {
                console.log(`  - No market data recorded yet.`);
                continue;
            }
            sortedPartners.forEach((partner, index) => {
                console.log(`  ${index + 1}. ${partner.name.padEnd(15)} | ${partner.volume.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} credits`);
            });
        }
        console.log(`==============================================\n`);
    },

    resetPerma: function() {
        if (Memory.traderLedgerPerma) delete Memory.traderLedgerPerma;
        console.log(`🏦 [Trader Ledger Perma] DANGER: Purging ALL-TIME volume data and establishing a new baseline...`);
        this.update();
    },

    archivePerma: function() {
        if (!Memory.traderLedgerPermaArchive) Memory.traderLedgerPermaArchive = [];
        if (!Memory.traderLedgerPerma || !Memory.traderLedgerPerma.shards) return;

        const permaSnapshot = JSON.parse(JSON.stringify(Memory.traderLedgerPerma.shards));
        Memory.traderLedgerPermaArchive.push({
            era: Memory.Era || 0,
            tick: Game.time,
            ledgerData: permaSnapshot
        });
        console.log(`🏦 [Trader Ledger Perma] Archived permanent ledger. Archive length: ${Memory.traderLedgerPermaArchive.length}`);
    },

    exportArchivePerma: function() {
        if (!Memory.traderLedgerPermaArchive || Memory.traderLedgerPermaArchive.length === 0) {
            console.log("🏦 [Trader Ledger Perma] Export failed: Permanent archive is empty.");
            return null;
        }
        const exportData = JSON.stringify(Memory.traderLedgerPermaArchive);
        
        console.log(`\n🏦 === TRADER LEDGER PERMANENT ARCHIVE EXPORT ===\n${exportData}\n================================================\n`);
        return exportData;
    },
    
    /**
     * ==============================================================================
     * MACROECONOMIC BALANCE OF PAYMENTS (setTradeBalance)
     * Tracks the exact flow of fiat currency (credits) between your empire and 
     * specific counterparties. 
     * - Exports (Resources Sent) = Credits Received
     * - Imports (Resources Received) = Credits Given
     * ==============================================================================
     */
    setTradeBalance: function() {
        if (!Memory.tradeBalance) Memory.tradeBalance = { lastUpdateTick: 0, partners: {} };

        const mySpawn = Object.values(Game.spawns)[0];
        const myUsername = mySpawn ? mySpawn.owner.username : null;
        if (!myUsername) return;

        const allTransactions = [...Game.market.incomingTransactions, ...Game.market.outgoingTransactions];
        const ledger = Memory.tradeBalance.partners;
        let lastTick = Memory.tradeBalance.lastUpdateTick;
        let newTick = lastTick;

        for (const tx of allTransactions) {
            if (!tx.order || !tx.order.price) continue;
            if (tx.time <= lastTick) continue; // Only process new transactions

            const senderName = tx.sender ? tx.sender.username : 'NPC';
            const recipientName = tx.recipient ? tx.recipient.username : 'NPC';
            const partner = (senderName === myUsername) ? recipientName : senderName;
            
            const tradeValue = tx.amount * tx.order.price;

            if (!ledger[partner]) {
                ledger[partner] = { volume: 0, exportCredits: 0, importCredits: 0, net: 0 };
            }

            // Aggregate total trade volume (Absolute Value)
            ledger[partner].volume += tradeValue;

            // If you sent resources, you Exported and Received credits
            if (senderName === myUsername) {
                ledger[partner].exportCredits += tradeValue;
                ledger[partner].net += tradeValue;
            } 
            // If you received resources, you Imported and Gave credits
            else {
                ledger[partner].importCredits += tradeValue;
                ledger[partner].net -= tradeValue;
            }

            if (tx.time > newTick) newTick = tx.time;
        }

        Memory.tradeBalance.lastUpdateTick = newTick;
    },

    /**
     * Prints a formatted ledger of your all-time trade balance, sorting counterparties
     * by total volume and calculating the aggregate empire totals at the bottom.
     */
 getTradeBalance: function() {
        if (!Memory.tradeBalance || !Memory.tradeBalance.partners) {
            console.log("🏦 [Trade Balance] No trade balance data collected yet.");
            return;
        }

        const ledger = Memory.tradeBalance.partners;
        const partners = Object.keys(ledger).map(name => ({ name: name, ...ledger[name] }));
        
        // Sort by total fiat volume descending
        partners.sort((a, b) => b.volume - a.volume);

        // Separate the top 15 entities from the remainder
        const topPartners = partners.slice(0, 15);
        const otherPartners = partners.slice(15);

        // Aggregate the remainder into a single "Other" entity, if applicable
        if (otherPartners.length > 0) {
            const otherAggregate = otherPartners.reduce((acc, curr) => {
                acc.volume += curr.volume;
                acc.exportCredits += curr.exportCredits;
                acc.importCredits += curr.importCredits;
                acc.net += curr.net;
                return acc;
            }, { name: "Other", volume: 0, exportCredits: 0, importCredits: 0, net: 0 });
            
            topPartners.push(otherAggregate);
        }

        let totalVolume = 0;
        let totalExports = 0;
        let totalImports = 0;
        let totalNet = 0;

        console.log(`\n🏦 === MACROECONOMIC TRADE BALANCE LEDGER ===`);
        console.log(`${"PARTNER".padEnd(15)} | ${"TOTAL VOLUME".padStart(14)} | ${"CREDITS RECV (EXP)".padStart(20)} | ${"CREDITS GIVEN (IMP)".padStart(20)} | ${"NET BALANCE".padStart(17)}`);
        console.log("-".repeat(98));

        topPartners.forEach(p => {
            totalVolume += p.volume;
            totalExports += p.exportCredits;
            totalImports += p.importCredits;
            totalNet += p.net;

            const netIcon = p.net >= 0 ? '🟢' : '🔴';

            // Icons are placed outside the padStart string to guarantee perfect vertical alignment
            console.log(`${p.name.padEnd(15)} | ${p.volume.toFixed(2).padStart(14)} | 🟢 ${p.exportCredits.toFixed(2).padStart(16)} | 🔴 ${p.importCredits.toFixed(2).padStart(16)} | ${netIcon} ${p.net.toFixed(2).padStart(13)}`);
        });

        console.log("-".repeat(98));
        
        // Final aggregate row now reflects the sum of the top 15 and the "Other" category
        const totNetIcon = totalNet >= 0 ? '🟢' : '🔴';
        console.log(`${"TOTALS".padEnd(15)} | ${totalVolume.toFixed(2).padStart(14)} | 🟢 ${totalExports.toFixed(2).padStart(16)} | 🔴 ${totalImports.toFixed(2).padStart(16)} | ${totNetIcon} ${totalNet.toFixed(2).padStart(13)}`);
        console.log(`==================================================================================================\n`);
    },
    /**
     * Purges the entire trade balance history and resets the macroeconomic baseline.
     */
    resetTradeBalance: function() {
        if (Memory.tradeBalance) {
            delete Memory.tradeBalance;
            console.log("🏦 [Trade Balance] Purging macroeconomic trade history and establishing a new baseline...");
        }
        this.setTradeBalance(); // Instantly rebuilds the data structure on the current tick
    },

    /**
     * Captures a point-in-time snapshot of your macroeconomic balance of payments.
     */
    archiveTradeBalance: function() {
        if (!Memory.tradeBalanceArchive) Memory.tradeBalanceArchive = [];
        if (!Memory.tradeBalance || !Memory.tradeBalance.partners) return;

        const balanceSnapshot = JSON.parse(JSON.stringify(Memory.tradeBalance.partners));
        Memory.tradeBalanceArchive.push({
            era: Memory.Era || 0,
            tick: Game.time,
            ledgerData: balanceSnapshot
        });
        console.log(`🏦 [Trade Balance] Archived balance of payments. Archive length: ${Memory.tradeBalanceArchive.length}`);
    },

    /**
     * Serializes the historical trade balance archive for external storage or analysis.
     */
    exportTradeBalanceArchive: function() {
        if (!Memory.tradeBalanceArchive || Memory.tradeBalanceArchive.length === 0) {
            console.log("🏦 [Trade Balance] Export failed: Trade balance archive is empty.");
            return null;
        }
        const exportData = JSON.stringify(Memory.tradeBalanceArchive);
        
        console.log(`\n🏦 === MACROECONOMIC TRADE BALANCE ARCHIVE EXPORT ===\n${exportData}\n=====================================================\n`);
        return exportData;
    },
    /**
     * ==============================================================================
     * PERMANENT MACROECONOMIC BALANCE OF PAYMENTS (setTradeBalancePerma)
     * Tracks the exact flow of fiat currency (credits) between your empire and 
     * specific counterparties for ALL-TIME history.
     * ==============================================================================
     */
    setTradeBalancePerma: function() {
        if (!Memory.tradeBalancePerma) Memory.tradeBalancePerma = { lastUpdateTick: 0, partners: {} };

        const mySpawn = Object.values(Game.spawns)[0];
        const myUsername = mySpawn ? mySpawn.owner.username : null;
        if (!myUsername) return;

        const allTransactions = [...Game.market.incomingTransactions, ...Game.market.outgoingTransactions];
        const ledger = Memory.tradeBalancePerma.partners;
        let lastTick = Memory.tradeBalancePerma.lastUpdateTick;
        let newTick = lastTick;

        for (const tx of allTransactions) {
            if (!tx.order || !tx.order.price) continue;
            if (tx.time <= lastTick) continue; // Only process new transactions

            const senderName = tx.sender ? tx.sender.username : 'NPC';
            const recipientName = tx.recipient ? tx.recipient.username : 'NPC';
            const partner = (senderName === myUsername) ? recipientName : senderName;
            
            const tradeValue = tx.amount * tx.order.price;

            if (!ledger[partner]) {
                ledger[partner] = { volume: 0, exportCredits: 0, importCredits: 0, net: 0 };
            }

            // Aggregate total trade volume (Absolute Value)
            ledger[partner].volume += tradeValue;

            // If you sent resources, you Exported and Received credits
            if (senderName === myUsername) {
                ledger[partner].exportCredits += tradeValue;
                ledger[partner].net += tradeValue;
            } 
            // If you received resources, you Imported and Gave credits
            else {
                ledger[partner].importCredits += tradeValue;
                ledger[partner].net -= tradeValue;
            }

            if (tx.time > newTick) newTick = tx.time;
        }

        Memory.tradeBalancePerma.lastUpdateTick = newTick;
    },

    /**
     * Prints a formatted ledger of your all-time permanent trade balance.
     */
    reportTradeBalancePerma: function() {
        if (!Memory.tradeBalancePerma || !Memory.tradeBalancePerma.partners) {
            console.log("🏦 [Trade Balance Perma] No permanent trade balance data collected yet.");
            return;
        }

        const ledger = Memory.tradeBalancePerma.partners;
        const partners = Object.keys(ledger).map(name => ({ name: name, ...ledger[name] }));
        
        // Sort by total fiat volume descending
        partners.sort((a, b) => b.volume - a.volume);

        let totalVolume = 0;
        let totalExports = 0;
        let totalImports = 0;
        let totalNet = 0;

        console.log(`\n🏦 === ALL-TIME MACROECONOMIC TRADE BALANCE LEDGER ===`);
        console.log(`${"PARTNER".padEnd(15)} | ${"TOTAL VOLUME".padStart(14)} | ${"CREDITS RECV (EXP)".padStart(18)} | ${"CREDITS GIVEN (IMP)".padStart(19)} | ${"NET BALANCE".padStart(15)}`);
        console.log("-".repeat(90));

        partners.forEach(p => {
            totalVolume += p.volume;
            totalExports += p.exportCredits;
            totalImports += p.importCredits;
            totalNet += p.net;

            console.log(`${p.name.padEnd(15)} | ${p.volume.toFixed(2).padStart(14)} | ${p.exportCredits.toFixed(2).padStart(18)} | ${p.importCredits.toFixed(2).padStart(19)} | ${p.net.toFixed(2).padStart(15)}`);
        });

        console.log("-".repeat(90));
        
        // Final aggregate row
        console.log(`${"TOTALS".padEnd(15)} | ${totalVolume.toFixed(2).padStart(14)} | ${totalExports.toFixed(2).padStart(18)} | ${totalImports.toFixed(2).padStart(19)} | ${totalNet.toFixed(2).padStart(15)}`);
        console.log(`==========================================================================================\n`);
    },

    /**
     * Purges the entire permanent trade balance history and resets the baseline.
     */
    resetTradeBalancePerma: function() {
        if (Memory.tradeBalancePerma) {
            delete Memory.tradeBalancePerma;
            console.log("🏦 [Trade Balance Perma] DANGER: Purging ALL-TIME macroeconomic trade history and establishing a new baseline...");
        }
        this.setTradeBalancePerma(); 
    },

    /**
     * Captures a point-in-time snapshot of your all-time balance of payments.
     */
    archiveTradeBalancePerma: function() {
        if (!Memory.tradeBalancePermaArchive) Memory.tradeBalancePermaArchive = [];
        if (!Memory.tradeBalancePerma || !Memory.tradeBalancePerma.partners) return;

        const balanceSnapshot = JSON.parse(JSON.stringify(Memory.tradeBalancePerma.partners));
        Memory.tradeBalancePermaArchive.push({
            era: Memory.Era || 0,
            tick: Game.time,
            ledgerData: balanceSnapshot
        });
        console.log(`🏦 [Trade Balance Perma] Archived permanent balance of payments. Archive length: ${Memory.tradeBalancePermaArchive.length}`);
    },

    /**
     * Serializes the historical permanent trade balance archive for external storage or analysis.
     */
    exportTradeBalanceArchivePerma: function() {
        if (!Memory.tradeBalancePermaArchive || Memory.tradeBalancePermaArchive.length === 0) {
            console.log("🏦 [Trade Balance Perma] Export failed: Permanent trade balance archive is empty.");
            return null;
        }
        const exportData = JSON.stringify(Memory.tradeBalancePermaArchive);
        
        console.log(`\n🏦 === MACROECONOMIC TRADE BALANCE PERMANENT ARCHIVE EXPORT ===\n${exportData}\n===============================================================\n`);
        return exportData;
    },
    /**
     * ==============================================================================
     * TOTAL SYSTEM OVERRIDE
     * ==============================================================================
     */
    resetAll: function() {
        console.log("\n⚠️ [Trader Ledger] INITIATING TOTAL MACROECONOMIC PURGE...");
        
        // 1. Purge Transaction Volume Ledgers
        this.reset();
        this.resetPerma();
        
        // 2. Purge Balance of Payments Ledgers
        this.resetTradeBalance();
        this.resetTradeBalancePerma();
        
        console.log("🏦 [Trader Ledger] All ledgers wiped. A new financial epoch begins.\n");
    },
    updateAll: function() {
        this.update();                 // Updates Rolling & Permanent Transaction Volumes
        this.setTradeBalance();        // Updates 4-Era Balance of Payments
        this.setTradeBalancePerma();   // Updates All-Time Balance of Payments
    },
  /**
     * ==============================================================================
     * MACROECONOMIC VELOCITY (getAvgNumofTPE)
     * Calculates the average number of Trades Per Epoch (3,600 ticks) by analyzing 
     * the time delta across the 100 most recent API market transactions.
     * ==============================================================================
     */
    tradesPerEpoch: function() {
        // 1. Gather all available historical transactions
        const allTransactions = [...Game.market.incomingTransactions, ...Game.market.outgoingTransactions];
        
        if (allTransactions.length < 2) {
            console.log("🏦 [Trader Ledger] Insufficient market history to calculate velocity.");
            return 0;
        }

        // 2. Sort descending (newest first)
        allTransactions.sort((a, b) => b.time - a.time);

        // 3. Isolate the most recent 100 trades (or the maximum available if under 100)
        const recentTrades = allTransactions.slice(0, 100);

        // 4. Calculate the time window
        const newestTick = recentTrades[0].time;
        const oldestTick = recentTrades[recentTrades.length - 1].time;
        
        // Prevent division by zero if multiple trades happen on the exact same tick
        const ticksElapsed = Math.max(1, newestTick - oldestTick); 
        const tradeCount = recentTrades.length;

        // 5. Scale the trades per tick up to a full 3,600-tick Epoch[cite: 25]
        const tradesPerEpoch = (tradeCount / ticksElapsed) * 3600;

        console.log(`\n🏦 === MACROECONOMIC TRADE VELOCITY (LAST 100 TRADES) ===`);
        console.log(`   Trades Analyzed:     ${tradeCount}`);
        console.log(`   Ticks Window:        ${ticksElapsed} (Tick ${oldestTick} to ${newestTick})`);
        console.log(`   Avg Trades / Epoch:  ${tradesPerEpoch.toFixed(2)} (per 3,600 ticks)`);
        console.log(`=========================================================\n`);

        // Optional: Save to memory for O(1) retrieval elsewhere
        if (!Memory.traderLedger) Memory.traderLedger = {};
        Memory.traderLedger.tradesPerEpoch = tradesPerEpoch;

        return tradesPerEpoch;
    },
    
    average: function(){
        this.tradesPerEpoch();
    }
};