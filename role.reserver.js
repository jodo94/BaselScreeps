/*
 * Warrior role: "Border Smash" & "Dog the Controller" fix.
 * * UPDATED:
 * 1. Added Logic to ATTACK reservations (unreserve them) before claiming.
 */

module.exports = {

    run: function(creep) {
        // --- 0. Auto-Heal (Continuous) ---
        if (creep.hits < creep.hitsMax && creep.getActiveBodyparts(HEAL) > 0) {
            creep.say('🚑 Heal');
            creep.heal(creep);
            // By returning here, we ensure no Move or Attack intents conflict 
            // and the creep focuses entirely on recovery this tick.

        }
        const targetRoomName = Memory.reserveRoomName;

        // --- Helper: Combat Movement & Wall Breaker ---
        const moveToAndAttackWalls = (creep, target, opts = {}) => {
            // Force maxRooms: 1 if we are in the target room to prevent bouncing out
            if (creep.room.name === targetRoomName) {
                opts.maxRooms = 1;
            }

            // 0. Stuck Detection
            const onBorder = creep.pos.x === 0 || creep.pos.x === 49 || creep.pos.y === 0 || creep.pos.y === 49;
            
            if (!creep.memory.lastPos || creep.pos.x !== creep.memory.lastPos.x || creep.pos.y !== creep.memory.lastPos.y) {
                creep.memory.lastPos = creep.pos;
                creep.memory.stuckCount = 0;
            } else {
                creep.memory.stuckCount = (creep.memory.stuckCount || 0) + 1;
            }

            // 1. Lock on existing wall target
            if (creep.memory.wallToBreak) {
                const wall = Game.getObjectById(creep.memory.wallToBreak);
                if (wall) {
                    creep.say('🚧 Breach');
                    const attackResult = creep.attack(wall);
                    if (attackResult === ERR_NOT_IN_RANGE) {
                        creep.moveTo(wall, { ...opts, visualizePathStyle: { stroke: '#ffaa00' } });
                    }
                    return; 
                } else {
                    delete creep.memory.wallToBreak; 
                }
            }

            // 2. Attempt Standard Move
            const moveResult = creep.moveTo(target, opts);

            // 3. Handle Blocked Path / Stuck / On Border
            if (moveResult === ERR_NO_PATH || creep.memory.stuckCount > 1 || onBorder) {
                if (creep.getActiveBodyparts(ATTACK) === 0) return;

                // A. Calculate Path ignoring walls to find what is blocking us
                const path = creep.pos.findPathTo(target, {
                    ignoreDestructibleStructures: true, 
                    maxOps: 1000,
                    range: (opts.range || 1)
                });

                if (path.length > 0) {
                    const nextStep = path[0];
                    const structures = creep.room.lookForAt(LOOK_STRUCTURES, nextStep.x, nextStep.y);
                    const obstacle = structures.find(s => 
                        s.structureType === STRUCTURE_WALL || 
                        (s.structureType === STRUCTURE_RAMPART && !s.my)
                    );

                    if (obstacle) {
                        creep.memory.wallToBreak = obstacle.id;
                        creep.attack(obstacle);
                        creep.say('⚔️ Break');
                        return;
                    }
                }

                // B. Fallback: Smash ANY adjacent hostile/wall
                const adjacentHostile = creep.pos.findInRange(FIND_STRUCTURES, 1, {
                    filter: (s) => s.structureType === STRUCTURE_RAMPART && !s.my || s.structureType === STRUCTURE_WALL
                })[0];

                if (adjacentHostile) {
                    creep.memory.wallToBreak = adjacentHostile.id;
                    creep.attack(adjacentHostile);
                    creep.say('🔨 Smash');
                }
            } else if (moveResult === OK) {
                delete creep.memory.wallToBreak;
            }
        };

        // --- Helper: Attack Execution ---
        const performAttack = (target) => {
            const hasRanged = creep.getActiveBodyparts(RANGED_ATTACK) > 0;
            const hasMelee = creep.getActiveBodyparts(ATTACK) > 0;

            if (hasRanged && creep.pos.inRangeTo(target, 3)) {
                creep.rangedAttack(target);
            }

            if (hasMelee) {
                if (creep.attack(target) === ERR_NOT_IN_RANGE) {
                    moveToAndAttackWalls(creep, target, { visualizePathStyle: { stroke: '#ff0000' } });
                }
            } else if (hasRanged) {
                if (!creep.pos.inRangeTo(target, 3)) {
                    moveToAndAttackWalls(creep, target, { range: 3, visualizePathStyle: { stroke: '#00aaff' } });
                }
            }
        };

        // --- Phase 1: Travel to Room ---
        if (creep.room.name !== targetRoomName) {
            creep.say('✈️ Travel');
            creep.moveTo(new RoomPosition(25, 25, targetRoomName), { visualizePathStyle: { stroke: '#ffffff', opacity: 0.5 } });
            return;
        }

        // --- Phase 2: Combat Logic (Target Room) ---
        
        // Priority 1: Kill Defenders (Closest)
        const hostileCreep = creep.pos.findClosestByRange(FIND_HOSTILE_CREEPS);
        if (hostileCreep) {
            creep.say('⚔️ Unit');
            performAttack(hostileCreep);
            return;
        }

        // Priority 2: Destroy Invader Core
        const invaderCore = creep.pos.findClosestByRange(FIND_HOSTILE_STRUCTURES, {
            filter: (s) => s.structureType === STRUCTURE_INVADER_CORE
        });
        if (invaderCore) {
            creep.say('☢️ CORE');
            performAttack(invaderCore);
            return;
        }

        // Priority 3: Towers/Spawns
        const dangerousStructure = creep.pos.findClosestByRange(FIND_HOSTILE_STRUCTURES, {
            filter: (s) => s.structureType === STRUCTURE_TOWER || s.structureType === STRUCTURE_SPAWN
        });
        if (dangerousStructure) {
            creep.say('🏢 Key');
            performAttack(dangerousStructure);
            return;
        }

        // Priority 4: Attack, Reserve, or DOG the Controller
        const controller = creep.room.controller;
        if (controller) {
            // If we have CLAIM parts, use them.
            if (creep.getActiveBodyparts(CLAIM) > 0) {
                 
                 // CHECK: Is it Owned by Enemy OR Reserved by Enemy?
                 // If so, we MUST use attackController to drain it.
                 const isEnemyOwned = (controller.owner && !controller.my);
                 const isEnemyReserved = (controller.reservation && controller.reservation.username !== creep.owner.username);

                 if (isEnemyOwned || isEnemyReserved) {
                      if (creep.attackController(controller) === ERR_NOT_IN_RANGE) {
                          moveToAndAttackWalls(creep, controller, { visualizePathStyle: { stroke: '#800080' } });
                      }
                 } 
                 // If it is Neutral (No Owner, No Reservation), CLAIM it.
                 else if (!controller.my) {
                      if (creep.reserveController(controller) === ERR_NOT_IN_RANGE) {
                          moveToAndAttackWalls(creep, controller, { visualizePathStyle: { stroke: '#800080' } });
                      }
                 }
            } 
            // If we are a Warrior without CLAIM parts (or just finished clearing),
            // move to range 1 of the controller to block it / be ready.
            else {
                if (!creep.pos.inRangeTo(controller, 1)) {
                    creep.say('🛡️ Guard');
                    moveToAndAttackWalls(creep, controller, { range: 1, visualizePathStyle: { stroke: '#00ff00' } });
                }
            }
        }
    }
};