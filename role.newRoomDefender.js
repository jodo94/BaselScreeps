/*
 * Warrior role: "Travel Defense" & "Safe Guard"
 * FEATURES:
 * 1. Self-Preservation: Heals when damaged and stops all other actions.
 * 2. Safe Travel: Avoids enemies by 5 tiles while moving.
 * 3. Border Recovery: Only triggers inside Target Room.
 * 4. Guard Logic: Attacks invaders, or hangs 5 tiles from Spawn/Construction Sites.
 */

module.exports = {
    run: function(creep) {
        
        // --- 1. PRIMACY HEAL (Self-Preservation) ---
        // If damaged, healing takes absolute priority over everything else.
        if (creep.hits < creep.hitsMax && creep.getActiveBodyparts(HEAL) > 0) {
            creep.say('🚑 Heal');
            creep.heal(creep);
            // By returning here, we ensure no Move or Attack intents conflict 
            // and the creep focuses entirely on recovery this tick.
            return; 
        }

        const targetRoomName = Memory.buildRoomName;
        const isTargetRoom = (creep.room.name === targetRoomName);

        // --- SAFETY LOGIC (Avoid Hostiles) ---
        const safeMoveOpts = {
            visualizePathStyle: { stroke: '#ff0000' },
            reusePath: 5, 
            costCallback: function(roomName, costMatrix) {
                if (roomName === creep.room.name) {
                    let hostiles = global.roomCache[roomName]?.hostiles || [];
                    for (let h of hostiles) {
                        let minX = Math.max(0, h.pos.x - 5);
                        let maxX = Math.min(49, h.pos.x + 5);
                        let minY = Math.max(0, h.pos.y - 5);
                        let maxY = Math.min(49, h.pos.y + 5);
                        for (let x = minX; x <= maxX; x++) {
                            for (let y = minY; y <= maxY; y++) {
                                costMatrix.set(x, y, 255);
                            }
                        }
                    }
                }
            }
        };

        // --- Helper: Combat Movement & Wall Breaker ---
        const moveToAndAttackWalls = (creep, target, opts = {}) => {
            if (isTargetRoom) opts.maxRooms = 1;

            // Stuck Detection
            if (!creep.memory.lastPos || creep.pos.x !== creep.memory.lastPos.x || creep.pos.y !== creep.memory.lastPos.y) {
                creep.memory.lastPos = { x: creep.pos.x, y: creep.pos.y };
                creep.memory.stuckCount = 0;
            } else {
                creep.memory.stuckCount = (creep.memory.stuckCount || 0) + 1;
            }

            // 1. Lock on existing wall target
            if (creep.memory.wallToBreak) {
                const wall = Game.getObjectById(creep.memory.wallToBreak);
                if (wall) {
                    creep.say('🚧 Breach');
                    if (creep.pos.isNearTo(wall)) {
                        creep.attack(wall);
                    } else {
                        creep.moveTo(wall, { ...opts, visualizePathStyle: { stroke: '#ffaa00' } });
                    }
                    return; 
                } else {
                    delete creep.memory.wallToBreak; 
                }
            }

            // 2. Attempt Standard Move
            const moveResult = creep.moveTo(target, opts);

            // 3. Handle Blocked Path / Stuck
            if (moveResult === ERR_NO_PATH || creep.memory.stuckCount > 2) {
                if (creep.getActiveBodyparts(ATTACK) === 0) return;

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
            } else if (moveResult === OK) {
                delete creep.memory.wallToBreak;
            }
        };

        // --- Helper: Attack Execution ---
        const performAttack = (target) => {
            const hasRanged = creep.getActiveBodyparts(RANGED_ATTACK) > 0;
            const hasMelee = creep.getActiveBodyparts(ATTACK) > 0;

            if (hasRanged) {
                creep.rangedAttack(target);
            }

            if (hasMelee) {
                if (creep.pos.isNearTo(target)) {
                    creep.attack(target);
                } else {
                    moveToAndAttackWalls(creep, target, { visualizePathStyle: { stroke: '#ff0000' } });
                }
            } else if (hasRanged && !creep.pos.inRangeTo(target, 3)) {
                // Ranged kite/reposition logic
                moveToAndAttackWalls(creep, target, { range: 3, visualizePathStyle: { stroke: '#00aaff' } });
            }
        };

        // =========================================================
        // PHASE 1: TRAVEL (If not in Target Room)
        // =========================================================
        if (creep.room.name !== targetRoomName) {
            creep.say('✈️ Travel');
            creep.moveTo(new RoomPosition(25, 25, targetRoomName), { 
                range: 23, 
                visualizePathStyle: { stroke: '#ffffff', opacity: 0.5 },
                reusePath: 50,
                ...safeMoveOpts 
            });
            return;
        }

        // =========================================================
        // PHASE 2: COMBAT (In Target Room)
        // =========================================================

        // Priority 0: ENTER THE ROOM (Border Recovery)
        if (creep.pos.x === 0 || creep.pos.x === 49 || creep.pos.y === 0 || creep.pos.y === 49) {
            creep.say('🚫 Border');
            creep.moveTo(new RoomPosition(25, 25, creep.room.name), { visualizePathStyle: { stroke: '#ff00ff' } });
            return; 
        }
        
        // Priority 1: Kill Invaders
        const hostileCreep = creep.pos.findClosestByRange(FIND_HOSTILE_CREEPS);
        if (hostileCreep) {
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

        // Priority 3: Attack Enemy Towers/Spawns
        const dangerousStructure = creep.pos.findClosestByRange(FIND_HOSTILE_STRUCTURES, {
            filter: (s) => s.structureType === STRUCTURE_TOWER || s.structureType === STRUCTURE_SPAWN
        });
        if (dangerousStructure) {
            creep.say('🏢 Key');
            performAttack(dangerousStructure);
            return;
        }

        // Priority 4: Guard Duty (Idle Logic)
        const mySpawn = creep.pos.findClosestByRange(FIND_MY_SPAWNS);
        const mySite = creep.pos.findClosestByRange(FIND_MY_CONSTRUCTION_SITES);
        const rallyPoint = mySpawn || mySite;

        if (rallyPoint) {
            if (!creep.pos.inRangeTo(rallyPoint, 5)) {
                creep.say('🛡️ Guard');
                creep.moveTo(rallyPoint, { range: 5, ...safeMoveOpts });
            }
        } else {
            const controller = creep.room.controller;
            if (controller && !creep.pos.inRangeTo(controller, 5)) {
                creep.say('🛡️ Patrol');
                creep.moveTo(controller, { range: 5, ...safeMoveOpts });
            }
        }
    }
};