/*
 * Module: roomCache
 * Description: Per-tick heap cache for expensive room.find() lookups.
 *              Automatically invalidates when Game.time advances.
 */

if (!global.roomCache) {
    global.roomCache = {};
}

function getBucket(roomName) {
    const existing = global.roomCache[roomName];
    if (existing && existing.tick === Game.time) {
        return existing;
    }
    const fresh = { tick: Game.time };
    global.roomCache[roomName] = fresh;
    return fresh;
}

function getFind(room, key, findConstant) {
    if (!room) return [];
    const bucket = getBucket(room.name);
    if (!bucket[key]) {
        bucket[key] = room.find(findConstant);
    }
    return bucket[key];
}

module.exports = {
    getBucket,

    getStructures: function(room) {
        return getFind(room, 'structures', FIND_STRUCTURES);
    },

    getMyStructures: function(room) {
        return getFind(room, 'myStructures', FIND_MY_STRUCTURES);
    },

    getHostileStructures: function(room) {
        return getFind(room, 'hostileStructures', FIND_HOSTILE_STRUCTURES);
    },

    getHostiles: function(room) {
        return getFind(room, 'hostiles', FIND_HOSTILE_CREEPS);
    },

    getMyCreeps: function(room) {
        return getFind(room, 'myCreeps', FIND_MY_CREEPS);
    },

    getSources: function(room) {
        return getFind(room, 'sources', FIND_SOURCES);
    },

    getActiveSources: function(room) {
        if (!room) return [];
        const bucket = getBucket(room.name);
        if (!bucket.activeSources) {
            const sources = this.getSources(room);
            bucket.activeSources = sources.filter((s) => s.energy > 0);
        }
        return bucket.activeSources;
    },

    getTowers: function(room) {
        if (!room) return [];
        const bucket = getBucket(room.name);
        if (!bucket.towers) {
            const mine = this.getMyStructures(room);
            bucket.towers = mine.filter((s) => s.structureType === STRUCTURE_TOWER);
        }
        return bucket.towers;
    },

    getRepairables: function(room) {
        if (!room) return [];
        const bucket = getBucket(room.name);
        if (!bucket.repairables) {
            const all = this.getStructures(room);
            bucket.repairables = all.filter(
                (s) =>
                    (s.structureType === STRUCTURE_ROAD || s.structureType === STRUCTURE_CONTAINER) &&
                    s.hits < s.hitsMax
            );
        }
        return bucket.repairables;
    },

    getContainers: function(room) {
        if (!room) return [];
        const bucket = getBucket(room.name);
        if (!bucket.containers) {
            const all = this.getStructures(room);
            bucket.containers = all.filter((s) => s.structureType === STRUCTURE_CONTAINER);
        }
        return bucket.containers;
    },

    getHazardMatrix: function(room, radius = 5) {
        if (!room) return undefined;
        const bucket = getBucket(room.name);
        const key = `hazardMatrix_${radius}`;
        if (bucket[key]) return bucket[key];

        const hostiles = this.getHostiles(room);
        if (hostiles.length === 0) {
            bucket[key] = undefined;
            return undefined;
        }

        const costs = new PathFinder.CostMatrix();
        for (let i = 0; i < hostiles.length; i++) {
            const h = hostiles[i];
            const minX = Math.max(0, h.pos.x - radius);
            const maxX = Math.min(49, h.pos.x + radius);
            const minY = Math.max(0, h.pos.y - radius);
            const maxY = Math.min(49, h.pos.y + radius);

            for (let x = minX; x <= maxX; x++) {
                for (let y = minY; y <= maxY; y++) {
                    costs.set(x, y, 255);
                }
            }
        }

        bucket[key] = costs;
        return costs;
    },

    closestByRange: function(pos, list) {
        if (!pos || !list || list.length === 0) return null;
        let best = null;
        let bestRange = Infinity;
        for (let i = 0; i < list.length; i++) {
            const item = list[i];
            if (!item || !item.pos) continue;
            const range = pos.getRangeTo(item.pos);
            if (range < bestRange) {
                bestRange = range;
                best = item;
            }
        }
        return best;
    }
};