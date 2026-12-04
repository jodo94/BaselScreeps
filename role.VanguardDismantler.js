module.exports = {
    run: function(creep) {
        const targetRoomArray = ['E48S55', 'E48S56'];

        // Initialize shared dismantler sequence index
        if (typeof Memory.dismantlerRoomIndex !== 'number') {
            Memory.dismantlerRoomIndex = 0;
        }

        if (Memory.dismantlerRoomIndex >= targetRoomArray.length) {
            Memory.dismantlerRoomIndex = targetRoomArray.length - 1;
        }

        const targetRoomName = targetRoomArray[Memory.dismantlerRoomIndex];
        const thisRoom = creep.room.name;
        const isTargetRoom = (thisRoom === targetRoomName);

        // Cache hostile-creep avoidance matrix once per tick for the current room
        let cachedHazardMatrix = null;
        const getHazardMatrix = (roomName) => {
            if (roomName !== creep.room.name) return undefined;
            if (cachedHazardMatrix) return cachedHazardMatrix;

            const costs = new PathFinder.CostMatrix();
            const hostiles = creep.room.find(FIND_HOSTILE_CREEPS);

            for (let i = 0; i < hostiles.length; i++) {
                const h = hostiles[i];
                const minX = Math.max(0, h.pos.x - 5);
                const maxX = Math.min(49, h.pos.x + 5);
                const minY = Math.max(0, h.pos.y - 5);
                const maxY = Math.min(49, h.pos.y + 5);

                for (let x = minX; x <= maxX; x++) {
                    for (let y = minY; y <= maxY; y++) {
                        costs.set(x, y, 255);
                    }
                }
            }

            cachedHazardMatrix = costs;
            return cachedHazardMatrix;
        };

        const safeMoveOpts = {
            reusePath: 10,
            costCallback: function(roomName) {
                return getHazardMatrix(roomName);
            }
        };

        // --- TRAVEL PHASE ---
        if (!isTargetRoom) {
            creep.moveTo(new RoomPosition(25, 25, targetRoomName), {
                range: 5,
                ...safeMoveOpts
            });
            return;
        }

        // --- DISMANTLE PHASE (TARGET ROOM) ---
        const target = creep.pos.findClosestByRange(FIND_HOSTILE_STRUCTURES, {
            filter: (s) => s.structureType !== STRUCTURE_CONTROLLER
        });

        if (target) {
            if (creep.dismantle(target) === ERR_NOT_IN_RANGE) {
                creep.moveTo(target, safeMoveOpts);
            }
            return;
        }

        // Current target room is inside view and has no dismantlable hostile structures
        if (Memory.dismantlerRoomIndex < targetRoomArray.length - 1) {
            Memory.dismantlerRoomIndex += 1;
            const nextRoom = targetRoomArray[Memory.dismantlerRoomIndex];
            creep.moveTo(new RoomPosition(25, 25, nextRoom), {
                range: 5,
                ...safeMoveOpts
            });
        }
    }
};