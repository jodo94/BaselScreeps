/*
 * Module: Run.Midwife
 * Description: Main spawning logic controller.
 *
 * Usage:
 *   var mod = require('run.Midwife');
 *   mod.run(room, roomName, spawn, spawnsInRoom, energy, discretionaryEnergy, currentRCL, bucket);
 */

// ====================================================================
// IMPORTS & CONSTANTS
// ====================================================================
require('prototype.spawn')();
const Epoch = require('tick.Epoch');
const SMADS = require('SMADS');
const SMAWTH = require('SMAWTH');
const storageEnergyManagement = require('tick.storageEnergyManagement');
const spawnEnergyManagement = require('tick.spawnEnergyManagement');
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
const ROUND_ROBIN_CLAIM_ROOMS = true;
const ACTIVE_SOURCE_ENERGY_THRESHOLD = 750;
const HIGH_DEFENSE_MODE_THRESHOLD = 5;
const MAX_SPAWN_BODY_UNITS = 16;
const LOW_BUCKET_THRESHOLD = 2000;
const DIAGNOSTIC_INTERVAL_TICKS = 300;
const EPOCH_LENGTH_TICKS = 3600;
const HARVESTER_SPAWN_GRACE_TICKS = 2;

// ====================================================================
// HELPER FUNCTIONS
// ====================================================================

function isFiniteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
}

function isCreepSpawnAccepted(result) {
    return result === OK || (typeof result === 'string' && result.length > 0);
}

/**
 * Checks whether any spawn in the room is currently spawning a specific role.
 * @param {StructureSpawn[]} spawnsInRoom
 * @param {string} role
 * @returns {boolean}
 */
function isRoleSpawning(spawnsInRoom, role) {
    for (let i = 0; i < spawnsInRoom.length; i++) {
        const spawn = spawnsInRoom[i];
        if (spawn && spawn.spawning) {
            const creep = Game.creeps[spawn.spawning.name];
            if (creep && creep.memory && creep.memory.role === role) {
                return true;
            }
        }
    }
    return false;
}

/**
 * Rotates Memory.claimRoom once enough pioneers have been spawned for the current head room.
 */
function advanceClaimRoomAfterPioneerSpawn() {
    if (!Array.isArray(Memory.claimRoom) || Memory.claimRoom.length === 0) {
        Memory.claimRoomName = null;
        Memory.needPioneer = 0;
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
 * Aggregates creep counts and harvester TTL metrics in a single pass over Game.creeps.
 * @param {string} roomName
 * @param {StructureSpawn[]} spawnsInRoom
 */
function getCreepCensus(roomName, spawnsInRoom) {
    const roomMemory = Memory.rooms[roomName];
    let sizeOfLaborForce = 0;
    let youngestLaborTtl = 0;

    const roleCounts = {
        feeder: 0,
        harvester: 0,
        builder: 0,
        upgrader: 0,
        extractor: 0,
        pioneer: 0,
        claim: 0,
        claimGuard: 0
    };

    for (const name in Game.creeps) {
        const creep = Game.creeps[name];
        const mem = creep && creep.memory;
        if (!mem) {
            continue;
        }

        if (
            mem.branch === 'labor' &&
            (mem.role === 'harvester' || mem.role === 'pioneer') &&
            creep.room &&
            creep.room.name === roomName
        ) {
            sizeOfLaborForce++;
        }

        if (mem.homeRoom === roomName) {
            const role = mem.role;
            if (role) {
                roleCounts[role] = (roleCounts[role] || 0) + 1;
            }

            if (role === 'harvester' && isFiniteNumber(creep.ticksToLive) && creep.ticksToLive > youngestLaborTtl) {
                youngestLaborTtl = creep.ticksToLive;
            }
        }
    }

    const spawning = {
        harvester: isRoleSpawning(spawnsInRoom, 'harvester'),
        upgrader: isRoleSpawning(spawnsInRoom, 'upgrader'),
        builder: isRoleSpawning(spawnsInRoom, 'builder'),
        feeder: isRoleSpawning(spawnsInRoom, 'feeder'),
        extractor: isRoleSpawning(spawnsInRoom, 'extractor'),
        claim: isRoleSpawning(spawnsInRoom, 'claim'),
        claimGuard: isRoleSpawning(spawnsInRoom, 'claimGuard')
    };

    const hasRecentHarvesterSpawn =
        roomMemory &&
        isFiniteNumber(roomMemory.pendingHarvesterTick) &&
        Game.time - roomMemory.pendingHarvesterTick <= HARVESTER_SPAWN_GRACE_TICKS;

    if (spawning.harvester || hasRecentHarvesterSpawn) {
        youngestLaborTtl = 1500;
    }

    return {
        sizeOfLaborForce,
        youngestLaborTtl,
        hasRecentHarvesterSpawn,
        counts: roleCounts,
        spawning
    };
}

/**
 * Gathers room structure states and external module states with minimal room.find passes.
 * @param {Room} room
 * @param {string} roomName
 * @param {number} currentRCL
 */
function getRoomState(room, roomName, currentRCL) {
    const roomMemory = Memory.rooms[roomName];

    const structures = room.find(FIND_STRUCTURES);
    const containers = [];
    const fullContainers = [];
    const links = [];
    const rclLink = [];
    let hasExtractorStructure = false;

    for (let i = 0; i < structures.length; i++) {
        const s = structures[i];
        if (s.structureType === STRUCTURE_CONTAINER) {
            containers.push(s);
            if (s.store && s.store.getFreeCapacity(RESOURCE_ENERGY) === 0) {
                fullContainers.push(s);
            }
        } else if (s.structureType === STRUCTURE_LINK) {
            links.push(s);
            if (
                room.controller &&
                s.pos.inRangeTo(room.controller, 4) &&
                s.store &&
                s.store.getUsedCapacity(RESOURCE_ENERGY) >= 1
            ) {
                rclLink.push(s);
            }
        } else if (s.structureType === STRUCTURE_EXTRACTOR) {
            hasExtractorStructure = true;
        }
    }

    const sources = room.find(FIND_SOURCES);
    let activeSourceExists = false;
    for (let i = 0; i < sources.length; i++) {
        if (sources[i].energy > ACTIVE_SOURCE_ENERGY_THRESHOLD) {
            activeSourceExists = true;
            break;
        }
    }

    const minerals = room.find(FIND_MINERALS);
    const mineralTarget = minerals.length > 0 ? minerals[0] : null;
    const hasExtractableMinerals = Boolean(mineralTarget && mineralTarget.mineralAmount > 0);

    const masterLink = roomMemory.masterLinkId ? Game.getObjectById(roomMemory.masterLinkId) : null;
    const masterLinkFull = masterLink && masterLink.store
        ? masterLink.store.getUsedCapacity(RESOURCE_ENERGY) > 0
        : false;

    if (!isFiniteNumber(roomMemory.ticksToTravelToTargetRoom)) {
        roomMemory.ticksToTravelToTargetRoom = 500;
    }

    return {
        rcl: currentRCL,
        defenseMode: roomMemory.defenseMode || 0,
        epoch: roomMemory.Epoch || 0,
        hasLinks: roomMemory.hasLinks || 0,
        towerState: towerEnergyManagement.get(roomName) || 0,
        storageState: storageEnergyManagement.get(roomName) || 0,
        spawnState: spawnEnergyManagement.get(roomName) || 0,
        repairState: repairManagement.get(roomName) || 0,
        siteState: constructionManagement.get(roomName) || 0,
        containers,
        fullContainers,
        links,
        rclLink,
        sources,
        activeSourceExists,
        sourceExists: sources.length > 0,
        hasExtractorStructure,
        hasExtractableMinerals,
        masterLinkFull,
        isDefenseMaxed: Boolean(SMAWTH.isMaxed(roomName)),
        ticksToTravel: roomMemory.ticksToTravelToTargetRoom
    };
}

/**
 * Computes intended retirement age based on room workload, RCL, and wall metrics.
 */
function calculateRetirementAge(
    rcl,
    matingAge,
    numBodyParts,
    repairState,
    siteState,
    SMAWTHDeltaEra,
    numberOfUpgraders,
    isSpawningUpgraders
) {
    const workloadExponent = Math.max(0, repairState + 2 * siteState + (Memory.needPioneer || 0));
    let retirementAge = Math.floor((matingAge - numBodyParts * 9) / (1.33 ** workloadExponent));

    if (!Number.isFinite(retirementAge)) {
        retirementAge = 150;
    }
    if (retirementAge > 500) {
        retirementAge = 500;
    }
    if (
        retirementAge < 250 &&
        matingAge > 250 &&
        Memory.needClaim !== 1 &&
        SMAWTHDeltaEra > 1000000 &&
        repairState < 10
    ) {
        retirementAge = 250;
    }
    if (matingAge < retirementAge && retirementAge < 250) {
        retirementAge = matingAge;
    }
    if (retirementAge < 150) {
        retirementAge = 150;
    }

    const hasActiveWorkload =
        SMAWTHDeltaEra < 0 ||
        repairState > 4 ||
        siteState !== 0 ||
        ((isSpawningUpgraders || numberOfUpgraders > 0) && rcl === 8) ||
        rcl > 7 ||
        (numberOfUpgraders === 1 && rcl === 8);

    if (hasActiveWorkload || numberOfUpgraders > 0) {
        retirementAge = 0;
    }

    return retirementAge;
}

/**
 * Computes labor force limits, spawning age thresholds, and composite economic flags.
 */
function calculateEconomicMetrics(room, roomName, energy, state, census) {
    const resolution = resolutionManagement.get() || {};
    const smawthLimit = isFiniteNumber(resolution.smawthDeltaLimit) ? resolution.smawthDeltaLimit : 0;
    const downgradeFactor = isFiniteNumber(resolution.downgradeFactor) ? resolution.downgradeFactor : 1000;

    const SMADSResult = SMADS.get(roomName) || 0;
    const NaturalSMADS = SMADS.getNaturalSMADS(roomName) || 0;
    const SMAWTHResult = SMAWTH.latest(roomName) || 0;
    const SMAWTHDeltaEra = SMAWTH.DeltaEra(roomName) || 0;

    const safeEnergy = Math.max(0, energy || 0);
    const numBodyParts = Math.min(MAX_SPAWN_BODY_UNITS, Math.max(1, Math.floor(safeEnergy / 200)));

    const denom = 25 + 2 * SMADSResult;
    let maxLFS = denom !== 0 ? ((1 - (2 * SMADSResult) / denom) ** -1) * (11 / numBodyParts) : 2;
    if (!Number.isFinite(maxLFS) || maxLFS > 2) {
        maxLFS = 2;
    }
    if (state.rcl < 6) {
        maxLFS++;
    }

    const rawMax = SMADS.maxVal(roomName);
    const DSMax = isFiniteNumber(rawMax) ? Math.ceil(rawMax) : 0;

    let matingAge = Math.floor(1500 - 1500 / maxLFS + numBodyParts * 9) + NaturalSMADS;
    if (!Number.isFinite(matingAge) || matingAge < 0) {
        matingAge = 2;
    }

    const intendedRetirementAge = calculateRetirementAge(
        state.rcl,
        matingAge,
        numBodyParts,
        state.repairState,
        state.siteState,
        SMAWTHDeltaEra,
        census.counts.upgrader,
        census.spawning.upgrader
    );

    const terminalState = terminalEnergyManagement.get(roomName) || 0;

    if (state.links.length >= 2 && state.rclLink.length >= 1 && Memory.rooms[roomName].hasLinks !== 1) {
        Memory.rooms[roomName].hasLinks = 1;
    }

    const shouldSpawnExtractorCreep = Boolean(
        room.terminal !== undefined &&
        state.hasExtractableMinerals &&
        state.hasExtractorStructure &&
        isLocalMineralProfitable.get(roomName) &&
        state.rcl > 5 &&
        census.counts.extractor < 1
    );

    if (Memory.rooms[roomName].retirementAge !== intendedRetirementAge) {
        Memory.rooms[roomName].retirementAge = intendedRetirementAge;
    }

    if (!isFiniteNumber(Memory.globalNumberOfPioneers)) {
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
        terminalState === 1 ||
        state.towerState === 1;
    const isEconomyCritical =
        (SMAWTHDeltaEra <= smawthLimit && !state.isDefenseMaxed) ||
        state.towerState === 1 ||
        state.storageState === 1 ||
        state.rcl < 8 ||
        state.defenseMode > HIGH_DEFENSE_MODE_THRESHOLD;

    const smadsRatio = NaturalSMADS !== 0 ? SMADSResult / NaturalSMADS : 0;
    const requiresLinkProcessing =
        state.masterLinkFull &&
        ((matingAge > 144 && state.siteState < 1) ||
            (Number.isFinite(smadsRatio) && smadsRatio > 0.33) ||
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
 * Handles expansion spawning (Pioneers, Claimers, ClaimGuards) for the designated motherRoom.
 */
function handleMotherRoomSpawning(activeSpawn, spawnsInRoom, roomName, rcl, energy, discretionaryEnergy, census) {
    if (Memory.needPioneer === 1) {
        if ((Memory.globalNumberOfPioneers || 0) < 2 && !isRoleSpawning(spawnsInRoom, 'pioneer')) {
            const status = activeSpawn.createCustomCreep(rcl, energy, 'labor', 'pioneer', roomName);
            if (isCreepSpawnAccepted(status)) {
                advanceClaimRoomAfterPioneerSpawn();
            }
        }
    } else if (Memory.needClaim === 1 && roomName === Memory.motherRoom) {
        if (census.counts.claimGuard < 1 && !census.spawning.claimGuard) {
            activeSpawn.createCustomCreep(rcl, discretionaryEnergy, 'military', 'claimGuard', roomName);
        } else if (census.counts.claim < 1 && !census.spawning.claim) {
            activeSpawn.createCustomCreep(rcl, discretionaryEnergy, 'military', 'claim', roomName);
        }
    }
}

function handleOffensiveSpawning(activeSpawn, roomName, rcl, discretionaryEnergy) {
    const vanguardCount = Memory.globalNumberOfVanguards || 0;
    if (vanguardCount < 8) {
        const branch = Math.random() > 0.5 ? 'military' : 'decoy';
        activeSpawn.createCustomCreep(rcl, discretionaryEnergy, branch, 'Vanguard', roomName);
    }
}

/**
 * Evaluates spawning priorities in strict sequence and dispatches creep creation.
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
    const roomMemory = Memory.rooms[roomName];
    const {
        rcl,
        defenseMode,
        hasLinks,
        storageState,
        spawnState,
        repairState,
        siteState,
        towerState,
        isDefenseMaxed
    } = state;
    const { counts, spawning, hasRecentHarvesterSpawn, sizeOfLaborForce, youngestLaborTtl } = census;
    const {
        SMADSResult,
        SMAWTHDeltaEra,
        matingAge,
        terminalState,
        shouldSpawnExtractorCreep,
        isFeederRequired,
        areContainersSaturated,
        isEconomyCritical,
        downgradeFactor,
        smawthLimit
    } = metrics;

    const isBootstrapNeeded = rcl <= 2 && sizeOfLaborForce === 0 && counts.harvester === 0;
    const shouldSpawnHarvester =
        !spawning.harvester &&
        !hasRecentHarvesterSpawn &&
        (isBootstrapNeeded ||
            (rcl > 2 &&
                youngestLaborTtl <= matingAge));/* && UNTIL WE CORRECT FEEDER TO PUT into links, and extract when there is not a harvester, then will the below commented code be cpu-optimal
                (rcl < 8 ||
                    towerState === 1 ||
                    terminalState !== 1 ||
                    storageState === 1 ||
                    (isFeederRequired && !isHarvestingExhaustingCPU.get(roomName)))));*/

    const shouldSpawnFeeder = isFeederRequired && (areContainersSaturated || isEconomyCritical);
    const shouldSpawnExtractor = shouldSpawnExtractorCreep && !spawning.extractor;
    const shouldSpawnBuilder = siteState > 0 && counts.builder < 1 && !spawning.builder;

    const linearScale = isFiniteNumber(Memory.linearResolutionScale) ? Memory.linearResolutionScale : 1;
    const shouldSpawnRcl8Upgrader =
        counts.upgrader < 1 &&
        !spawning.upgrader &&
        (rcl === 8 || hasLinks === 1) &&
        ((storageState === 0 &&
            terminalState === 1 &&
            (isDefenseMaxed || (SMAWTHDeltaEra >= 0.75 * smawthLimit && linearScale <= 1))) ||
            (room.controller && room.controller.ticksToDowngrade < downgradeFactor * rcl));

    const shouldSpawnStandardUpgrader =
        rcl < 8 &&
        rcl > 2 &&
        counts.upgrader < 1 &&
        ((counts.feeder > 0 &&
            !spawning.upgrader &&
            SMAWTHDeltaEra >= Math.min(smawthLimit, 200000) &&
            defenseMode <= HIGH_DEFENSE_MODE_THRESHOLD) ||
            (room.controller && room.controller.ticksToDowngrade < downgradeFactor * rcl));

    if (shouldSpawnHarvester) {
        const allocatedEnergy = sizeOfLaborForce < 1 ? discretionaryEnergy : energy;
        const status = activeSpawn.createCustomCreep(rcl, allocatedEnergy, 'labor', 'harvester', roomName);
        if (isCreepSpawnAccepted(status)) {
            roomMemory.pendingHarvesterTick = Game.time;
        }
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
    } else if (Memory.atWar === 1 && Memory.fatherRoom === roomName && sizeOfLaborForce > 0) {
        handleOffensiveSpawning(activeSpawn, roomName, rcl, discretionaryEnergy);
    } else if (roomName === Memory.motherRoom && rcl > 5 && spawnState < 1) {
        handleMotherRoomSpawning(activeSpawn, spawnsInRoom, roomName, rcl, energy, discretionaryEnergy, census);
    }
}

/**
 * Outputs periodic and debug-mode telemetry to the console when CPU bucket allows.
 */
function logDiagnostics(room, roomName, energy, state, census, metrics, bucket) {
    const debugMode = Memory.debug;
    const isPeriodicTick = Game.time % DIAGNOSTIC_INTERVAL_TICKS === 0;

    if (!debugMode && !isPeriodicTick) {
        return;
    }
    if (isFiniteNumber(bucket) && bucket < LOW_BUCKET_THRESHOLD && !debugMode) {
        return;
    }

    const {
        rcl,
        defenseMode,
        epoch,
        containers,
        fullContainers,
        storageState,
        spawnState,
        siteState,
        towerState
    } = state;
    const { counts, spawning, sizeOfLaborForce, youngestLaborTtl } = census;
    const { SMADSResult, NaturalSMADS, SMAWTHDeltaEra, numBodyParts, maxLFS, matingAge, terminalState } = metrics;

    if (isPeriodicTick || debugMode === 1 || debugMode === -1) {
        const timeTilNextEpoch = EPOCH_LENGTH_TICKS - (Game.time % EPOCH_LENGTH_TICKS);
        const SMAWTHcount = SMAWTH.count(roomName) || 0;
        const feederCondition =
            ((containers.length > 1 && fullContainers.length === containers.length) ||
                (defenseMode >= 1 && storageState < 1)) &&
            counts.feeder < Math.ceil(SMADSResult / 20) &&
            !spawning.feeder;

        const idHash = parseInt(room.name, 29);
        const safeHash = Number.isFinite(idHash) ? idHash % 290040000 : 0;
        const smadsRatioDisplay = NaturalSMADS !== 0 ? (SMADSResult / NaturalSMADS).toFixed(1) : 'N/A';

        console.log('------------------------------------------------------');
        console.log(`Room: ${room.name} | ID Hash: ${safeHash}`);
        console.log(
            `Feeder Condition Met: ${feederCondition} | numOfFeeders: ${counts.feeder} | SizeOfFeeders: ${Math.ceil(SMADSResult / 20)}`
        );
        console.log(
            `Energy: ${energy} | RCL: ${rcl} | CPU: ${Game.cpu.getUsed().toFixed(2)} | EPOCH: ${epoch} | Next in: ${timeTilNextEpoch} ticks (~${((timeTilNextEpoch * 3) / 3600).toFixed(2)} hrs)`
        );
        console.log('--- Labor Metrics ---');
        console.log(
            `LFS: ${sizeOfLaborForce} | Max LFS: ${maxLFS.toFixed(2)} (Ceil: ${Math.ceil(maxLFS)}) | Youngest Labor TTL: ${youngestLaborTtl} | Mating Age: ${matingAge} | RetirementAge: ${Memory.rooms[roomName].retirementAge} | SMADSResult: ${SMADSResult.toFixed(1)} | NaturalSMADS: ${NaturalSMADS.toFixed(1)} | Ratio: ${smadsRatioDisplay}`
        );
        console.log(
            `--- Economic Metrics --- = WTH Era Change (millions): ${(SMAWTHDeltaEra / 1000000).toFixed(1)} | Num. of Walls/Ramparts: ${SMAWTHcount.toFixed(1)} | Per Wall Era Change (thousands): ${(SMAWTH.DeltaEraPerWall(roomName) || 0).toFixed(1)} | Decay rate per DeltaEra: ${57600 * Math.ceil(decayAnalyzer.get(roomName) || 0)} | Charlie-Score: ${CharlieScore.get(roomName, SMAWTHDeltaEra, SMADSResult)}`
        );
        console.log(
            `--- State Flags -------- = BodyParts: ${numBodyParts} | SpawnState: ${spawnState} | StorageState: ${storageState} | RepairState: ${repairManagement.get(roomName) || 0} | DefenseMode: ${defenseMode} | SiteState ${siteState}`
        );
    }

    if (debugMode === 'smads' || debugMode === 'SMADS') {
        const ratio = NaturalSMADS !== 0 ? (SMADSResult / NaturalSMADS).toFixed(1) : 'N/A';
        console.log('__________________________________________');
        console.log(` Room: ${room.name}`);
        console.log(
            ` SMADSResult: ${SMADSResult.toFixed(1)} | Natural SMADS: ${NaturalSMADS.toFixed(1)} | Difference: ${(SMADSResult - NaturalSMADS).toFixed(1)} | RATIO: ${ratio}`
        );
    } else if (debugMode === 'terminal' || debugMode === 'Terminal') {
        console.log('__________________________________________');
        console.log(` Room: ${room.name}`);
        console.log(` Terminal State : ${terminalState}`);
    } else if (debugMode === 'tower') {
        console.log('__________________________________________');
        console.log(` Room: ${room.name}`);
        console.log(` towerState: ${Number(towerState).toFixed(0)}`);
    } else if (debugMode === 'nuker') {
        const nukerManagement = require('tick.NukerManagement');
        const nukerEnergyManagement = require('tick.NukerEnergyManagement');
        console.log('__________________________________________');
        console.log(` Room: ${room.name}`);
        console.log(` Nuker need Ghodium? ${Number(nukerManagement.get(roomName) || 0).toFixed(0)}`);
        console.log(` Nuker need Energy? ${Number(nukerEnergyManagement.get(roomName) || 0).toFixed(0)}`);
    } else if (debugMode === 'trade' && typeof traderLedger !== 'undefined' && typeof traderLedger.report === 'function') {
        traderLedger.report();
    }
}

// ====================================================================
// MAIN MODULE EXPORT
// ====================================================================

module.exports = {
    run: function(room, roomName, primarySpawn, spawnsInRoom, energy, discretionaryEnergy, currentRCL, bucket) {
        if (!room || !roomName || !Memory.rooms || !Memory.rooms[roomName]) {
            console.log(`[Midwife] Error: Room "${roomName}" not found or uninitialized.`);
            return null;
        }

        if (Memory.rooms[roomName].Epoch === undefined) {
            Epoch.tick(roomName);
            SMAWTH.update(roomName);
        }

        if (!Array.isArray(spawnsInRoom) || spawnsInRoom.length === 0 || spawnsInRoom.every(spawn => spawn && spawn.spawning)) {
            return;
        }

        spawnEnergyManagement.tick(roomName);

        const activeSpawn = spawnsInRoom.find(s => s && !s.spawning) || spawnsInRoom[0];
        if (!activeSpawn) {
            return;
        }

        const state = getRoomState(room, roomName, currentRCL);
        const census = getCreepCensus(roomName, spawnsInRoom);
        const metrics = calculateEconomicMetrics(room, roomName, energy, state, census);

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

        logDiagnostics(room, roomName, energy, state, census, metrics, bucket);
    }
};