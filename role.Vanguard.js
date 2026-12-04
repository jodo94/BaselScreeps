/*
- Warrior role: "Sentry Vanguard"
- Refined: Immediate self-heal when hits < (7/8) * hitsMax, immediate squad triage
  to move to and heal injured teammates in the same room, and per-creep
  roomIndex progression with 3-vanguard wave formation across TARGET_ROOM_ARRAY.
*/

const TARGET_ROOM_ARRAY = ['E48S55', 'E48S56', 'E47S56'];
const REQUIRED_WAVE_QUORUM = 3;
const URGENT_HEAL_RATIO = 7 / 8;

function isVanguardRole(role) {
    return role === 'Vanguard' || role === 'vanguard' || role === 'claimGuard' || role === 'unionGuard';
}

function getVanguardsInRoom(roomName) {
    return Object.values(Game.creeps).filter((c) => (
        c.pos.roomName === roomName &&
        isVanguardRole(c.memory.role)
    ));
}

function findInjuredTeammate(creep) {
    const injuredAllies = creep.room.find(FIND_MY_CREEPS, {
        filter: (ally) => ally.id !== creep.id && ally.hits < ally.hitsMax
    });

    if (injuredAllies.length === 0) return null;

    injuredAllies.sort((a, b) => {
        const aCritical = a.hits < a.hitsMax * URGENT_HEAL_RATIO ? 0 : 1;
        const bCritical = b.hits < b.hitsMax * URGENT_HEAL_RATIO ? 0 : 1;
        if (aCritical !== bCritical) return aCritical - bCritical;

        const aRatio = a.hits / a.hitsMax;
        const bRatio = b.hits / b.hitsMax;
        if (Math.abs(aRatio - bRatio) > 0.05) return aRatio - bRatio;

        return creep.pos.getRangeTo(a) - creep.pos.getRangeTo(b);
    });

    return injuredAllies[0];
}

function findPriorityThreat(creep) {
    return creep.pos.findClosestByRange(FIND_HOSTILE_STRUCTURES, {
        filter: (s) => (
            s.structureType === STRUCTURE_TOWER ||
            s.structureType === STRUCTURE_SPAWN ||
            s.structureType === STRUCTURE_INVADER_CORE||
            (s.structureType === STRUCTURE_RAMPART && !s.my)
        )
    });
}

function findHostileCreep(creep) {
    return creep.pos.findClosestByRange(FIND_HOSTILE_CREEPS, {
        filter: (hostile) => hostile.owner.username !== 'Source Keeper'
    });
}

function smartMove(creep, target, range, canMelee) {
    if (
        !creep.memory.lastPos ||
        creep.pos.x !== creep.memory.lastPos.x ||
        creep.pos.y !== creep.memory.lastPos.y
    ) {
        creep.memory.lastPos = { x: creep.pos.x, y: creep.pos.y };
        creep.memory.stuckCount = 0;
    } else {
        creep.memory.stuckCount = (creep.memory.stuckCount || 0) + 1;
    }

    const res = creep.moveTo(target, {
        visualizePathStyle: { stroke: '#ff0000' },
        range: range,
        reusePath: 10
    });

    if (canMelee && (res === ERR_NO_PATH || creep.memory.stuckCount > 3)) {
        const path = creep.pos.findPathTo(target, {
            ignoreDestructibleStructures: true,
            range: range
        });
        if (path.length > 0) {
            const structures = creep.room.lookForAt(LOOK_STRUCTURES, path[0].x, path[0].y);
            const block = structures.find((s) => (
                s.structureType === STRUCTURE_WALL ||
                (s.structureType === STRUCTURE_RAMPART && !s.my)
            ));
            if (block) {
                creep.attack(block);
                creep.say('🚧 Breach');
            }
        }
    }
}

function executeCombat(creep, target, canMelee, hasRanged) {
    let meleeActionTaken = false;

    if (canMelee) {
        const res = creep.attack(target);
        if (res === OK) {
            meleeActionTaken = true;
        } else if (res === ERR_NOT_IN_RANGE) {
            smartMove(creep, target, 1, true);
        }
    }

    if (hasRanged) {
        if (creep.pos.inRangeTo(target, 3)) {
            creep.rangedAttack(target);
        }
        if (!canMelee) {
            smartMove(creep, target, 3, false);
        }
    }

    return meleeActionTaken;
}

function clampRoomIndex(idx) {
    if (typeof idx !== 'number' || Number.isNaN(idx) || idx < 0) return 0;
    if (idx >= TARGET_ROOM_ARRAY.length) return TARGET_ROOM_ARRAY.length - 1;
    return idx;
}

module.exports = {
    run: function(creep) {
        if (!Memory.vanguardStageWaveSeed || typeof Memory.vanguardStageWaveSeed !== 'object') {
            Memory.vanguardStageWaveSeed = {};
        }

        creep.memory.roomIndex = clampRoomIndex(creep.memory.roomIndex);
        const stageIndex = creep.memory.roomIndex;
        const targetRoomName = TARGET_ROOM_ARRAY[stageIndex];
        const hasNextRoom = stageIndex < TARGET_ROOM_ARRAY.length - 1;

        const hasHeal = creep.getActiveBodyparts(HEAL) > 0;
        const hasAttack = creep.getActiveBodyparts(ATTACK) > 0;
        const hasRanged = creep.getActiveBodyparts(RANGED_ATTACK) > 0;

        const localThreat = findPriorityThreat(creep) || findHostileCreep(creep);
        let healUsedThisTick = false;

        // 0A. Immediate self-heal if hurt below 7/8 of max health
        if (hasHeal && creep.hits < creep.hitsMax * URGENT_HEAL_RATIO) {
            if (creep.heal(creep) === OK) {
                healUsedThisTick = true;
            }
        }

        // 0B. Immediate squad triage: if a teammate in the room is injured, move to and heal them
        if (hasHeal && !healUsedThisTick) {
            const injuredAlly = findInjuredTeammate(creep);
            if (injuredAlly) {
                creep.say('➕ Medic');
                const rangeToAlly = creep.pos.getRangeTo(injuredAlly);

                if (rangeToAlly <= 1) {
                    if (creep.heal(injuredAlly) === OK) {
                        healUsedThisTick = true;
                    }
                } else {
                    if (rangeToAlly <= 3) {
                        if (creep.rangedHeal(injuredAlly) === OK) {
                            healUsedThisTick = true;
                        }
                    }
                    smartMove(creep, injuredAlly, 1, false);
                }

                // Ranged attack can fire concurrently with heal/rangedHeal
                if (hasRanged && localThreat && creep.pos.inRangeTo(localThreat, 3)) {
                    creep.rangedAttack(localThreat);
                }

                // Dedicate movement & heal pipeline to stabilizing the injured teammate
                return;
            }
        }

        // Prevent melee attack() from overwriting creep.heal() on the same tick
        const canMeleeThisTick = hasAttack && !healUsedThisTick;

        const tryTopOffHeal = () => {
            if (!healUsedThisTick && hasHeal && creep.hits < creep.hitsMax) {
                if (creep.heal(creep) === OK) {
                    healUsedThisTick = true;
                }
            }
        };

        // 1. Always clear threats in the current physical room first
        if (localThreat) {
            creep.say(healUsedThisTick ? '🩹 COMBAT' : '🔥 CLEARING');
            const meleeUsed = executeCombat(creep, localThreat, canMeleeThisTick, hasRanged);
            if (!meleeUsed) {
                tryTopOffHeal();
            }
            return;
        }

        // 2. If already released for this wave at stageIndex, advance own roomIndex to stageIndex + 1
        if (
            hasNextRoom &&
            creep.memory.waveReleased === true &&
            creep.memory.waveStageIndex === stageIndex &&
            creep.memory.waveRoom === targetRoomName
        ) {
            const nextIndex = stageIndex + 1;
            const nextRoomName = TARGET_ROOM_ARRAY[nextIndex];
            creep.memory.roomIndex = nextIndex;
            creep.memory.waveReleased = false;
            creep.memory.waveStageIndex = null;
            creep.memory.waveId = null;
            creep.memory.waveRoom = null;

            creep.say(`➡️ ${nextRoomName}`);
            smartMove(creep, new RoomPosition(25, 25, nextRoomName), 20, canMeleeThisTick);
            tryTopOffHeal();
            return;
        }

        // 3. Travel to this creep's current targetRoomName if not yet there
        if (creep.room.name !== targetRoomName) {
            creep.say(`✈️ R${stageIndex}`);
            smartMove(creep, new RoomPosition(25, 25, targetRoomName), 20, canMeleeThisTick);
            tryTopOffHeal();
            return;
        }

        // 4. Creep is in targetRoomName and clear: form a wave of 3 before advancing to stageIndex + 1
        if (hasNextRoom) {
            const stageKey = `${stageIndex}:${targetRoomName}`;
            if (typeof Memory.vanguardStageWaveSeed[stageKey] !== 'number') {
                Memory.vanguardStageWaveSeed[stageKey] = 1;
            }

            if (
                creep.memory.waveStageIndex !== stageIndex ||
                creep.memory.waveRoom !== targetRoomName ||
                typeof creep.memory.waveId !== 'number'
            ) {
                creep.memory.waveStageIndex = stageIndex;
                creep.memory.waveRoom = targetRoomName;
                creep.memory.waveId = Memory.vanguardStageWaveSeed[stageKey];
                creep.memory.waveReleased = false;
            }

            const wavePeers = getVanguardsInRoom(targetRoomName).filter((c) => (
                c.memory.roomIndex === stageIndex &&
                c.memory.waveStageIndex === stageIndex &&
                c.memory.waveRoom === targetRoomName &&
                c.memory.waveId === creep.memory.waveId
            ));

            if (wavePeers.length >= REQUIRED_WAVE_QUORUM) {
                for (const member of wavePeers) {
                    member.memory.waveReleased = true;
                }
                Memory.vanguardStageWaveSeed[stageKey] += 1;
            }

            if (creep.memory.waveReleased === true) {
                const nextIndex = stageIndex + 1;
                const nextRoomName = TARGET_ROOM_ARRAY[nextIndex];
                creep.memory.roomIndex = nextIndex;
                creep.memory.waveReleased = false;
                creep.memory.waveStageIndex = null;
                creep.memory.waveId = null;
                creep.memory.waveRoom = null;

                creep.say(`➡️ ${nextRoomName}`);
                smartMove(creep, new RoomPosition(25, 25, nextRoomName), 20, canMeleeThisTick);
                tryTopOffHeal();
                return;
            }

            creep.say(`⏳ W${creep.memory.waveId} ${wavePeers.length}/${REQUIRED_WAVE_QUORUM}`);
            const controller = creep.room.controller;
            if (controller && !creep.pos.inRangeTo(controller, 4)) {
                smartMove(creep, controller, 4, canMeleeThisTick);
            }
            tryTopOffHeal();
            return;
        }

        // 5. Final room in TARGET_ROOM_ARRAY is clear; hold position near controller
        const controller = creep.room.controller;
        if (controller && !creep.pos.inRangeTo(controller, 3)) {
            creep.say('🛡️ Guard');
            smartMove(creep, controller, 3, canMeleeThisTick);
        }

        tryTopOffHeal();
    }
};