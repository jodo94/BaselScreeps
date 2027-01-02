const NameGenerator = require('creepNames');
const storageEnergyManagement = require('tick.storageEnergyManagement');

const MAX_CREEP_PARTS = 50;
const BODY_PART_COSTS = {
    [MOVE]: 50,
    [WORK]: 100,
    [CARRY]: 50,
    [ATTACK]: 80,
    [RANGED_ATTACK]: 150,
    [HEAL]: 250,
    [CLAIM]: 600,
    [TOUGH]: 10
};

function getBodyCost(body) {
    if (!Array.isArray(body)) {
        return Infinity;
    }
    let total = 0;
    for (let i = 0; i < body.length; i++) {
        total += BODY_PART_COSTS[body[i]] || 0;
    }
    return total;
}

function pushParts(body, partType, count) {
    const safeCount = Math.max(0, Math.floor(count));
    for (let i = 0; i < safeCount; i++) {
        if (body.length >= MAX_CREEP_PARTS) {
            break;
        }
        body.push(partType);
    }
}

function buildStandardLaborBody(energy, minUnits = 1, maxUnits = 16) {
    const unitCost = 200; // 1 CARRY (50) + 1 WORK (100) + 1 MOVE (50)
    const affordableUnits = Math.floor((Number.isFinite(energy) ? energy : 0) / unitCost);
    const maxSafeUnits = Math.min(maxUnits, Math.floor(MAX_CREEP_PARTS / 3));
    const units = Math.min(maxSafeUnits, affordableUnits);

    if (units < minUnits) {
        return [];
    }

    const body = [];
    pushParts(body, CARRY, units);
    pushParts(body, WORK, units);
    pushParts(body, MOVE, units);
    return body;
}

function buildReserveHarvesterBody(energy, maxStandardUnits = 16) {
    const safeEnergy = Number.isFinite(energy) ? energy : 0;
    if (safeEnergy < 200) {
        return [];
    }

    // Mirror a normal harvester's CARRY and MOVE counts (capped to leave room for up to 5 WORK)
    const standardUnits = Math.min(maxStandardUnits, Math.floor(safeEnergy / 200));
    const workCount = Math.min(5, Math.max(1, standardUnits));
    const remainingEnergy = Math.max(0, safeEnergy - workCount * 100);
    const carryMovePairs = Math.min(
        standardUnits,
        Math.floor(remainingEnergy / 100),
        Math.floor((MAX_CREEP_PARTS - workCount) / 2)
    );

    const carryCount = Math.max(1, carryMovePairs);
    const moveCount = Math.max(1, carryMovePairs);

    const body = [];
    pushParts(body, CARRY, carryCount);
    pushParts(body, WORK, workCount);
    pushParts(body, MOVE, moveCount);

    while (body.length > 0 && getBodyCost(body) > safeEnergy) {
        body.pop();
    }
    return body;
}

function buildFeederBody(rcl, energy, roomName) {
    const costWorkUnit = 100;
    const costCarryUnit = 100; // 50 CARRY + 50 MOVE
    const minFeederEnergy = costWorkUnit + costCarryUnit; // 200

    if (!Number.isFinite(energy) || energy < minFeederEnergy) {
        return [];
    }

    let currentEnergy = energy;
    let workCount = 1;
    let carryCount = 1;
    let moveCount = 1;
    currentEnergy -= minFeederEnergy;

    while (currentEnergy >= costCarryUnit && (workCount + carryCount + moveCount + 2) <= MAX_CREEP_PARTS) {
        carryCount += 1;
        moveCount += 1;
        currentEnergy -= costCarryUnit;
    }

    const finalWork = Math.max(1, workCount);
    const finalCarry = Math.max(1, carryCount);
    const finalMove = Math.max(1, moveCount);

    if (finalWork + finalCarry + finalMove > MAX_CREEP_PARTS) {
        return [];
    }

    const body = [];
    pushParts(body, WORK, finalWork);
    pushParts(body, CARRY, finalCarry);
    pushParts(body, MOVE, finalMove);
    return body;
}

function buildClaimerBody(energy) {
    const costClaimUnit = 600 + (50 * 4); // 800 (1 CLAIM + 4 MOVE)
    if (!Number.isFinite(energy) || energy < costClaimUnit) {
        return [];
    }

    let currentEnergy = energy;
    let claimCount = 0;
    let moveCount = 0;

    if (currentEnergy >= costClaimUnit && (claimCount + moveCount + 5) <= MAX_CREEP_PARTS) {
        claimCount += 1;
        moveCount += 4;
        currentEnergy -= costClaimUnit;
    }

    while (currentEnergy >= costClaimUnit && (claimCount + moveCount + 4) <= MAX_CREEP_PARTS) {
        moveCount += 4;
        currentEnergy -= costClaimUnit;
    }

    const body = [];
    pushParts(body, MOVE, moveCount);
    pushParts(body, CLAIM, claimCount);
    return body;
}

function buildCombatGuardBody(energy) {
    const costHealUnit = 250 + 50;   // 300
    const costAttackUnit = 80 + 50;  // 130
    const costRangedUnit = 150 + 50; // 200
    const costToughUnit = 10 + 50;   // 60
    const bundleCost = costHealUnit + costAttackUnit + costRangedUnit; // 630

    if (!Number.isFinite(energy) || energy < costAttackUnit) {
        return [];
    }

    let currentEnergy = energy;
    let healCount = 0;
    let attackCount = 0;
    let rangedCount = 0;
    let toughCount = 0;
    let moveCount = 0;

    if (currentEnergy >= costHealUnit && (healCount + attackCount + rangedCount + toughCount + moveCount + 2) <= MAX_CREEP_PARTS) {
        healCount += 1;
        moveCount += 1;
        currentEnergy -= costHealUnit;
    }

    if (currentEnergy >= costAttackUnit && (healCount + attackCount + rangedCount + toughCount + moveCount + 2) <= MAX_CREEP_PARTS) {
        attackCount += 1;
        moveCount += 1;
        currentEnergy -= costAttackUnit;
    }

    while (currentEnergy >= bundleCost && (healCount + attackCount + rangedCount + toughCount + moveCount + 6) <= MAX_CREEP_PARTS) {
        healCount += 1;
        attackCount += 1;
        rangedCount += 1;
        moveCount += 3;
        currentEnergy -= bundleCost;
    }

    while (currentEnergy >= costToughUnit && (healCount + attackCount + rangedCount + toughCount + moveCount + 2) <= MAX_CREEP_PARTS) {
        toughCount += 1;
        moveCount += 1;
        currentEnergy -= costToughUnit;
    }

    const body = [];
    pushParts(body, TOUGH, toughCount);
    pushParts(body, RANGED_ATTACK, rangedCount);
    pushParts(body, ATTACK, attackCount);
    pushParts(body, MOVE, moveCount);
    pushParts(body, HEAL, healCount);
    return body;
}

function buildStargateGuardBody(energy) {
    const costHealUnit = 250 + (50 * 2);   // 350
    const costAttackUnit = 80 + (50 * 2);  // 180
    const costRangedUnit = 150 + (50 * 2); // 250
    const bundleCost = costHealUnit + (2 * costRangedUnit); // 850

    if (!Number.isFinite(energy) || energy < costAttackUnit) {
        return [];
    }

    let currentEnergy = energy;
    let healCount = 0;
    let attackCount = 0;
    let rangedCount = 0;
    let moveCount = 0;

    if (currentEnergy >= costHealUnit && (healCount + attackCount + rangedCount + moveCount + 3) <= MAX_CREEP_PARTS) {
        healCount += 1;
        moveCount += 2;
        currentEnergy -= costHealUnit;
    }

    if (currentEnergy >= costAttackUnit && (healCount + attackCount + rangedCount + moveCount + 3) <= MAX_CREEP_PARTS) {
        attackCount += 1;
        moveCount += 2;
        currentEnergy -= costAttackUnit;
    }

    while (currentEnergy >= bundleCost && (healCount + attackCount + rangedCount + moveCount + 9) <= MAX_CREEP_PARTS) {
        healCount += 1;
        rangedCount += 2;
        moveCount += 6;
        currentEnergy -= bundleCost;
    }

    const body = [];
    pushParts(body, MOVE, moveCount);
    pushParts(body, RANGED_ATTACK, rangedCount);
    pushParts(body, ATTACK, attackCount);
    pushParts(body, HEAL, healCount);
    return body;
}

function buildDismantlerBody(energy) {
    // Minimum viable dismantler: 1 WORK (100) + 1 MOVE (50) = 150
    if (!Number.isFinite(energy) || energy < 150) {
        return [];
    }

    const maxUnits = Math.min(16, Math.floor(energy / 150));
    const workCount = Math.max(1, Math.min(25, Math.ceil(maxUnits / 2)));
    const moveCount = Math.max(1, Math.min(MAX_CREEP_PARTS - workCount, workCount));

    const body = [];
    pushParts(body, WORK, workCount);
    pushParts(body, MOVE, moveCount);
    return body;
}

function generateUniqueCreepName(baseName, roomName) {
    const roomMem = Memory.rooms && Memory.rooms[roomName];
    const epoch = (roomMem && (roomMem.Epoch ?? roomMem.epoch)) || 0;
    const prefix = `${baseName || 'Creep'}_${Game.time % 3000}_${epoch}`;
    if (!Game.creeps[prefix]) {
        return prefix;
    }
    for (let i = 1; i <= 20; i++) {
        const candidate = `${prefix}_${i}`;
        if (!Game.creeps[candidate]) {
            return candidate;
        }
    }
    return `${prefix}_${Math.floor(Math.random() * 10000)}`;
}

function resolveBody(spawn, rcl, energy, branchName, roleName, roomName, SMADSResult) {
    const storageState = storageEnergyManagement.get(roomName);
    const currentRCL = rcl;
    const baseParts = Math.min(16, Math.max(1, Math.floor((Number.isFinite(energy) ? energy : 0) / 200)));
    const capitalRoom = Memory.capitalRoom;
    let body = [];

    if (branchName === 'decoy') {
        body = [MOVE, MOVE, MOVE, RANGED_ATTACK, HEAL, ATTACK];
    } else if (roleName === 'feeder') {
        body = buildFeederBody(rcl, energy, roomName);
    } else if (roleName === 'reserveHarvester') {
        body = buildReserveHarvesterBody(energy, 16);
    } else if (branchName === 'military') {
        if (roleName === 'unionRecon') {
            body = [MOVE, MOVE, ATTACK];
        } else if (roleName === 'reserver' || roleName === 'claim') {
            body = buildClaimerBody(energy);
        } else if (roleName === 'dismantler' || roleName === 'VanguardDismantler') {
            body = buildDismantlerBody(energy);
        } else if (roleName === 'claimGuard' || roleName === 'unionGuard' || roleName === 'Vanguard') {
            body = buildCombatGuardBody(energy);
        }
    } else if (branchName === 'labor') {
        const isStandardLabor =
            roleName === 'harvester' ||
            roleName === 'pioneer' ||
            roleName === 'builder' ||
            roleName === 'extractor' ||
            roleName === 'retired' ||
            (roleName === 'broker' && roomName === capitalRoom) ||
            (roleName === 'upgrader' && currentRCL === 8 && storageState === 0);

        if (isStandardLabor) {
            body = buildStandardLaborBody(energy, 1, 16);
        } else if (roleName === 'upgrader' && currentRCL === 8 && storageState === 1) {
            body = buildStandardLaborBody(energy, 1, Math.max(1, Math.floor(baseParts / 4)));
        } else if (roleName === 'upgrader' && currentRCL < 8) {
            const maxLowRclUnits = storageState === 1
                ? Math.max(1, Math.floor(baseParts / 4))
                : Math.max(1, Math.floor(baseParts / 2));
            body = buildStandardLaborBody(energy, 1, maxLowRclUnits);
        }
    } else if (branchName === 'stargate') {
        if (roleName === 'reserver' || roleName === 'claim') {
            body = buildClaimerBody(energy);
        } else if (roleName === 'guard') {
            body = buildStargateGuardBody(energy);
        } else if (roleName === 'pioneer') {
            body = buildStandardLaborBody(energy, 1, Math.max(1, Math.floor(baseParts / 3)));
        }
    }

    if (!Array.isArray(body) || body.length === 0 || body.length > MAX_CREEP_PARTS) {
        return [];
    }

    if (spawn && spawn.room && getBodyCost(body) > spawn.room.energyAvailable) {
        if (branchName === 'labor' && roleName === 'reserveHarvester') {
            const fallback = buildReserveHarvesterBody(spawn.room.energyAvailable, 16);
            return fallback.length > 0 ? fallback : [];
        }
        if (branchName === 'labor' && (roleName === 'harvester' || roleName === 'pioneer' || roleName === 'builder')) {
            const fallback = buildStandardLaborBody(spawn.room.energyAvailable, 1, 16);
            return fallback.length > 0 ? fallback : [];
        }
        return [];
    }

    return body;
}

module.exports = function() {
    if (typeof StructureSpawn.prototype.createCustomCreep === 'function') {
        return;
    }

    StructureSpawn.prototype.createCustomCreep = function(rcl, energy, branchName, roleName, roomName, repairState, SMADSResult, extraMemory) {
        if (!this || this.spawning) {
            return ERR_BUSY;
        }
        if (!roomName || typeof branchName !== 'string' || typeof roleName !== 'string') {
            return ERR_INVALID_ARGS;
        }

        let creepName = NameGenerator.getRandomName();
        if (branchName === 'stargate') {
            creepName = `${branchName}${roleName}`;
        }

        const body = resolveBody(this, rcl, energy, branchName, roleName, roomName, SMADSResult);
        if (!Array.isArray(body) || body.length === 0 || body.length > MAX_CREEP_PARTS) {
            if (branchName === 'labor' && roleName === 'feeder') {
                return ERR_NOT_ENOUGH_ENERGY;
            }
            if (this.room && this.room.energyAvailable < 150) {
                return ERR_NOT_ENOUGH_ENERGY;
            }
            return ERR_INVALID_ARGS;
        }

        const startToken = branchName === 'military' ? 1 : 0;
        const roomMem = Memory.rooms && Memory.rooms[roomName];
        const epoch = (roomMem && (roomMem.Epoch ?? roomMem.epoch)) || 0;
        const uniqueName = generateUniqueCreepName(creepName, roomName);

        const memory = {
            branch: branchName,
            role: roleName,
            working: false,
            dfsToken: startToken,
            birthTime: Game.time,
            homeRoom: roomName,
            workingRoom: roomName,
            epoch,
            Epoch: epoch,
            light: 'red'
        };
        if (!Memory.rooms) {
            Memory.rooms = {};
        }
        if (!Memory.rooms[roomName]) {
            Memory.rooms[roomName] = {};
        }
        if (Memory.rooms[roomName].spawnState === undefined) {
            Memory.rooms[roomName].spawnState = 1;
        }
        Memory.rooms[roomName].spawnState = 1;
        return this.spawnCreep(body, uniqueName, { memory });
    };
};