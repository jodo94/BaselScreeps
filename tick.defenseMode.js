// tick.defenseMode.js
const FriendlyManager = require('friendlyManagement');
const ThreatAnalyzer = require('threatAnalyzer');

module.exports = {
    tick: function(room, hostiles) {
        if (typeof room === 'string') {
            room = Game.rooms[room];
        }
        const roomName = room.name;
        const validThreats = [];

        // 1. Filter: Determine who is actually a hostile threat
        for (const hostile of hostiles) {
            const username = hostile.owner.username;

            // Check if they are friendly, but check for betrayal
            if (FriendlyManager.isFriendly(username)) {
                if (FriendlyManager.isAggressingAgainstMe(room, username)) {
                    console.log(`[ALERT] Betrayal detected: ${username}. Blacklisting!`);
                    FriendlyManager.blacklist(username);
                    validThreats.push(hostile); // They are now a threat
                }
                // If friendly and not aggressing, we ignore them (do not push to validThreats)
            } else {
                // Not friendly (Hostile or Blacklisted), add to threats
                validThreats.push(hostile);
            }
        }

        // 2. Aggregate: Calculate threat for the whole room
        const totalThreat = ThreatAnalyzer.calculateCollectiveThreat(validThreats);
        const towerCapacity = ThreatAnalyzer.getTowerCapacity(room);

        // 3. Mode Selection
        if (!Memory.rooms) Memory.rooms = {};
        if (!Memory.rooms[roomName]) Memory.rooms[roomName] = { defenseMode: 0 };

        let mode = 0;
        if (totalThreat > 0) {
            // If no towers, prioritize defense
            if (towerCapacity === 0) {
                mode = 10;
            } else {
                const threatRatio = totalThreat / towerCapacity;
                mode = Math.ceil(threatRatio * 6.6666)
                if (mode > 10){mode = 10}
            }
        }
        if (mode == 10) {
            Memory.rooms[roomName].atWar = 1;
        }
        if (Memory.rooms[roomName].defenseMode < mode){
        Memory.rooms[roomName].defenseMode = mode;
        }//in ticker, we have it such that the above resets to zero every 48000 ticks.
    },

    get: function(roomName) {
        return Memory.rooms[roomName]?.defenseMode || 0;
    }
};