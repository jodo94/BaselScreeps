function getCachedTowers(room) {
    if (!room) return [];
    if (!global.roomCache) global.roomCache = {};

    const now = Game.time;
    const entry = global.roomCache[room.name];
    if (!entry || entry.tick !== now) {
        global.roomCache[room.name] = { tick: now };
    }

    const cache = global.roomCache[room.name];
    if (!cache.towers) {
        const mine = cache.myStructures || (cache.myStructures = room.find(FIND_MY_STRUCTURES));
        cache.towers = mine.filter((s) => s.structureType === STRUCTURE_TOWER);
    }
    return cache.towers;
}

module.exports = {
    tick: function(roomName) {
        if (!Memory.rooms) Memory.rooms = {};
        if (!Memory.rooms[roomName]) Memory.rooms[roomName] = {};
        const roomMem = Memory.rooms[roomName];
        if (roomMem.towerState === undefined) roomMem.towerState = 0;

        const room = Game.rooms[roomName];
        if (!room) return;

        const defenseMode = roomMem.defenseMode || 0;
        const emptyGoalPost = defenseMode > 0 ? 0.85 : 0.33;
        const towers = getCachedTowers(room);

        let hasEmptyTower = false;
        let hasLowTower = false;

        for (let i = 0; i < towers.length; i++) {
            const store = towers[i].store;
            const used = store.getUsedCapacity(RESOURCE_ENERGY);
            const cap = store.getCapacity(RESOURCE_ENERGY);
            if (used < cap * emptyGoalPost) hasEmptyTower = true;
            if (used < cap * 0.90) hasLowTower = true;
            if (hasEmptyTower && hasLowTower) break;
        }

        if (hasEmptyTower && roomMem.towerState === 0) {
            roomMem.towerState = 1;
        } else if (!hasLowTower && roomMem.towerState === 1) {
            roomMem.towerState = 0;
        }
    },

    get: function(roomName) {
        if (!Memory.rooms || !Memory.rooms[roomName] || Memory.rooms[roomName].towerState === undefined) {
            return 0;
        }
        return Memory.rooms[roomName].towerState;
    }
};