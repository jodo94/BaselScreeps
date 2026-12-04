;/*
 * Warrior role: "Sentry Vanguard"
 * Refined: Added "Room Clearing" logic. Will prioritize destroying threats in transit 
 * rooms to secure the path for follow-up units.
 */
var roleUnionizer = require('role.unionizer');
module.exports = {
    run: function(creep) {
        creep.say("hello?");
        const targetRoomName = Memory.attackRoomName;
        const isTargetRoom = (creep.room.name == targetRoomName);
        const hasHeal = creep.getActiveBodyparts(HEAL) > 0;
        const hasAttack = creep.getActiveBodyparts(ATTACK) > 0;
        const hasRanged = creep.getActiveBodyparts(RANGED_ATTACK) > 0;
        const homeRoom = creep.memory.homeRoom;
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
        
        
       
        if (creep.memory.light == 'red'){
             roleUnionizer.run(creep);

        }
        
        if (creep.memory.light == 'green'){
            
            if (!isTargetRoom){
                smartMove(new RoomPosition(25, 25, targetRoomName), 20);
                if (hasHeal && creep.hits < creep.hitsMax) creep.heal(creep);
            }
            else  {        
                if (creep.memory.dfsToken == 1){         
                    var TTT = 1300 - creep.ticksToLive; 
                    if (!Memory.rooms[homeRoom]) {
                        Memory.rooms[homeRoom] = {};
                    }
                    if (!Memory.rooms[homeRoom].ticksToTravelToTargetRoom) {
                        Memory.rooms[homeRoom].ticksToTravelToTargetRoom;
                    }
                    if (Memory.rooms[homeRoom].ticksToTravelToTargetRoom != TTT){
                    Memory.rooms[homeRoom].ticksToTravelToTargetRoom = TTT
                    }
                    creep.memory.dfsToken = 0;
                }
                // --- 1. THE "THREAT SCANNER" ---
                // We look for anything that can kill a follow-up creep (Towers) 
                // or spawn more defenders (Spawns/Cores).
                const findPriorityThreats = () => {
                    return creep.pos.findClosestByRange(FIND_HOSTILE_STRUCTURES, {
                        filter: (s) => (
                            (s.structureType === STRUCTURE_EXTENSION ||
                           s.structureType === STRUCTURE_TOWER || 
                          s.structureType === STRUCTURE_SPAWN || 
                            s.structureType === STRUCTURE_INVADER_CORE ||
                           s.structureType === STRUCTURE_RAMPART) && 
                          !s.my//)
                        )
                    });
                };
        
                // --- 2. MOVEMENT & ACTION HELPERS ---

        
                const executeCombat = (target) => {
                let actionTaken = false;
            
                // 1. Melee Attack
                if (hasAttack && creep.pos.isNearTo(target)) {
                    if (creep.attack(target) === OK) actionTaken = true;
                }
            
                // 2. Ranged Attack
                if (hasRanged) {
                    if (creep.pos.inRangeTo(target, 3)) {
                        if (creep.rangedAttack(target) === OK) actionTaken = true;
                    }
                }
            
                // 3. Movement (Close the gap)
                // Range 1 for melee, Range 3 for ranged-only
                let desiredRange = hasAttack ? 1 : 3;
                if (!creep.pos.inRangeTo(target, desiredRange)) {
                    creep.moveTo(target, { visualizePathStyle: { stroke: '#ff0000' } });
                }
            
                // 4. Heal (If action slot available)
                if (hasHeal && !actionTaken && creep.hits < creep.hitsMax) {
                    creep.heal(creep);
                }
            };
            
            // ==========================================
            // MAIN LOGIC FLOW
            // ==========================================
            const priorityTarget = findPriorityThreats();
            const hostileCreep = creep.pos.findClosestByRange(FIND_HOSTILE_CREEPS, {
                       filter: (hostile) => hostile.owner.username !== 'Source Keeper'
                    
                });
            const localThreat = priorityTarget || hostileCreep;
            
            if (localThreat) {
                creep.say('🔥 CLEARING');
                executeCombat(localThreat);
            } else {
                if (hasHeal && creep.hits < creep.hitsMax) {
                    creep.heal(creep);
                }
                // If we aren't at the target yet, or just patrolling
                if (!creep.pos.inRangeTo(25, 25, 5)) {
                    smartMove(new RoomPosition(25, 25, targetRoomName), 5);
                }
            }
            }
        }
    }
};