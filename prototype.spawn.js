const NameGenerator = require('creepNames');
const storageEnergyManagement = require('tick.storageEnergyManagement');

const MAX_CREEP_PARTS = 50;

function pushParts(body, partType, count) {
    const safeCount = Math.max(0, Math.floor(count));
    for (let i = 0; i < safeCount; i++) {
        body.push(partType);
    }
}

function buildFeederBody(energy, roomName) {
    const costWorkUnit = 100;
    const costCarryUnit = 100; // 50 CARRY + 50 MOVE
    const minFeederEnergy = costWorkUnit + costCarryUnit; // 200

    if (energy < minFeederEnergy) {
        return null;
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

    const denominator = (Game.shard.name === 'shard3' && roomName === Memory.fatherRoom) ? 1 : 1.5;
    const finalWork = Math.max(1, workCount);
    const finalCarry = Math.max(1, Math.ceil(carryCount / denominator));
    const finalMove = Math.max(1, Math.ceil(moveCount / denominator));

    if (finalWork + finalCarry + finalMove > MAX_CREEP_PARTS) {
        return null;
    }

    const body = [];
    pushParts(body, WORK, finalWork);
    pushParts(body, CARRY, finalCarry);
    pushParts(body, MOVE, finalMove);
    return body;
}

function buildClaimerBody(energy) {
    const costClaimUnit = 600 + (50 * 4); // 800 (1 CLAIM + 4 MOVE)
    if (energy < costClaimUnit) {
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

    if (currentEnergy >= costRangedUnit && (healCount + attackCount + rangedCount + moveCount + 3) <= MAX_CREEP_PARTS) {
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

function buildUpgraderBody(energy, SMADSResult) {
    if (energy < 200) {
        return [];
    }

    let currentEnergy = energy;
    let workCount = 1;
    let carryCount = 1;
    let moveCount = 1;
    currentEnergy -= 200;

    const blockCost = 500;
    while (currentEnergy >= blockCost && (workCount + carryCount + moveCount + 6) <= MAX_CREEP_PARTS) {
        workCount += 4;
        carryCount += 1;
        moveCount += 1;
        currentEnergy -= blockCost;
    }

    while (currentEnergy >= 100 && (workCount + carryCount + moveCount + 1) <= MAX_CREEP_PARTS) {
        workCount += 1;
        currentEnergy -= 100;
    }

    let toggle = true;
    while (currentEnergy >= 50 && (workCount + carryCount + moveCount + 1) <= MAX_CREEP_PARTS) {
        if (toggle) {
            carryCount += 1;
        } else {
            moveCount += 1;
        }
        toggle = !toggle;
        currentEnergy -= 50;
    }

    const denominator = SMADSResult > 10 ? 2 : 1;
    const finalWork = Math.max(1, Math.ceil(workCount / (2 * denominator)));
    const totalParts = finalWork + carryCount + moveCount;
    if (totalParts > MAX_CREEP_PARTS) {
        return [];
    }

    const body = [];
    pushParts(body, WORK, finalWork);
    pushParts(body, CARRY, carryCount);
    pushParts(body, MOVE, moveCount);
    return body;
}

module.exports = function() {
    StructureSpawn.prototype.createCustomCreep = function(rcl, energy, branchName, roleName, roomName, repairState, SMADSResult) {
        const storageState = storageEnergyManagement.get(roomName);
        const currentRCL = rcl;
        let startToken = 0;
        let creepName = NameGenerator.getRandomName();
        const capitalRoom = Memory.capitalRoom;

        const baseParts = Math.min(16, Math.floor(energy / 200));
        const moveParts = baseParts;
        let body = [];

        if (branchName === 'decoy') {
            body = [MOVE, MOVE, MOVE, RANGED_ATTACK, HEAL, ATTACK];
        } else if (roleName === 'feeder') {
            const feederBody = buildFeederBody(energy, roomName);
            if (!feederBody) {
                return ERR_NOT_ENOUGH_ENERGY;
            }
            body = feederBody;
        } else if (branchName === 'military') {
            startToken = 1;
            if (roleName === 'unionRecon') {
                body = [MOVE, MOVE, ATTACK];
            } else if (roleName === 'reserver' || roleName === 'claim') {
                body = buildClaimerBody(energy);
            } else if (roleName === 'dismantler' || roleName === 'VanguardDismantler') {
                pushParts(body, TOUGH, Math.ceil(baseParts / 16));
                pushParts(body, WORK, baseParts / 8);
                pushParts(body, MOVE, baseParts / 2);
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
                pushParts(body, CARRY, baseParts);
                pushParts(body, WORK, baseParts);
                pushParts(body, MOVE, Math.ceil(moveParts));
            } else if (roleName === 'upgrader' && currentRCL === 8 && storageState === 1) {
                pushParts(body, CARRY, baseParts / 4);
                pushParts(body, WORK, baseParts / 4);
                pushParts(body, MOVE, Math.ceil(moveParts / 4));
            } else if (roleName === 'upgrader' && currentRCL < 8) {
                body = buildUpgraderBody(energy, SMADSResult);
            }
        } else if (branchName === 'stargate') {
            creepName = `${branchName}${roleName}`;
            if (roleName === 'reserver' || roleName === 'claim') {
                body = buildClaimerBody(energy);
            } else if (roleName === 'guard') {
                body = buildStargateGuardBody(energy);
            } else if (roleName === 'pioneer') {
                pushParts(body, CARRY, baseParts / 3);
                pushParts(body, WORK, baseParts / 3);
                pushParts(body, MOVE, baseParts);
            }
        }

        if (!Array.isArray(body) || body.length === 0 || body.length > MAX_CREEP_PARTS) {
            return ERR_INVALID_ARGS;
        }

        const epoch = (Memory.rooms && Memory.rooms[roomName] && Memory.rooms[roomName].Epoch) || 0;
        const uniqueName = `${creepName}${Game.time % 3000}${epoch}`;

        return this.spawnCreep(body, uniqueName, {
            memory: {
                branch: branchName,
                role: roleName,
                working: false,
                dfsToken: startToken,
                birthTime: Game.time,
                homeRoom: roomName,
                workingRoom: roomName,
                light: 'red'
            }
        });
    };
};