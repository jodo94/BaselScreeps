// Import the module directly (no 'new' keyword needed)
const alliance = require('CODEmemberManager'); 

module.exports = {
    _init() {
        if (!Memory.friendlyManagement) {
            Memory.friendlyManagement = { friendlies: ['likeafox'], blacklist: [] };
        }
    },

    isFriendly(username) {
        this._init();
        // Since CODEmemberManager is an object, we call methods directly on 'alliance'
        const isAlliance = alliance.getMembers().includes(username);
        const isManual = Memory.friendlyManagement.friendlies.includes(username);
        const isBlacklisted = Memory.friendlyManagement.blacklist.includes(username);

        // Friendly if Alliance OR Manual list, AND NOT blacklisted
        return (isAlliance || isManual) && !isBlacklisted;
    },

    blacklist(username) {
        this._init();
        if (!Memory.friendlyManagement.blacklist.includes(username)) {
            Memory.friendlyManagement.blacklist.push(username);
            this.remove(username);
            console.log(`[friendlyManagement] BLACKLISTED: ${username}`);
        }
    },

    remove(username) {
        this._init();
        Memory.friendlyManagement.friendlies = Memory.friendlyManagement.friendlies.filter(u => u !== username);
    },

    isAggressingAgainstMe(room, username) {
        const events = room.getEventLog();
        for (const event of events) {
            if (event.event === EVENT_ATTACK) {
                const attacker = Game.getObjectById(event.objectId);
                const target = Game.getObjectById(event.targetId);
                
                if (attacker && attacker.owner && attacker.owner.username === username) {
                    const isTargetMine = (target && (target.my || target.room?.name === room.name));
                    if (isTargetMine) return true;
                }
            }
        }
        return false;
    }
};