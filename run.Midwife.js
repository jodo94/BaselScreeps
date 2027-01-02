/*
 * Module: Run.Midwife
 * Description: Main spawning logic controller for room-level labor and defense allocation.
 *              Integrates per-tick global.roomCache reuse and a single-pass Game.creeps census.
 */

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
const resolutionManagement = require('tick.resolutionManagement');
const nukerManagement = require('tick.NukerManagement');
const nukerEnergyManagement = require('tick.NukerEnergyManagement');

const PIONEERS_PER_CLAIM_ROOM = 2;
const ROUND_ROBIN_CLAIM_ROOMS = true;
const ACTIVE_SOURCE_ENERGY_THRESHOLD = 750;
const HIGH_DEFENSE_MODE_THRESHOLD = 5;
const MAX_SPAWN_BODY_UNITS = 16;
const LOW_BUCKET_THRESHOLD = 2000;
const DIAGNOSTIC_INTERVAL_TICKS = 300;
const EPOCH_LENGTH_TICKS = 3600;
const HARVESTER_SPAWN_GRACE_TICKS = 2;
const VANGUARD_SPAWN_GRACE_TICKS = 2;
const DEFAULT_TRAVEL_TICKS = 500;
const DEFAULT_DOWNGRADE_FACTOR = 1000;
const MAX_VANGUARDS = 8;

const TRACKED_ROLES = [
    'harvester',
    'upgrader',
    'builder',
    'feeder',
    'extractor',
    'pioneer',
    'claim',
    'claimGuard',
    'Vanguard'
];

const LABOR_COUNTED_ROLES = new Set(['harvester', 'pioneer']);

function isFiniteNumber(value) {
    return typeof value === 'number' && Number.isFinite(value);
}

function isCreepSpawnAccepted(result) {
    return result === OK || (typeof result === 'string' && result.length > 0 && !result.startsWith('ERR_'));
}

function createEmptyRoleCounts() {
    return {
        feeder: 0,
        harvester: 0,
        builder: 0,
        upgrader: 0,
        extractor: 0,
        pioneer: 0,
        claim: 0,
        claimGuard: 0,
        Vanguard: 0
    };
}

function getSpawningRoleSet(spawnsInRoom) {
    const activeRoles = new Set();

    for (let i = 0; i < spawnsInRoom.length; i++) {
        const spawning = spawnsInRoom[i] && spawnsInRoom[i].spawning;
        if (!spawning) continue;
        const creep = Game.creeps[spawning.name];
        const mem = creep && creep.memory;
        const role = mem && mem.role;
        if (!role) continue;
        activeRoles.add(role);
    }

    return activeRoles;
}

function advanceClaimRoomAfterPioneerSpawn() {
    const queue = Memory.claimRoom;
    if (!Array.isArray(queue) || queue.length === 0) {
        Memory.claimRoomName = null;
        Memory.needPioneer = 0;
        return;
    }

    if (!Memory.claimRoomPioneerCount || typeof Memory.claimRoomPioneerCount !== 'object') {
        Memory.claimRoomPioneerCount = {};
    }

    const currentRoom = queue[0];
    const nextCount = (Memory.claimRoomPioneerCount[currentRoom] || 0) + 1;

    if (nextCount >= PIONEERS_PER_CLAIM_ROOM) {
        delete Memory.claimRoomPioneerCount[currentRoom];
        const completedRoom = queue.shift();
        if (ROUND_ROBIN_CLAIM_ROOMS && completedRoom && !queue.includes(completedRoom)) {
            queue.push(completedRoom);
        }
    } else {
        Memory.claimRoomPioneerCount[currentRoom] = nextCount;
    }

    Memory.claimRoomName = queue[0] || null;
    if (queue.length === 0) {
        Memory.needPioneer = 0;
    }
}

function getCreepCensus(roomName, roomMemory, activeRoles) {
    let sizeOfLaborForce = 0;
    let youngestLaborTtl = 0;
    let activeClaimPioneers = 0;

    const claimQueue = Memory.claimRoom;
    const activeClaimRoom = Array.isArray(claimQueue) && claimQueue.length > 0
        ? claimQueue[0]
        : Memory.claimRoomName;

    const roleCounts = createEmptyRoleCounts();

    const creeps = Game.creeps;
    for (const name in creeps) {
        const creep = creeps[name];
        const mem = creep && creep.memory;
        if (!mem) continue;

        const role = mem.role;
        const creepRoomName = creep.room && creep.room.name;

        if (creepRoomName === roomName && mem.branch === 'labor' && LABOR_COUNTED_ROLES.has(role)) {
            sizeOfLaborForce++;
        }

        if (role === 'pioneer' && activeClaimRoom && mem.targetRoom === activeClaimRoom) {
            activeClaimPioneers++;
        }

        if (mem.homeRoom === roomName) {
            if (role) {
                roleCounts[role] = (roleCounts[role] || 0) + 1;
            }
            const ttl = creep.ticksToLive || 0;
            if (role === 'harvester' && ttl > youngestLaborTtl) {
                youngestLaborTtl = ttl;
            }
        }
    }

    const spawning = {};
    for (let i = 0; i < TRACKED_ROLES.length; i++) {
        const r = TRACKED_ROLES[i];
        spawning[r] = activeRoles.has(r);
    }

    const now = Game.time;
    const hasRecentHarvesterSpawn = Boolean(
        roomMemory &&
        isFiniteNumber(roomMemory.pendingHarvesterTick) &&
        now - roomMemory.pendingHarvesterTick <= HARVESTER_SPAWN_GRACE_TICKS
    );

    if (spawning.harvester || hasRecentHarvesterSpawn) {
        youngestLaborTtl = 1500;
    }

    return {
        sizeOfLaborForce,
        youngestLaborTtl,
        hasRecentHarvesterSpawn,
        activeClaimRoom,
        activeClaimPioneers,
        counts: roleCounts,
        spawning
    };
}

function getCachedRoomSlice(cache, key, room, findType) {
    if (cache && cache[key]) return cache[key];
    const result = room.find(findType);
    if (cache) cache[key] = result;
    return result;
}

function getRoomState(room, roomName, roomMemory, currentRCL) {
    const now = Game.time;
    const globalCache = global.roomCache;
    const cache = globalCache && globalCache[roomName] && globalCache[roomName].tick === now
        ? globalCache[roomName]
        : null;

    const structures = getCachedRoomSlice(cache, 'structures', room, FIND_STRUCTURES);
    const containers = [];
    const fullContainers = [];
    const links = [];
    const fullLinks = [];
    const rclLink = [];
    let hasExtractorStructure = false;
    const controller = room.controller;

    for (let i = 0; i < structures.length; i++) {
        const s = structures[i];
        const type = s.structureType;
        if (type === STRUCTURE_CONTAINER) {
            containers.push(s);
            if (s.store && s.store.getFreeCapacity(RESOURCE_ENERGY) === 0) {
                fullContainers.push(s);
            }
        } else if (type === STRUCTURE_LINK) {
            links.push(s);
            const store = s.store;
            if (store) {
                if (store.getFreeCapacity(RESOURCE_ENERGY) === 0) fullLinks.push(s);
                if (controller && store.getUsedCapacity(RESOURCE_ENERGY) >= 1 && s.pos.inRangeTo(controller, 4)) {
                    rclLink.push(s);
                }
            }
        } else if (type === STRUCTURE_EXTRACTOR) {
            hasExtractorStructure = true;
        }
    }

    const anyContainerFull = fullContainers.length > 0;
    const anyLinkFull = fullLinks.length > 0;
    const allContainersFull = containers.length > 0 && fullContainers.length === containers.length;
    const allLinksFull = links.length > 0 && fullLinks.length === links.length;

    const sources = getCachedRoomSlice(cache, 'sources', room, FIND_SOURCES);
    let activeSourceExists = false;
    for (let i = 0; i < sources.length; i++) {
        if (sources[i].energy > ACTIVE_SOURCE_ENERGY_THRESHOLD) {
            activeSourceExists = true;
            break;
        }
    }

    const minerals = getCachedRoomSlice(cache, 'minerals', room, FIND_MINERALS);
    const mineralTarget = minerals[0] || null;

    const masterLink = roomMemory.masterLinkId ? Game.getObjectById(roomMemory.masterLinkId) : null;
    const masterLinkFull = Boolean(masterLink && masterLink.store && masterLink.store.getUsedCapacity(RESOURCE_ENERGY) > 0);

    if (!isFiniteNumber(roomMemory.ticksToTravelToTargetRoom)) {
        roomMemory.ticksToTravelToTargetRoom = DEFAULT_TRAVEL_TICKS;
    }

    const towerState = towerEnergyManagement.get(roomName) || 0;
    const storageState = storageEnergyManagement.get(roomName) || 0;
    const spawnState = spawnEnergyManagement.get(roomName) || 0;
    const repairState = repairManagement.get(roomName) || 0;
    const siteState = constructionManagement.get(roomName) || 0;

    return {
        rcl: currentRCL,
        defenseMode: roomMemory.defenseMode || 0,
        epoch: roomMemory.Epoch || 0,
        hasLinks: roomMemory.hasLinks || 0,
        towerState,
        storageState,
        spawnState,
        repairState,
        siteState,
        containers,
        fullContainers,
        links,
        fullLinks,
        anyContainerFull,
        anyLinkFull,
        allContainersFull,
        allLinksFull,
        areLinksOrContainersFull: anyContainerFull || anyLinkFull,
        areContainersFull: anyContainerFull,
        rclLink,
        sources,
        activeSourceExists,
        sourceExists: sources.length > 0,
        hasExtractorStructure,
        hasExtractableMinerals: Boolean(mineralTarget && mineralTarget.mineralAmount > 0),
        masterLinkFull,
        isDefenseMaxed: Boolean(SMAWTH.isMaxed(roomName)),
        ticksToTravel: roomMemory.ticksToTravelToTargetRoom
    };
}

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
    if (
        SMAWTHDeltaEra < 0 ||
        repairState > 4 ||
        siteState !== 0 ||
        rcl === 8 ||
        (rcl >= 6 && (isSpawningUpgraders || numberOfUpgraders > 0 || numberOfUpgraders === 1))
    ) {
        return 0;
    }

    const workloadExponent = Math.max(0, repairState + 2 * siteState + (Memory.needPioneer || 0));
    let retirementAge = Math.floor((matingAge - numBodyParts * 9) / (1.33 ** workloadExponent));

    if (!Number.isFinite(retirementAge)) retirementAge = 150;
    if (retirementAge > 500) retirementAge = 500;
    if (
        retirementAge < 250 &&
        matingAge > 250 &&
        Memory.needClaim !== 1 &&
        SMAWTHDeltaEra > 1000000 &&
        repairState < 10
    ) {
        retirementAge = 250;
    }
    if (matingAge < retirementAge && retirementAge < 250) retirementAge = matingAge;
    if (retirementAge < 150) retirementAge = 150;

    return retirementAge;
}

function calculateEconomicMetrics(room, roomName, roomMemory, energyCapacity, state, census, resolution) {
    const smawthLimit = isFiniteNumber(resolution.smawthDeltaLimit) ? resolution.smawthDeltaLimit : 0;
    const downgradeFactor = isFiniteNumber(resolution.downgradeFactor) ? resolution.downgradeFactor : DEFAULT_DOWNGRADE_FACTOR;

    const SMADSResult = SMADS.get(roomName) || 0;
    const NaturalSMADS = SMADS.getNaturalSMADS(roomName) || 0;
    const SMAWTHResult = SMAWTH.latest(roomName) || 0;
    const SMAWTHDeltaEra = SMAWTH.DeltaEra(roomName) || 0;

    const safeEnergyCapacity = Math.max(0, energyCapacity || 0);
    const numBodyParts = Math.min(MAX_SPAWN_BODY_UNITS, Math.max(1, Math.floor(safeEnergyCapacity / 200)));

    const denom = 25 + 2 * SMADSResult;
    let maxLFS = denom !== 0 ? ((1 - (2 * SMADSResult) / denom) ** -1) * (11 / numBodyParts) : 2;
    if (!Number.isFinite(maxLFS) || maxLFS > 10) maxLFS = 10;
    if (state.rcl < 7) maxLFS++;

    const rawMax = SMADS.maxVal(roomName);
    const DSMax = isFiniteNumber(rawMax) ? Math.ceil(rawMax) : 0;

    let matingAge = Math.floor(1500 - 1500 / maxLFS + numBodyParts * 9) + NaturalSMADS;
    if (!Number.isFinite(matingAge) || matingAge < 0) matingAge = 2;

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

    if (state.links.length >= 2 && state.rclLink.length >= 1 && roomMemory.hasLinks !== 1) {
        roomMemory.hasLinks = 1;
    }

    const shouldSpawnExtractorCreep = Boolean(
        room.terminal !== undefined &&
        state.hasExtractableMinerals &&
        state.hasExtractorStructure &&
        isLocalMineralProfitable.get(roomName) &&
        state.rcl > 5 &&
        census.counts.extractor < 1
    );

    if (roomMemory.retirementAge !== intendedRetirementAge) {
        roomMemory.retirementAge = intendedRetirementAge;
    }

    if (!isFiniteNumber(Memory.globalNumberOfPioneers)) {
        Memory.globalNumberOfPioneers = 0;
    }
    if (census.activeClaimRoom) {
        Memory.globalNumberOfPioneers = census.activeClaimPioneers;
    }

    const isFeederRequired = census.counts.feeder < 1 && !census.spawning.feeder;
    const areContainersSaturated =
        state.fullContainers.length > 0 ||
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

function handleMotherRoomSpawning(activeSpawn, roomName, rcl, energyCapacity, availableEnergy, census) {
    if (Memory.needPioneer === 1) {
        if ((Memory.globalNumberOfPioneers || 0) < 1 && !census.spawning.pioneer) {
            const status = activeSpawn.createCustomCreep(rcl, energyCapacity, 'labor', 'pioneer', roomName);
            if (isCreepSpawnAccepted(status)) {
                advanceClaimRoomAfterPioneerSpawn();
            }
        }
    } else if (Memory.needClaim === 1 && roomName === Memory.motherRoom) {
        if (census.counts.claimGuard < 1 && !census.spawning.claimGuard) {
            activeSpawn.createCustomCreep(rcl, availableEnergy, 'military', 'claimGuard', roomName);
        } else if (census.counts.claim < 1 && !census.spawning.claim) {
            activeSpawn.createCustomCreep(rcl, availableEnergy, 'military', 'claim', roomName);
        }
    }
}

function handleOffensiveSpawning(activeSpawn, roomMemory, roomName, rcl, availableEnergy, census) {
    const now = Game.time;
    const hasRecentVanguardSpawn =
        roomMemory &&
        isFiniteNumber(roomMemory.pendingVanguardTick) &&
        now - roomMemory.pendingVanguardTick <= VANGUARD_SPAWN_GRACE_TICKS;

    if (census.spawning.Vanguard || hasRecentVanguardSpawn) return;

    const vanguardCount = Memory.globalNumberOfVanguards || 0;
    if (vanguardCount < MAX_VANGUARDS) {
        const branch = Math.random() > 0.5 ? 'military' : 'decoy';
        const status = activeSpawn.createCustomCreep(rcl, availableEnergy, branch, 'Vanguard', roomName);
        if (isCreepSpawnAccepted(status) && roomMemory) {
            roomMemory.pendingVanguardTick = now;
        }
    }
}

function executeSpawningPriority(
    activeSpawn,
    room,
    roomName,
    roomMemory,
    energyCapacity,
    availableEnergy,
    state,
    census,
    metrics,
    resolution
) {
    const {
        rcl,
        defenseMode,
        hasLinks,
        storageState,
        spawnState,
        repairState,
        siteState,
        areLinksOrContainersFull,
        areContainersFull
    } = state;
    const {
        counts,
        spawning,
        hasRecentHarvesterSpawn,
        sizeOfLaborForce,
        youngestLaborTtl
    } = census;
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
    const controller = room.controller;
    const downgradeThreshold = downgradeFactor * rcl;
    const controllerExpiring = Boolean(controller && controller.ticksToDowngrade < downgradeThreshold);

    const isRcl8 = rcl === 8;
    const isBootstrapNeeded = rcl <= 2 && sizeOfLaborForce === 0 && counts.harvester === 0;
    const shouldSpawnHarvester =
        !areContainersFull &&
        !spawning.harvester &&
        !hasRecentHarvesterSpawn &&
        (isBootstrapNeeded || (rcl > 2 && youngestLaborTtl <= matingAge));

    const shouldSpawnFeeder =
        isFeederRequired &&
        (areLinksOrContainersFull || areContainersSaturated || isEconomyCritical);
    const shouldSpawnExtractor = shouldSpawnExtractorCreep && !spawning.extractor;

    let estates = 0;
    if (siteState <= 0 && counts.builder < 1 && !spawning.builder && typeof resolution.getEstates === 'function') {
        estates = resolution.getEstates();
    }
    const shouldSpawnBuilder = (siteState > 0 || estates < 0) && counts.builder < 1 && !spawning.builder;

    const linearScale = isFiniteNumber(Memory.linearResolutionScale) ? Memory.linearResolutionScale : 1;
    const shouldSpawnRcl8Upgrader =
        counts.upgrader < 1 &&
        !spawning.upgrader &&
        (isRcl8 || hasLinks === 1) &&
        (controllerExpiring ||
            (storageState === 0 &&
                terminalState === 1 &&
                (state.isDefenseMaxed || (SMAWTHDeltaEra >= 0.75 * smawthLimit && linearScale <= 1))));

    const shouldSpawnStandardUpgrader =
        !isRcl8 &&
        rcl > 2 &&
        counts.upgrader < 1 &&
        !spawning.upgrader &&
        (controllerExpiring ||
            (counts.feeder > 0 &&
                SMAWTHDeltaEra >= Math.min(smawthLimit, 200000) &&
                defenseMode <= HIGH_DEFENSE_MODE_THRESHOLD));

    if (shouldSpawnHarvester) {
        const allocatedEnergy = sizeOfLaborForce < 1 && availableEnergy > 0 ? availableEnergy : energyCapacity;
        const status = activeSpawn.createCustomCreep(rcl, allocatedEnergy, 'labor', 'harvester', roomName);
        if (isCreepSpawnAccepted(status)) {
            roomMemory.pendingHarvesterTick = Game.time;
        }
    } else if (shouldSpawnFeeder) {
        const feederEnergy =
            areLinksOrContainersFull && counts.harvester === 0 && availableEnergy > 0
                ? availableEnergy
                : energyCapacity;
        activeSpawn.createCustomCreep(rcl, feederEnergy, 'labor', 'feeder', roomName, repairState, SMADSResult);
    } else if (shouldSpawnExtractor) {
        activeSpawn.createCustomCreep(rcl, energyCapacity, 'labor', 'extractor', roomName);
    } else if (shouldSpawnRcl8Upgrader) {
        activeSpawn.createCustomCreep(rcl, energyCapacity, 'labor', 'upgrader', roomName);
    } else if (shouldSpawnBuilder) {
        activeSpawn.createCustomCreep(rcl, energyCapacity, 'labor', 'builder', roomName);
    } else if (shouldSpawnStandardUpgrader) {
        activeSpawn.createCustomCreep(rcl, energyCapacity, 'labor', 'upgrader', roomName, repairState, SMADSResult);
    } else if (Memory.atWar === 1 && Memory.fatherRoom === roomName && sizeOfLaborForce > 0) {
        handleOffensiveSpawning(activeSpawn, roomMemory, roomName, rcl, availableEnergy, census);
    } else if (roomName === Memory.motherRoom && rcl > 5 && spawnState < 1) {
        handleMotherRoomSpawning(activeSpawn, roomName, rcl, energyCapacity, availableEnergy, census);
    }
}

function logDiagnostics(room, roomName, roomMemory, energyCapacity, availableEnergy, state, census, metrics, bucket) {
    const debugMode = Memory.debug;
    const now = Game.time;
    const isPeriodicTick = now % DIAGNOSTIC_INTERVAL_TICKS === 0;

    if (!debugMode && !isPeriodicTick) return;
    if (isFiniteNumber(bucket) && bucket < LOW_BUCKET_THRESHOLD && !debugMode) return;

    const {
        rcl,
        defenseMode,
        epoch,
        fullContainers,
        storageState,
        spawnState,
        siteState,
        towerState,
        repairState
    } = state;
    const { counts, spawning, sizeOfLaborForce, youngestLaborTtl } = census;
    const { SMADSResult, NaturalSMADS, SMAWTHDeltaEra, numBodyParts, maxLFS, matingAge, terminalState } = metrics;

    if (
        isPeriodicTick ||
        debugMode === 1 ||
        debugMode === 'rooms' ||
        (debugMode === 'lowRooms' && rcl < 8) ||
        (debugMode === 'highRooms' && rcl > 7)
    ) {
        const timeTilNextEpoch = EPOCH_LENGTH_TICKS - (now % EPOCH_LENGTH_TICKS);
        const SMAWTHcount = SMAWTH.count(roomName) || 0;
        const feederCondition =
            (fullContainers.length > 0 || (defenseMode >= 1 && storageState < 1)) &&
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
            `EnergyCap: ${energyCapacity} | AvailEnergy: ${availableEnergy} | RCL: ${rcl} | CPU: ${Game.cpu.getUsed().toFixed(2)} | EPOCH: ${epoch} | Next in: ${timeTilNextEpoch} ticks (~${((timeTilNextEpoch * 3) / 3600).toFixed(2)} hrs)`
        );
        console.log('--- Labor Metrics ---');
        console.log(
            `LFS: ${sizeOfLaborForce} | Max LFS: ${maxLFS.toFixed(2)} (Ceil: ${Math.ceil(maxLFS)}) | Youngest Labor TTL: ${youngestLaborTtl} | Mating Age: ${matingAge} | RetirementAge: ${roomMemory.retirementAge} | SMADSResult: ${SMADSResult.toFixed(1)} | NaturalSMADS: ${NaturalSMADS.toFixed(1)} | Ratio: ${smadsRatioDisplay}`
        );
        console.log(
            `--- Economic Metrics --- = WTH Era Change (millions): ${(SMAWTHDeltaEra / 1000000).toFixed(1)} | Num. of Walls/Ramparts: ${SMAWTHcount.toFixed(1)} | Per Wall Era Change (thousands): ${(SMAWTH.DeltaEraPerWall(roomName) || 0).toFixed(1)} | Decay rate per DeltaEra: ${57600 * Math.ceil(decayAnalyzer.get(roomName) || 0)} | Charlie-Score: ${CharlieScore.get(roomName, SMAWTHDeltaEra, SMADSResult)}`
        );
        console.log(
            `--- State Flags -------- = BodyParts: ${numBodyParts} | SpawnState: ${spawnState} | StorageState: ${storageState} | RepairState: ${repairState} | DefenseMode: ${defenseMode} | SiteState ${siteState}`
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
        console.log(` Room: ${room.name}\n Terminal State : ${terminalState}`);
    } else if (debugMode === 'tower') {
        console.log('__________________________________________');
        console.log(` Room: ${room.name}\n towerState: ${Number(towerState).toFixed(0)}`);
    } else if (debugMode === 'nuker') {
        console.log('__________________________________________');
        console.log(
            ` Room: ${room.name}\n Nuker need Ghodium? ${Number(nukerManagement.get(roomName) || 0).toFixed(0)}\n Nuker need Energy? ${Number(nukerEnergyManagement.get(roomName) || 0).toFixed(0)}`
        );
    } else if (debugMode === 'trade' && typeof traderLedger !== 'undefined' && typeof traderLedger.report === 'function') {
        traderLedger.report();
    }
}

module.exports = {
    run: function(room, roomName, primarySpawn, spawnsInRoom, energy, discretionaryEnergy, currentRCL, bucket) {
        const roomMemory = room && roomName && Memory.rooms && Memory.rooms[roomName];
        if (!roomMemory) {
            console.log(`[Midwife] Error: Room "${roomName}" not found or uninitialized.`);
            return null;
        }

        if (roomMemory.Epoch === undefined) {
            Epoch.tick(roomName);
            SMAWTH.update(roomName);
        }

        if (!Array.isArray(spawnsInRoom) || spawnsInRoom.length === 0) return;

        let activeSpawn = null;
        for (let i = 0; i < spawnsInRoom.length; i++) {
            const s = spawnsInRoom[i];
            if (s && !s.spawning) {
                activeSpawn = s;
                break;
            }
        }
        if (!activeSpawn) return;

        spawnEnergyManagement.tick(roomName);

        const energyCapacity = isFiniteNumber(energy) ? energy : room.energyCapacityAvailable;
        const availableEnergy = isFiniteNumber(discretionaryEnergy) ? discretionaryEnergy : room.energyAvailable;

        const resolution = resolutionManagement.get() || {};
        const activeRoles = getSpawningRoleSet(spawnsInRoom);
        const state = getRoomState(room, roomName, roomMemory, currentRCL);
        const census = getCreepCensus(roomName, roomMemory, activeRoles);
        const metrics = calculateEconomicMetrics(room, roomName, roomMemory, energyCapacity, state, census, resolution);

        executeSpawningPriority(
            activeSpawn,
            room,
            roomName,
            roomMemory,
            energyCapacity,
            availableEnergy,
            state,
            census,
            metrics,
            resolution
        );

        logDiagnostics(room, roomName, roomMemory, energyCapacity, availableEnergy, state, census, metrics, bucket);
    }
};