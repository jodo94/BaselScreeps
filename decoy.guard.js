/*
 * Module code goes here. Use 'module.exports' to export things:
 * module.exports.thing = 'a thing';
 *
 * You can import it from another modules like this:
 * var mod = require('decoy.guard');
 * mod.thing == 'a thing'; // true
 */

module.exports = {
/*
 * Module code for the 'decoy' creep role.
 * A Decoy creep is designed to travel to a target room and then actively kite
 * hostile creeps to draw fire and protect other, more vulnerable units.
 * All visual and verbal feedback (creep.say and visualizePathStyle) has been removed.
 */

module.exports = {
    /**
     * The main run function for the decoy role.
     * @param {Creep} creep
     */
    run: function(creep,roomName) {
        
        // --- HIGH PRIORITY: IMMEDIATE SELF-HEAL ---
        // This check is performed before anything else.
        if (creep.hits < creep.hitsMax) {
            const hasHealPart = creep.body.some(part => part.type === HEAL);
            if (hasHealPart) {
                creep.heal(creep);
            }
        }

        // --- Configuration: Manually set the target room here ---
        const targetRoomName = roomName;
        const DANGER_RANGE = 5;

        // 1. --- Hostile Intercept & Kiting (Priority 1: Always check for hostiles first) ---
        const hostile = creep.pos.findClosestByRange(FIND_HOSTILE_CREEPS);

        if (hostile) {
            const hostileRange = creep.pos.getRangeTo(hostile);

            // --- A) IMMEDIATE DANGER ESCAPE (Highest Priority) ---
            if (hostileRange <= DANGER_RANGE) {
                delete creep.memory.kitingTarget;

                const dx = creep.pos.x - hostile.pos.x;
                const dy = creep.pos.y - hostile.pos.y;
                
                const escapeX = Math.min(48, Math.max(1, creep.pos.x + Math.sign(dx) * 3));
                const escapeY = Math.min(48, Math.max(1, creep.pos.y + Math.sign(dy) * 3));
                
                const escapePos = new RoomPosition(escapeX, escapeY, creep.room.name);

                creep.moveTo(escapePos, { 
                    reusePath: 0
                });
                return;
            }

            // --- B) LONG-DISTANCE KITING (If safely outside DANGER_RANGE) ---
            const kitingTarget = creep.memory.kitingTarget;

            if (creep.pos.x === 0 || creep.pos.x === 49 || creep.pos.y === 0 || creep.pos.y === 49){
                delete creep.memory.kitingTarget;
                creep.moveTo(new RoomPosition(25, 25, creep.room.name), { reusePath: 5 });
                return;
            }

            if (!kitingTarget || creep.pos.inRangeTo(new RoomPosition(kitingTarget.x, kitingTarget.y, creep.room.name), 5)) {
                
                const hostileX = hostile.pos.x;
                const hostileY = hostile.pos.y;
                let targetX, targetY;
                
                if (hostileX < 25 && hostileY < 25) {
                    targetX = 40; targetY = 40;
                } else if (hostileX >= 25 && hostileY < 25) {
                    targetX = 10; targetY = 40;
                } else if (hostileX < 25 && hostileY >= 25) {
                    targetX = 40; targetY = 10;
                } else {
                    targetX = 10; targetY = 10;
                }
                
                targetX = Math.min(45, Math.max(5, targetX + Math.floor(Math.random() * 11) - 5));
                targetY = Math.min(45, Math.max(5, targetY + Math.floor(Math.random() * 11) - 5));

                const newTargetPos = new RoomPosition(targetX, targetY, creep.room.name);
                
                creep.memory.kitingTarget = { x: newTargetPos.x, y: newTargetPos.y };
            }
            
            const currentTarget = creep.memory.kitingTarget;
            const destination = new RoomPosition(currentTarget.x, currentTarget.y, creep.room.name);
            
            creep.moveTo(destination, { 
                reusePath: 15
            });
            return;
        } else {
            delete creep.memory.kitingTarget;
        }

        // 2. --- Travel to Target Room (Priority 2: Only runs if NO hostile is present) ---
        if (creep.room.name !== targetRoomName) {
            const destination = new RoomPosition(25, 25, targetRoomName);
            creep.moveTo(destination, {});
            return;
        }
        
        // 3. --- Patrol / Wait in Target Room (Priority 3: Only runs if in target room and no hostile) ---
        const center = new RoomPosition(25, 25, creep.room.name);
        
        if (!creep.pos.inRangeTo(center, 3)) {
            creep.moveTo(center, {});
        }
    }
};
};