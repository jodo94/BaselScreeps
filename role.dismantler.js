
var labor = require('work.labor');
var SMADS = require('SMADS');
var roleUnionizer = require('role.unionizer');
module.exports = {
    run: function(creep, light) {
        let targetRoom = Memory.attackRoomName;
        const targetRoomName = Memory.attackRoomName;
        const isTargetRoom = (creep.room.name == targetRoomName);

        let source = creep.pos.findClosestByPath(FIND_SOURCES_ACTIVE);
        let thisRoom = creep.room.name;
        let homeRoom = creep.memory.homeRoom;


        if (creep.memory.light == 'red'){
             roleUnionizer.run(creep);

        }
        
        if (creep.memory.light == 'green'){
        // --- SAFETY LOGIC ---
        // Define options for avoiding hostiles by 5 squares
        const safeMoveOpts = {
            reusePath: 10, // Keep low to react to enemy movement
            costCallback: function(roomName, costMatrix) {
                // We can only spot enemies in the room we are currently in
                if (roomName === creep.room.name) {
                    let hostiles = creep.room.find(FIND_HOSTILE_CREEPS);
                    if (hostiles.length > 0) {
                        for (let h of hostiles) {
                            // Define the 5-tile radius box
                            let minX = Math.max(0, h.pos.x - 5);
                            let maxX = Math.min(49, h.pos.x + 5);
                            let minY = Math.max(0, h.pos.y - 5);
                            let maxY = Math.min(49, h.pos.y + 5);

                            // Mark all tiles in this box as unwalkable (255)
                            for (let x = minX; x <= maxX; x++) {
                                for (let y = minY; y <= maxY; y++) {
                                    costMatrix.set(x, y, 255);
                                }
                            }
                        }
                    }
                }
            }
        };

        // --- State Management ---
     

            // TRAVEL PHASE
            if (thisRoom != targetRoom) {
                // REPLACED devpath with safe moveTo
                // We target the center of the room with range 23 to just "get inside"
                creep.moveTo(new RoomPosition(25, 25, targetRoom), {
                    range: 5,
                    ...safeMoveOpts // Apply the safety matrix
                });
            } 
            // HARVEST PHASE (Target Room)
            else if (thisRoom == targetRoom) {
                var target = creep.pos.findClosestByRange(FIND_HOSTILE_STRUCTURES, {
                    filter: (s) => s.structureType !== STRUCTURE_CONTROLLER
                });
                
                if(target) {
                    if(creep.dismantle(target) == ERR_NOT_IN_RANGE) {
                        creep.moveTo(target);
                    }
                }

            }
        }
    }
};