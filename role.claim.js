module.exports = {
    run: function(creep) {
        // --- 0. Auto-Heal (Continuous) ---
        if (creep.hits < creep.hitsMax && creep.getActiveBodyparts(HEAL) > 0) {
            creep.say('🚑 Heal');
            creep.heal(creep);
        }
        
        const targetRoomName = creep.memory.targetRoom || Memory.claimRoomName;

        // --- Helper: Clean Movement ---
        const safeMoveTo = (creep, target, opts = {}) => {
            // Prevent the creep from pathing out of the target room once it arrives
            if (creep.room.name === targetRoomName) {
                opts.maxRooms = 1;
            }

            // Standard border-stuck mitigation: if we just transitioned and are on an exit tile,
            // ensure our pathfinding pushes us fully into the room.
            const onBorder = creep.pos.x === 0 || creep.pos.x === 49 || creep.pos.y === 0 || creep.pos.y === 49;
            if (onBorder) {
                opts.reusePath = 0; // Force recalculation to step off the exit tile immediately
            }

            creep.moveTo(target, opts);
        };

        // --- Phase 1: Travel to Room ---
        if (creep.room.name !== targetRoomName) {
            creep.say('✈️ Travel');
            safeMoveTo(creep, new RoomPosition(25, 25, targetRoomName), { visualizePathStyle: { stroke: '#ffffff', opacity: 0.5 } });
            return;
        }

        // --- Phase 2: Claiming / Guard Logic (Target Room) ---
        const controller = creep.room.controller;
        if (controller) {
            // If we have CLAIM parts, use them.
            if (creep.getActiveBodyparts(CLAIM) > 0) {
                 
                 const isEnemyOwned = (controller.owner && !controller.my);
                 const isEnemyReserved = (controller.reservation && controller.reservation.username !== creep.owner.username);

                 // Claim only if it's neutral, unreserved, and not already ours
                 if (!isEnemyOwned && !isEnemyReserved && !controller.my) {
                      if (creep.claimController(controller) === ERR_NOT_IN_RANGE) {
                          safeMoveTo(creep, controller, { visualizePathStyle: { stroke: '#800080' } });
                      }
                 } 
                 // THE FIX: Standby mode if the room is still hostile
                 else if (!controller.my) {
                      if (!creep.pos.inRangeTo(controller, 2)) {
                          creep.say('⏳ Standby');
                          safeMoveTo(creep, controller, { range: 2, visualizePathStyle: { stroke: '#ffff00' } });
                      }
                 }
            } 
            // If we lack claim parts, park safely next to it to block/guard
            else {
                if (!creep.pos.inRangeTo(controller, 1)) {
                    creep.say('🛡️ Guard');
                    safeMoveTo(creep, controller, { range: 1, visualizePathStyle: { stroke: '#00ff00' } });
                }
            }
        }
    }
};