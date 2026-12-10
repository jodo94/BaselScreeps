/*
- Module: Run.Midwife
- Description: Main spawning logic controller.
 *
- Usage:
- var mod = require('run.Midwife');
- mod.run(room, roomName, spawn, spawnsInRoom, energy, discretionaryEnergy, currentRCL, bucket);
 */

// ====================================================================
// IMPORTS
// ====================================================================
require('prototype.spawn')();
const Epoch = require('tick.Epoch');
const SMADS = require('SMADS');
const SMADSextractor = require('SMADS.extractor');
const SMAWTH = require('SMAWTH');
const MarketData = require('MarketData');
const storageEnergyManagement = require('tick.storageEnergyManagement');
const spawnEnergyManagement = require('tick.spawnEnergyManagement');
const defenseModeTick = require('tick.defenseMode');
const repairManagement = require('tick.repairManagement');
const constructionManagement = require('tick.constructionManagement');
const CharlieScore = require('CharlieScore');
const terminalEnergyManagement = require('tick.terminalEnergyManagement');
const decayAnalyzer = require('tick.decayAnalyzer');
const towerEnergyManagement = require('tick.towerEnergyManagement');
const isLocalMineralProfitable = require('tick.isLocalMineralProfitable');
const isHarvestingExhaustingCPU = require('tick.isHarvestingExhaustingCPU');
const resolutionManagement = require('tick.resolutionManagement');

const PIONEERS_PER_CLAIM_ROOM = 2;
const ROUND_ROBIN_CLAIM_ROOMS = true; // Set to false to shift/remove instead of cycling to the back

// ====================================================================
// HELPER FUNCTIONS
// ====================================================================

/**
- Checks whether any spawn in the room is currently spawning a specific role.
 */
function isRoleSpawning(spawnsInRoom, role) {
    return spawnsInRoom.some(
        s => s.spawning && Game.creeps[s.spawning.name].memory.role === role
    );
}

/**
- Rotates Memory.claimRoom once enough pioneers have been spawned for the current head room.
 */
function advanceClaimRoomAfterPioneerSpawn() {
    if (!Array.isArray(Memory.claimRoom) || Memory.claimRoom.length === 0) {
        Memory.claimRoomName = null;
        return;
    }

    if (!Memory.claimRoomPioneerCount || typeof Memory.claimRoomPioneerCount !== 'object') {
        Memory.claimRoomPioneerCount = {};
    }

    const currentRoom = Memory.claimRoom[0];
    const nextCount = (Memory.claimRoomPioneerCount[currentRoom] || 0) + 1;

    if (nextCount >= PIONEERS_PER_CLAIM_ROOM) {
        delete Memory.claimRoomPioneerCount[currentRoom];
        const completedRoom = Memory.claimRoom.shift();
        if (ROUND_ROBIN_CLAIM_ROOMS && completedRoom && !Memory.claimRoom.includes(completedRoom)) {
            Memory.claimRoom.push(completedRoom);
        }
    } else {
        Memory.claimRoomPioneerCount[currentRoom] = nextCount;
    }

    Memory.claimRoomName = Memory.claimRoom[0] || null;
    if (Memory.claimRoom.length === 0) {
        Memory.needPioneer = 0;
    }
}

/**
- Aggregates creep counts and harvester TTL metrics for the room.
 */
function getCreepCensus(roomName, spawnsInRoom) {
    const sizeOfLaborForce = _.sum(Game.creeps, c =>
        c.memory.branch === 'labor' &&
        (c.memory.role === 'harvester' || c.memory.role === 'pioneer') &&
        c.room.name === roomName
    );

    const roleCounts = {
        feeder: 0,
        harvester: 0,
        builder: 0,
        upgrader: 0,
        extractor: 0,
        pioneer: 0
    };

    let youngestLaborTtl = 0;

    for (const name in Game.creeps) {
        const creep = Game.creeps[name];
        if (creep.memory.homeRoom === roomName) {
            const role = creep.memory.role;
            roleCounts[role] = (roleCounts[role] || 0) + 1;

            if (role === 'harvester' && creep.ticksToLive > youngestLaborTtl) {
                youngestLaborTtl = creep.ticksToLive;
            }
        }
    }

    const spawning = {
        harvester: isRoleSpawning(spawnsInRoom, 'harvester'),
        upgrader: isRoleSpawning(spawnsInRoom, 'upgrader'),
        builder: isRoleSpawning(spawnsInRoom, 'builder'),
        feeder: isRoleSpawning(spawnsInRoom, 'feeder'),
        extractor: isRoleSpawning(spawnsInRoom, 'extractor')
    };

    if (spawning.harvester) {
        youngestLaborTtl = 1500;
    }

    return {
        sizeOfLaborForce,
        youngestLaborTtl,
        counts: roleCounts,
        spawning
    };
}

/**
- Gathers room structure states, external module states, and link configurations.
 */
function getRoomState(room, roomName, currentRCL) {
    const roomMemory = Memory.rooms[roomName];

    const rcl = currentRCL;
    const defenseMode = roomMemory.defenseMode || 0;
    const epoch = roomMemory.Epoch || 0;
    const hasLinks = roomMemory.hasLinks || 0;

    const towerState = towerEnergyManagement.get(roomName);
    const storageState = storageEnergyManagement.get(roomName);
    const spawnState = spawnEnergyManagement.get(roomName);
    const repairState = repairManagement.get(roomName);
    const siteState = constructionManagement.get(roomName);

    const structuresNeedingEnergy = room.find(FIND_MY_STRUCTURES, {
        filter: s =>
            (s.structureType === STRUCTURE_SPAWN || s.structureType === STRUCTURE_EXTENSION) &&
            s.energy < s.energyCapacity
    });

    const containers = room.find(FIND_STRUCTURES, {
        filter: s => s.structureType === STRUCTURE_CONTAINER
    });
    const fullContainers = containers.filter(
        c => c.store.getFreeCapacity(RESOURCE_ENERGY) === 0
    );

    const links = room.find(FIND_STRUCTURES, {
        filter: s => s.structureType === STRUCTURE_LINK
    });
    const rclLink = links.filter(
        l =>
            room.controller &&
            l.pos.inRangeTo(room.controller, 4) &&
            l.store.getUsedCapacity(RESOURCE_ENERGY) >= 1
    );

    const sources = room.find(FIND_SOURCES);
    const activeSourceExists = sources.some(source => source.energy > 750);
    const sourceExists = sources.length > 0;

    const masterLinkId = roomMemory.masterLinkId;
    const masterLink = masterLinkId ? Game.getObjectById(masterLinkId) : null;
    const masterLinkFull = masterLink
        ? masterLink.store.getUsedCapacity(RESOURCE_ENERGY) > 0
        : false;

    const isDefenseMaxed = SMAWTH.isMaxed(roomName);

    let ticksToTravel;
    if (!roomMemory.ticksToTravelToTargetRoom) {
        roomMemory.ticksToTravelToTargetRoom = 500;
        ticksToTravel = 500;
    } else {
        ticksToTravel = roomMemory.ticksToTravelToTargetRoom;
    }

    return {
        rcl,
        defenseMode,
        epoch,
        hasLinks,
        towerState,
        storageState,
        spawnState,
        repairState,
        siteState,
        structuresNeedingEnergy,
        containers,
        fullContainers,
        links,
        rclLink,
        sources,
        activeSourceExists,
        sourceExists,
        masterLinkFull,
        isDefenseMaxed,
        ticksToTravel
    };
}

/**
- Computes intended retirement age based on room workload, RCL, and wall metrics.
 */
function calculateRetirementAge(
    room,
    rcl,
    matingAge,
    numBodyParts,
    repairState,
    siteState,
    SMAWTHDeltaEra,
    numberOfUpgraders,
    isSpawningUpgraders,
    downgradeFactor
) {
    const workloadExponent = repairState + siteState + siteState + Memory.needPioneer;
    let retirementAge = Math.floor((matingAge - numBodyParts * 9) / (1.33 ** workloadExponent));

    if (retirementAge > 500) {
        retirementAge = 500;
    }

    if (
        retirementAge < 250 &&
        matingAge > 250 &&
        Memory.needClaim != 1 &&
        SMAWTHDeltaEra > 1000000 &&
        repairState < 10
    ) {
        retirementAge = 250;
    }

    if (matingAge < retirementAge && retirementAge < 500) {
        retirementAge = matingAge;
    }

    const hasActiveWorkload =
        SMAWTHDeltaEra < 0 ||
        repairState > 4 ||
        siteState != 0 ||
        ((isSpawningUpgraders || numberOfUpgraders > 0) && rcl == 8) ||
        rcl > 7;

    // Scales proportionally with downgradeFactor (5,000 * rcl at 7 estates; minimum 800 * rcl floor)
    const safeRetirementDowngradeBuffer = Math.max(800, downgradeFactor - 1000) * rcl;
    if (retirementAge < 150) {
        retirementAge = 150;
    }

    if (hasActiveWorkload || (numberOfUpgraders == 1 && rcl == 8)) {
        retirementAge = 0;
    }

    return retirementAge;
}

/**
- Evaluates whether the room meets all criteria to spawn a mineral extractor creep.
 */
function evaluateExtractorEligibility(room, roomName, rcl, numberOfExtractors) {
    const terminalExists = room.terminal !== undefined;

    const minerals = room.find(FIND_MINERALS);
    const mineralTarget = minerals.length > 0 ? minerals[0] : null;
    const hasExtractableMinerals = Boolean(mineralTarget && mineralTarget.mineralAmount > 0);

    const hasExtractorStructure =
        room.find(FIND_STRUCTURES, {
            filter: s => s.structureType === STRUCTURE_EXTRACTOR
        }).length > 0;

    const isMineralProfitable = isLocalMineralProfitable.get(roomName);

    return (
        terminalExists &&
        hasExtractableMinerals &&
        hasExtractorStructure &&
        isMineralProfitable &&
        rcl > 5 &&
        numberOfExtractors < 1
    );
}

/**
- Computes labor force limits, spawning age thresholds, and composite economic flags.
 */
function calculateEconomicMetrics(room, roomName, energy, state, census) {
    const resolution = resolutionManagement.get();
    const smawthLimit = resolution.smawthDeltaLimit;
    const downgradeFactor = resolution.downgradeFactor;

    const SMADSResult = SMADS.get(roomName);
    const NaturalSMADS = SMADS.getNaturalSMADS(roomName);
    const SMAWTHResult = SMAWTH.latest(roomName);
    const SMAWTHDeltaEra = SMAWTH.DeltaEra(roomName);

    let numBodyParts = Math.floor(energy / 200);
    if (numBodyParts > 16) numBodyParts = 16;
    if (numBodyParts < 1) numBodyParts = 1;

    let maxLFS = ((1 - (2 * SMADSResult) / (25 + 2 * SMADSResult)) ** -1) * (11 / numBodyParts);
    if (maxLFS > 2) maxLFS = 2;
    if (state.rcl < 6) {
        maxLFS++;
    }

    const DSMax = Math.ceil(SMADS.maxVal(roomName));
    let matingAge = Math.floor(1500 - 1500 / maxLFS + numBodyParts * 9) + NaturalSMADS;
    if (matingAge < 0) {
        matingAge = 2;
    }

    const intendedRetirementAge = calculateRetirementAge(
        room,
        state.rcl,
        matingAge,
        numBodyParts,
        state.repairState,
        state.siteState,
        SMAWTHDeltaEra,
        census.counts.upgrader,
        census.spawning.upgrader,
        downgradeFactor
    );

    const terminalState = terminalEnergyManagement.get(roomName);

    if (state.links.length >= 2 && state.rclLink.length >= 1) {
        if (Memory.rooms[roomName].hasLinks != 1) {
            Memory.rooms[roomName].hasLinks = 1;
        }
    }

    const shouldSpawnExtractorCreep = evaluateExtractorEligibility(
        room,
        roomName,
        state.rcl,
        census.counts.extractor
    );

    // Synchronize memory states
    if (!Memory.rooms[roomName].retirementAge) {
        Memory.rooms[roomName].retirementAge = 0;
    }
    if (Memory.rooms[roomName].retirementAge != intendedRetirementAge) {
        Memory.rooms[roomName].retirementAge = intendedRetirementAge;
    }

    if (Memory.globalNumberOfPioneers === undefined) {
        Memory.globalNumberOfPioneers = 0;
    }
    const activeClaimRoom = Array.isArray(Memory.claimRoom) && Memory.claimRoom.length > 0
        ? Memory.claimRoom[0]
        : Memory.claimRoomName;

    if (activeClaimRoom && roomName === activeClaimRoom) {
        Memory.globalNumberOfPioneers = census.counts.pioneer;
    }

    const isFeederRequired = census.counts.feeder < 1 && !census.spawning.feeder;
    const areContainersSaturated =
        (state.containers.length > 1 && state.fullContainers.length >= 1) ||
        state.masterLinkFull ||
        terminalState == 1 ||
        state.towerState == 1;
    const isEconomyCritical =
        (SMAWTHDeltaEra <= smawthLimit && !state.isDefenseMaxed) ||
        state.towerState == 1 ||
        state.storageState == 1 ||
        state.rcl < 8 ||
        state.defenseMode > 5;
    const requiresLinkProcessing =
        state.masterLinkFull &&
        ((matingAge > 144 && state.siteState < 1) ||
            SMADSResult / NaturalSMADS > 0.33 ||
            NaturalSMADS > 11);

    return {
        SMADSResult,
        NaturalSMADS,
        SMAWTHResult,
        SMAWTHDeltaEra,
        numBodyParts,
        maxLFS,
        DSMax,
        matingAge,
        intendedRetirementAge,
        terminalState,
        shouldSpawnExtractorCreep,
        isFeederRequired,
        areContainersSaturated,
        isEconomyCritical,
        requiresLinkProcessing,
        downgradeFactor,
        smawthLimit
    };
}

/**
- Handles expansion spawning (Pioneers, Claimers, ClaimGuards) for the designated motherRoom.
 */
function handleMotherRoomSpawning(activeSpawn, spawnsInRoom, roomName, rcl, energy, discretionaryEnergy) {
    if (Memory.needPioneer == 1) {
        const isSpawningPioneer = isRoleSpawning(spawnsInRoom, 'pioneer');
        if (Memory.globalNumberOfPioneers < 2 && !isSpawningPioneer) {
            const status = activeSpawn.createCustomCreep(rcl, energy, 'labor', 'pioneer', roomName);
            if (status === OK) {
                advanceClaimRoomAfterPioneerSpawn();
            }
        }
    } else if (Memory.needClaim == 1 && roomName == Memory.motherRoom) {
        const numberOfClaims = _.sum(
            Game.creeps,
            c => c.memory.role === 'claim' && c.memory.homeRoom === roomName
        );
        const numberOfClaimGuards = _.sum(
            Game.creeps,
            c => c.memory.role === 'claimGuard' && c.memory.homeRoom === roomName
        );

        const isSpawningClaim = isRoleSpawning(spawnsInRoom, 'claim');
        const isSpawningClaimGuard = isRoleSpawning(spawnsInRoom, 'claimGuard');

        if (numberOfClaimGuards < 1 && !isSpawningClaimGuard) {
            activeSpawn.createCustomCreep(rcl, discretionaryEnergy, 'military', 'claimGuard', roomName);
        } else if (numberOfClaims < 1 && !isSpawningClaim) {
            activeSpawn.createCustomCreep(rcl, discretionaryEnergy, 'military', 'claim', roomName);
        }
    }
}

/**
- Handles emergency decoy/guard spawning during high defense states.
 */
function handleDefenseSpawning(activeSpawn, room, roomName, defenseMode, energy) {
    const numberOfDecoys = _.sum(
        Game.creeps,
        c => c.memory.branch === 'decoy' && c.room.name === roomName
    );
    if (defenseMode > 9 && numberOfDecoys < 1) {
        const role = Math.random() * 100 >= 50 ? 'guard' : 'decoy';
        activeSpawn.createCustomCreep(
            room.controller ? room.controller.level : 8,
            energy,
            'decoy',
            role,
            roomName
        );
    }
}

function handleOffensiveSpawning(activeSpawn, spawnsInRoom, roomName, rcl, energy, discretionaryEnergy) {
    if (Memory.globalNumberOfVanguards < 8) {
        if (Math.random() > 0.5) {
            activeSpawn.createCustomCreep(rcl, discretionaryEnergy, 'military', 'Vanguard', roomName);
        } else {
            activeSpawn.createCustomCreep(rcl, discretionaryEnergy, 'decoy', 'Vanguard', roomName);
        }
    }
}

/**
- Evaluates spawning priorities in strict sequence and dispatches creep creation.
 */
function executeSpawningPriority(
    activeSpawn,
    spawnsInRoom,
    room,
    roomName,
    energy,
    discretionaryEnergy,
    state,
    census,
    metrics
) {
    const { rcl, defenseMode, hasLinks, storageState, spawnState, repairState, siteState, isDefenseMaxed } = state;
    const { counts, spawning, sizeOfLaborForce, youngestLaborTtl } = census;
    const {
        SMADSResult,
        SMAWTHDeltaEra,
        maxLFS,
        matingAge,
        terminalState,
        shouldSpawnExtractorCreep,
        isFeederRequired,
        areContainersSaturated,
        isEconomyCritical,
        downgradeFactor,
        smawthLimit
    } = metrics;

    const shouldSpawnHarvester =
        rcl > 2 &&
        youngestLaborTtl <= matingAge &&
        (rcl < 8 ||
            ((terminalState != 1 ||
            storageState == 1) ||
            (isFeederRequired && !isHarvestingExhaustingCPU.get(roomName))));

    const shouldSpawnFeeder = isFeederRequired && (areContainersSaturated || isEconomyCritical);

    const shouldSpawnExtractor = shouldSpawnExtractorCreep && !spawning.extractor;

    const shouldSpawnBuilder =
        (siteState > 0) &&
        counts.builder < 1 &&
        !spawning.builder;

    const shouldSpawnRcl8Upgrader =
        counts.upgrader < 1 &&
        !spawning.upgrader &&
        (rcl === 8 || hasLinks === 1) &&
        ((storageState == 0 && terminalState == 1 && (isDefenseMaxed || (SMAWTHDeltaEra >= 0.75 * smawthLimit && storageState == 0 && Memory.linearResolutionScale <= 1))) ||
            room.controller.ticksToDowngrade < downgradeFactor * rcl);

    const shouldSpawnStandardUpgrader =
        rcl < 8 &&
        rcl > 2 &&
        ((counts.feeder > 0 &&
        !spawning.upgrader &&
        SMAWTHDeltaEra >= Math.min(smawthLimit, 200000) &&
        defenseMode <= 5) ||
        room.controller.ticksToDowngrade < downgradeFactor * rcl) &&
        counts.upgrader < 1;

    if (shouldSpawnHarvester) {
        const allocatedEnergy = sizeOfLaborForce < 1 ? discretionaryEnergy : energy;
        activeSpawn.createCustomCreep(rcl, allocatedEnergy, 'labor', 'harvester', roomName);
    } else if (shouldSpawnFeeder) {
        activeSpawn.createCustomCreep(rcl, energy, 'labor', 'feeder', roomName, repairState, SMADSResult);
    } else if (shouldSpawnExtractor) {
        activeSpawn.createCustomCreep(rcl, energy, 'labor', 'extractor', roomName);
    } else if (shouldSpawnBuilder) {
        activeSpawn.createCustomCreep(rcl, energy, 'labor', 'builder', roomName);
    } else if (shouldSpawnRcl8Upgrader) {
        activeSpawn.createCustomCreep(rcl, discretionaryEnergy, 'labor', 'upgrader', roomName);
    } else if (shouldSpawnStandardUpgrader) {
        activeSpawn.createCustomCreep(rcl, energy, 'labor', 'upgrader', roomName);
    } else if (Memory.atWar == 1 && Memory.fatherRoom == roomName && sizeOfLaborForce > 0) {
        handleOffensiveSpawning(activeSpawn, spawnsInRoom, roomName, rcl, energy, discretionaryEnergy);
    } else if (roomName == Memory.motherRoom && rcl > 5 && spawnState < 1) {
        handleMotherRoomSpawning(activeSpawn, spawnsInRoom, roomName, rcl, energy, discretionaryEnergy);
    } else if (defenseMode >= 10) {
        //handleDefenseSpawning(activeSpawn, roomName, defenseMode);
    }
}

/**
- Outputs periodic and debug-mode telemetry to the console.
 */
function logDiagnostics(room, roomName, energy, state, census, metrics) {
    const debugMode = Memory.debug;
    const { rcl, defenseMode, epoch, containers, fullContainers, storageState, spawnState, siteState } = state;
    const { counts, spawning, sizeOfLaborForce, youngestLaborTtl } = census;
    const { SMADSResult, NaturalSMADS, SMAWTHDeltaEra, numBodyParts, maxLFS, matingAge, terminalState } = metrics;

    if (Game.time % 300 == 0 || debugMode == 1 || debugMode == -1) {
        const timeTilNextEpoch = 3600 - (Game.time % 3600);
        const SMAWTHcount = SMAWTH.count(roomName);

        console.log("------------------------------------------------------");
        console.log(`Room: ${room.name} | ID Hash: ${parseInt(room.name, 29) % 290040000}`);

        const feederCondition =
            ((containers.length > 1 && fullContainers.length === containers.length) ||
                (defenseMode >= 1 && storageState < 1)) &&
            counts.feeder < Math.ceil(SMADSResult / 20) &&
            !spawning.feeder;

        console.log(
            `Feeder Condition Met: ${feederCondition} | numOfFeeders: ${counts.feeder} | SizeOfFeeders: ${Math.ceil(SMADSResult / 20)}`
        );
        console.log(
            `Energy: ${energy} | RCL: ${rcl} | CPU: ${Game.cpu.getUsed().toFixed(2)} | EPOCH: ${epoch} | Next in: ${timeTilNextEpoch} ticks (~${((timeTilNextEpoch * 3) / 3600).toFixed(2)} hrs)`
        );

        console.log("--- Labor Metrics ---");
        console.log(
            `LFS: ${sizeOfLaborForce} | Max LFS: ${maxLFS.toFixed(2)} (Ceil: ${Math.ceil(maxLFS)}) | Youngest Labor TTL: ${youngestLaborTtl} | Mating Age: ${matingAge} | RetirementAge: ${Memory.rooms[roomName].retirementAge} | SMADSResult: ${SMADSResult.toFixed(1)} | NaturalSMADS:  ${NaturalSMADS.toFixed(1)}`
        );

        console.log(
            `--- Economic Metrics --- = WTH Era Change (millions): ${(SMAWTHDeltaEra / 1000000).toFixed(1)} | Num. of Walls/Ramparts: ${SMAWTHcount.toFixed(1)} | Per Wall Era Change (thousands): ${SMAWTH.DeltaEraPerWall(roomName).toFixed(1)} |  Decay rate per DeltaEra: ${57600 * Math.ceil(decayAnalyzer.get(roomName))} | Charlie-Score: ${CharlieScore.get(roomName, SMAWTHDeltaEra, SMADSResult)}`
        );

        console.log(
            `--- State Flags -------- = BodyParts: ${numBodyParts} | SpawnState: ${spawnState} | StorageState: ${storageState} | RepairState: ${repairManagement.get(roomName)} | DefenseMode: ${defenseMode} | SiteState ${siteState} `
        );
    }

    if (debugMode == 'smads' || debugMode == 'SMADS') {
        console.log("__________________________________________");
        console.log(` Room: ${room.name}`);
        console.log(
            ` SMADSResult: ${SMADSResult.toFixed(1)} | Natural SMADS: ${NaturalSMADS.toFixed(1)} | Difference:  ${(SMADSResult - NaturalSMADS).toFixed(1)} | RATIO:  ${(SMADSResult / NaturalSMADS).toFixed(1)}`
        );
    }

    if (debugMode == 'terminal' || debugMode == 'Terminal') {
        console.log("__________________________________________");
        console.log(` Room: ${room.name}`);
        console.log(` Terminal State : ${terminalState}`);
    } else if (debugMode == 'tower') {
        console.log("__________________________________________");
        console.log(` Room: ${room.name}`);
        console.log(` towerState: ${towerEnergyManagement.get(roomName).toFixed(0)}`);
    } else if (debugMode == 'nuker') {
        const nukerManagement = require('tick.NukerManagement');
        const nukerEnergyManagement = require('tick.NukerEnergyManagement');
        console.log("__________________________________________");
        console.log(` Room: ${room.name}`);
        console.log(` Nuker need Ghodium? ${nukerManagement.get(roomName).toFixed(0)}`);
        console.log(` Nuker need Energy? ${nukerEnergyManagement.get(roomName).toFixed(0)}`);
    } else if (debugMode == 'trade') {
        traderLedger.report();
    }
}

// ====================================================================
// MAIN MODULE EXPORT
// ====================================================================

module.exports = {
    /**
- Main spawning logic function.
- @param {Room} room - The room object.
- @param {string} roomName - The name of the room.
- @param {StructureSpawn} primarySpawn - The passed primary spawn (may be overridden).
- @param {StructureSpawn[]} spawnsInRoom - Array of all spawns in the room.
- @param {number} energy - Current available energy.
- @param {number} discretionaryEnergy - Total energy capacity.
- @param {number} currentRCL - Room Controller Level.
- @param {number} bucket - Current CPU bucket.
     */
    run: function(room, roomName, primarySpawn, spawnsInRoom, energy, discretionaryEnergy, currentRCL, bucket) {
        // 0. Validation & Setup
        if (!room) {
            console.log(`[Midwife] Error: Room "${roomName}" not found or no vision.`);
            return null;
        }

        if (Memory.rooms[roomName].Epoch === undefined) {
            Epoch.tick(roomName);
            SMAWTH.update(roomName);
        }

        if (!spawnsInRoom || spawnsInRoom.length === 0 || spawnsInRoom.every(spawn => spawn.spawning)) {
            return;
        }

        spawnEnergyManagement.tick(roomName);

        const activeSpawn = spawnsInRoom.find(s => !s.spawning) || spawnsInRoom[0];

        // 1. Instantiate Metrics & Census
        const state = getRoomState(room, roomName, currentRCL);
        const census = getCreepCensus(roomName, spawnsInRoom);

        // 2. Economic Calculations & Memory Sync
        const metrics = calculateEconomicMetrics(room, roomName, energy, state, census);

        // 3. Spawning Logic
        executeSpawningPriority(
            activeSpawn,
            spawnsInRoom,
            room,
            roomName,
            energy,
            discretionaryEnergy,
            state,
            census,
            metrics
        );

        // 4. Console Logging (Debug)
        logDiagnostics(room, roomName, energy, state, census, metrics);
    }
};