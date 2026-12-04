/*
 * Warrior role: "Sentry Vanguard"
 * Refined: Added "Room Clearing" logic. Will prioritize destroying threats in transit 
 * rooms to secure the path for follow-up units.
 */

module.exports = {
    run: function(creep) {
   
        const targetRoomName =  Memory.claimRoomName;
        const isTargetRoom = (creep.room.name === targetRoomName);
        const hasHeal = creep.getActiveBodyparts(HEAL) > 0;
        const hasAttack = creep.getActiveBodyparts(ATTACK) > 0;
        const hasRanged = creep.getActiveBodyparts(RANGED_ATTACK) > 0;

        // --- 1. THE "THREAT SCANNER" ---
        // We look for anything that can kill a follow-up creep (Towers) 
        // or spawn more defenders (Spawns/Cores).
        const findPriorityThreats = () => {
            return creep.pos.findClosestByRange(FIND_HOSTILE_STRUCTURES, {
                filter: (s) => (
                    s.structureType === STRUCTURE_TOWER || 
                    s.structureType === STRUCTURE_SPAWN || 
                    //s.structureType === STRUCTURE_INVADER_CORE ||
                    (s.structureType === STRUCTURE_RAMPART && !s.my)
                )
            });
        };

        // --- 2. MOVEMENT & ACTION HELPERS ---
        const smartMove = (target, range = 1) => {
            // Stuck detection
            if (!creep.memory.lastPos || creep.pos.x !== creep.memory.lastPos.x || creep.pos.y !== creep.memory.lastPos.y) {
                creep.memory.lastPos = { x: creep.pos.x, y: creep.pos.y };
                creep.memory.stuckCount = 0;
            } else {
                creep.memory.stuckCount = (creep.memory.stuckCount || 0) + 1;
            }

            // Move attempt (Range 1 for melee, 3 for ranged)
            let res = creep.moveTo(target, { 
                visualizePathStyle: { stroke: '#ff0000' },
                range: range,
                reusePath: 10
            });

            // If stuck or path blocked by walls, try to smash through
            if (hasAttack && (res === ERR_NO_PATH || creep.memory.stuckCount > 3)) {
                const path = creep.pos.findPathTo(target, { ignoreDestructibleStructures: true, range: range });
                if (path.length > 0) {
                    const block = creep.room.lookForAt(LOOK_STRUCTURES, path[0].x, path[0].y)
                        .find(s => s.structureType === STRUCTURE_WALL || (s.structureType === STRUCTURE_RAMPART && !s.my));
                    if (block) {
                        creep.attack(block);
                        creep.say('🚧 Breach');
                    }
                }
            }
        };

        const executeCombat = (target) => {
            let actionTaken = false;
            // Melee
            if (hasAttack) {
                const res = creep.attack(target);
                if (res === OK) actionTaken = true;
                if (res === ERR_NOT_IN_RANGE) smartMove(target, 1);
            } 
            // Ranged
            if (hasRanged) {
                if (creep.pos.inRangeTo(target, 3)) {
                    creep.rangedAttack(target);
                    actionTaken = true;
                }
                if (!hasAttack) smartMove(target, 3);
            }
            // Heal if we have an action slot left and are damaged
            if (hasHeal && !actionTaken && creep.hits < creep.hitsMax) {
                creep.heal(creep);
            }
        };

        // ==========================================
        // MAIN LOGIC FLOW
        // ==========================================
        var nonSourceKeeperHostile = creep.pos.findClosestByRange(FIND_HOSTILE_CREEPS, {
    filter: (hostile) => hostile.owner.username !== 'Source Keeper'
});
        // ALWAYS check for local threats first, even if we are just traveling.
        const localThreat = findPriorityThreats() || creep.pos.findClosestByRange(nonSourceKeeperHostile);

        if (localThreat) {
            creep.say('🔥 CLEARING');
            executeCombat(localThreat);
            return; // Stay in room until threat is gone
        }

        // --- TRAVEL PHASE ---
        if (!isTargetRoom) {
            if (hasHeal && creep.hits < creep.hitsMax) creep.heal(creep);
            
            // Move toward the target room center
            creep.say('✈️ Transit');
            smartMove(new RoomPosition(25, 25, targetRoomName), 20);
            return;
        }

        // --- TARGET ROOM IDLE / PATROL ---
        // If we reach here, the room is clear of immediate threats.
        const controller = creep.room.controller;
        if (controller && !creep.pos.inRangeTo(controller, 3)) {
            creep.say('🛡️ Guard');
            smartMove(controller, 3);
        }

        if (hasHeal && creep.hits < creep.hitsMax) creep.heal(creep);
    }
};