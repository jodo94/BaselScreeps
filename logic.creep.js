const roleLabor = require('role.labor');
const branchStargate = require('branch.stargate');
const roleExtractor = require('role.extractor');
const roleBuilder = require('role.builder');
const roleRetired = require('role.retired');
const roleFeeder = require('role.feeder');
const roleClaimer = require('role.claim');
const roleClaimGuard = require('role.claimGuard');
const roleUnionizer = require('role.unionizer');
const roleReserver = require('role.reserver');
const roleUnionGuard = require('role.unionGuard');
const roleUnionRecon = require('role.unionRecon');
const roleDismantler = require('role.dismantler');
const rolePioneer = require('role.pioneer');
const roleDecoy = require('role.decoy');
const roleUpgrader = require('role.upgrader');
const roleVanguard = require('role.Vanguard');
const roleVanguardDismantler = require('role.VanguardDismantler');
const roleReserveHarvester = require('role.reserveHarvester');

const LOW_BUCKET_THRESHOLD = 500;

// O(1) Dispatch Table: Military & Decoy Branches
const MILITARY_ROLES = {
    Vanguard:           (creep) => roleVanguard.run(creep),
    VanguardDismantler: (creep) => roleVanguardDismantler.run(creep),
    unionizer:  (creep) => roleUnionizer.run(creep),
    unionGuard: (creep) => roleUnionGuard.run(creep),
    claimGuard: (creep) => roleClaimGuard.run(creep),
    unionRecon: (creep) => roleUnionRecon.run(creep),
    dismantler: (creep, _roomName, lightMode) => roleDismantler.run(creep, lightMode),
    claim:      (creep) => roleClaimer.run(creep),
    reserver:   (creep) => roleReserver.run(creep),
    decoy:      (creep) => roleDecoy.run(creep),
    guard:      (creep) => roleDecoy.run(creep)
};

// O(1) Dispatch Table: Non-Harvester Labor Roles
const LABOR_ROLES = {
    retired:          (creep, roomName) => roleRetired.run(creep, roomName),
    feeder:           (creep, roomName) => roleFeeder.run(creep, roomName),
    reserveHarvester: (creep, roomName) => roleReserveHarvester.run(creep, roomName),
    builder:          (creep, roomName, debug) => {
        if (debug) creep.say('🛠️');
        roleBuilder.run(creep, roomName);
    },
    upgrader:         (creep, roomName) => roleUpgrader.run(creep, roomName),
    upgraders:        (creep, roomName) => roleUpgrader.run(creep, roomName),
    extractor:        (creep, roomName, debug) => {
        if (debug) creep.say('achoo');
        roleExtractor.run(creep, roomName);
    },
    unionizer:        (creep) => roleUnionizer.run(creep),
    mason:            (creep) => roleUnionizer.run(creep)
};

// Roles safe to pause for 1 tick if CPU bucket drops critically low (< 500)
const THROTTLEABLE_LABOR_ROLES = new Set(['builder', 'extractor', 'retired']);

module.exports = {
    run: function(bucket = 10000) {
        // 1. Hoist tick-invariant state outside the creep loop
        const shardName = Game.shard.name;
        const isShard3 = shardName === 'shard3';
        const isShardX = shardName === 'shardX';
        const lightMode = Memory.light;
        const debug = Boolean(Memory.debug);
        const roomsMem = Memory.rooms || (Memory.rooms = {});
        const lowBucket = bucket < LOW_BUCKET_THRESHOLD;
        Memory.globalNumberOfPioneers = 0;
        Memory.globalNumberOfVanguards = 0; //NEED TO REPLACE THIS WITH STATE MANAGEMENT, AS RIGHT NOW THIS IS, EFFECTIVELY ACTUALLY A STATE RATHER THAN A COUNT

        // O(1) room-scoped check instead of O(N) _.sum(Game.creeps) across the empire
        const meetingRoom = Memory.meetingRoomName;
        const meetingReady = !isShard3 && Boolean(
            meetingRoom &&
            Game.rooms[meetingRoom] &&
            Game.rooms[meetingRoom].find(FIND_MY_CREEPS).length >= 6
        );

        // 2. Single-pass creep execution
        const creeps = Game.creeps;
        for (const name in creeps) {
            const creep = creeps[name];

            // Skip creeps still inside a spawn
            if (creep.spawning) continue;

            // Single Memory lookup per creep
            const mem = creep.memory;
            if (mem.working === 'false') {
                mem.working = false;
            }

            const roomName = creep.room.name;
            if (isShard3 || (meetingReady && roomName === meetingRoom)) {
                mem.light = 'green';
            }

            const branch = mem.branch;
            const role = mem.role;

            // Branch 1: Military & Decoy
            if (branch === 'military' || branch === 'decoy') {
                const handler = MILITARY_ROLES[role];
                if (handler) {
                    handler(creep, roomName, lightMode);
                }
                continue;
            }

            // Branch 2: Labor
            if (branch === 'labor') {
                if (lowBucket && THROTTLEABLE_LABOR_ROLES.has(role)) continue;

                if (role === 'harvester' || role === 'harvestor') {
                    const roomMem = roomsMem[roomName];
                    const retirementAge = roomMem ? (roomMem.retirementAge || 0) : 0;

                    if (creep.ticksToLive >= retirementAge) {
                        roleLabor.run(creep, roomName);
                    } else {
                        roleRetired.run(creep, roomName);
                    }
                    continue;
                }

                if (role === 'pioneer') {
                    const roomMem = roomsMem[roomName];
                    const retirementAge = roomMem ? (roomMem.retirementAge || 0) : 0;

                    if (creep.ticksToLive >= retirementAge) {
                        rolePioneer.run(creep);
                    } else {
                        roleRetired.run(creep, roomName);
                    }
                    continue;
                }

                const handler = LABOR_ROLES[role];
                if (handler) {
                    handler(creep, roomName, debug);
                }
                continue;
            }

            // Branch 3: Stargate (Inter-Shard)
            if (branch === 'stargate' || (isShardX && name.includes('stargate'))) {
                branchStargate.run(creep);
            }
        }
    }
};