/**
 * Module: structure.towers
 * Description: High-Fidelity Tower Logic with Economic Threat Analysis and Memoized Maintenance.
 *
 * Core Operational Strategy:
 *   1. Threat Verification: Filters raw room hostiles against a diplomatic whitelist (`friendlyManagement`),
 *      verifying whether whitelisted players are actively aggressing before classifying them as threats.
 *   2. Combat Mode (`handleCombat`):
 *      - Pre-computes enemy heal output, TOUGH boost resistance, threat DPS, and priority scores in a single pass.
 *      - Evaluates whether combined range-adjusted tower DPS exceeds target self-heal + adjacent squad heal
 *        by at least 10% (`SAFETY_MARGIN = 1.1`).
 *      - Performs an Economic ROI ("Old Age") check on dying creeps: compares the energy cost of firing
 *        towers to kill the creep before its natural `ticksToLive` expiration against the energy cost of
 *        repairing the structural damage the creep could inflict during its remaining lifespan.
 *      - Falls back to emergency lowest-HP wall/rampart siege repair if no hostile is math-killable.
 *   3. Peace Mode (`handlePeace`):
 *      - Prioritizes healing damaged friendly creeps every tick.
 *      - Enforces a 30% tower energy reserve floor before allowing structural maintenance.
 *      - Uses a cached batch-repair queue (`towerRepairIds`) and a clean-room sleep timer (`towerRepairTimer`)
 *        to avoid calling `room.find(FIND_STRUCTURES)` every tick.
 *      - Alternates between "On-Shift" (full 300M HP wall push) and "Off-Shift" (epoch-scaled baseline maintenance)
 *        based on room Epoch, RCL, estate count, and SMAWTH wall-health progression.
 */

// ====================================================================
// MODULE IMPORTS
// ====================================================================
const repairManagement = require('tick.repairManagement');
const SMAWTH = require('SMAWTH');
const Epoch = require('tick.Epoch');
const friendlyManager = require('friendlyManagement');
const resolutionManagement = require('tick.resolutionManagement');
const siteManagement = require('tick.constructionManagement');
// ====================================================================
// CONSTANTS & COMBAT PARAMETERS
// ====================================================================
const SAFETY_MARGIN = 1.1;        // Damage must be 10% higher than healing to attempt a kill
const TOWER_NRGY_COST = 10;       // Energy consumed by a tower per action
const TOWER_REPAIR_RATIO = 0.015; // Approx energy cost to repair 1 hitpoint
const TOWER_MIN_MAINT_ENERGY = 300; // 30% of 1000 standard tower energy capacity
const MAX_WALL_HITS = 300000000;
const REPAIR_BATCH_SIZE = 12;

const TOWER_OPT_RANGE = 5;
const TOWER_MAX_RANGE = 20;
const MAX_DMG = 600;
const MIN_DMG = 150;
// Pre-computed linear falloff slope: (600 * 0.7) / (20 - 5) = 28 damage lost per tile between range 5 and 20
const DMG_FALLOFF_PER_TILE = (MAX_DMG * 0.7) / (TOWER_MAX_RANGE - TOWER_OPT_RANGE);

// --- BOOST MULTIPLIERS ---
const BOOST_RESISTANCE = { GO: 0.7, GHO2: 0.5, XGHO2: 0.3 };
const BOOST_HEAL = { LO: 2, LHO2: 3, XLHO2: 4 };
const BOOST_ATTACK = { UH: 2, UH2O: 3, XUHO2: 4 };
const BOOST_RANGED = { KO: 2, KHO2: 3, XKHO2: 4 };
const BOOST_DISMANTLE = { ZH: 2, ZH2O: 3, XZH2O: 4 };

// Static comparators to avoid closure allocation during array sorting
const sortHostilesByScore = (a, b) => a.score - b.score;
const sortStructuresByHits = (a, b) => a.hits - b.hits;

module.exports = {
    /**
     * Entry point executed once per room per tick.
     *
     * @param {string} roomName - Name of the room being processed.
     * @param {Creep[]} hostiles - Array of non-owned creeps currently inside the room.
     * @param {number} currentRCL - Room Controller Level (1-8).
     */
    run: function(roomName, hostiles, currentRCL) {
        const room = Game.rooms[roomName];
        if (!room) return;

        // Single-pass extraction of owned towers from FIND_MY_STRUCTURES without closure allocation
        const myStructures = room.find(FIND_MY_STRUCTURES);
        const towers = [];
        for (let i = 0, len = myStructures.length; i < len; i++) {
            const s = myStructures[i];
            if (s.structureType === STRUCTURE_TOWER) {
                towers.push(s);
            }
        }
        if (towers.length === 0) return;

        // 1. Determine threats (Cache friendly/aggression checks per owner username)
        const actualHostiles = [];
        if (hostiles && hostiles.length > 0) {
            const ownerCache = Object.create(null);
            for (let i = 0, len = hostiles.length; i < len; i++) {
                const h = hostiles[i];
                const user = h.owner.username;
                let isThreat = ownerCache[user];
                if (isThreat === undefined) {
                    const isFriendly = friendlyManager.isFriendly(user);
                    const isAggressing = isFriendly ? friendlyManager.isAggressingAgainstMe(room, user) : true;
                    isThreat = !isFriendly || isAggressing;
                    ownerCache[user] = isThreat;
                }
                if (isThreat) {
                    actualHostiles.push(h);
                }
            }
        }

        // 2. Logic Flow: Combat IF threats, else Peace
        if (actualHostiles.length > 0) {
            this.handleCombat(room, towers, actualHostiles);
        } else {
            this.handlePeace(room, roomName, towers, currentRCL);
        }
    },

    // ====================================================================
    // COMBAT LOGIC
    // ====================================================================
    handleCombat: function(room, towers, hostiles) {
        const activeTowers = [];
        for (let i = 0, len = towers.length; i < len; i++) {
            if (towers[i].store[RESOURCE_ENERGY] >= TOWER_NRGY_COST) {
                activeTowers.push(towers[i]);
            }
        }
        const numActiveTowers = activeTowers.length;
        if (numActiveTowers === 0) return;

        // Single-pass body inspection per hostile: computes heal power, TOUGH resistance,
        // offensive threat, and priority score in one loop instead of 5 separate body-part scans.
        const primaryTowerPos = activeTowers[0].pos;
        const numHostiles = hostiles.length;
        const profiles = new Array(numHostiles);

        for (let i = 0; i < numHostiles; i++) {
            const h = hostiles[i];
            const body = h.body;

            let meleeHeal = 0;
            let resistFactor = 1.0;
            let threat = 0;
            let isCombatOrWork = false;

            // Active body parts are always at the front of creep.body; once hits <= 0,
            // only check remaining parts if they could be intact deeper down (though Screeps damages front-to-back)
            for (let b = 0, bLen = body.length; b < bLen; b++) {
                const part = body[b];
                if (part.hits <= 0) continue;

                const type = part.type;
                const boost = part.boost;

                if (type === HEAL) {
                    const mult = (boost && BOOST_HEAL[boost]) ? BOOST_HEAL[boost] : 1;
                    meleeHeal += 12 * mult;
                } else if (type === TOUGH) {
                    if (boost && BOOST_RESISTANCE[boost] < resistFactor) {
                        resistFactor = BOOST_RESISTANCE[boost];
                    }
                } else if (type === ATTACK) {
                    isCombatOrWork = true;
                    const mult = (boost && BOOST_ATTACK[boost]) ? BOOST_ATTACK[boost] : 1;
                    threat += 30 * mult;
                } else if (type === RANGED_ATTACK) {
                    isCombatOrWork = true;
                    const mult = (boost && BOOST_RANGED[boost]) ? BOOST_RANGED[boost] : 1;
                    threat += 10 * mult;
                } else if (type === WORK) {
                    isCombatOrWork = true;
                    const mult = (boost && BOOST_DISMANTLE[boost]) ? BOOST_DISMANTLE[boost] : 1;
                    threat += 50 * mult;
                }
            }

            const pos = h.pos;
            let score = pos.getRangeTo(primaryTowerPos);
            if (meleeHeal > 0) {
                score -= 100;
            } else if (isCombatOrWork) {
                score -= 50;
            }

            profiles[i] = {
                creep: h,
                id: h.id,
                x: pos.x,
                y: pos.y,
                score: score,
                meleeHeal: meleeHeal,
                rangedHeal: meleeHeal / 3,
                resistFactor: resistFactor,
                threat: threat
            };
        }

        // Sort lightweight profile wrappers ascending by priority score (avoids Map.get() overhead in comparator)
        const sortedProfiles = profiles.slice().sort(sortHostilesByScore);

        for (let i = 0; i < numHostiles; i++) {
            const tProfile = sortedProfiles[i];
            const target = tProfile.creep;
            const tx = tProfile.x;
            const ty = tProfile.y;

            // 1. Calculate Our Effective Damage using inline Chebyshev distance
            let rawDamage = 0;
            for (let j = 0; j < numActiveTowers; j++) {
                const tPos = activeTowers[j].pos;
                const dx = Math.abs(tPos.x - tx);
                const dy = Math.abs(tPos.y - ty);
                rawDamage += this.calculateTowerDamage(dx > dy ? dx : dy);
            }
            const effectiveDamage = rawDamage * tProfile.resistFactor;

            // 2. Calculate Enemy Sustain using pre-computed heal values and inline coordinate math
            let maxHealing = tProfile.meleeHeal;
            for (let j = 0; j < numHostiles; j++) {
                const other = profiles[j];
                if (other.id === tProfile.id || other.meleeHeal === 0) continue;

                const dx = Math.abs(other.x - tx);
                const dy = Math.abs(other.y - ty);
                const dist = dx > dy ? dx : dy;

                if (dist <= 1) maxHealing += other.meleeHeal;
                else if (dist <= 3) maxHealing += other.rangedHeal;
            }

            // 3. IS IT KILLABLE? (Damage > Sustain)
            if (effectiveDamage > maxHealing * SAFETY_MARGIN) {
                const netDamage = effectiveDamage - maxHealing;
                const ticksToKill = Math.ceil(target.hits / netDamage);
                let shouldAttack = true;

                // 4. ECONOMIC ANALYSIS (The "Old Age" Check)
                if (target.ticksToLive && target.ticksToLive < ticksToKill) {
                    const costIntervention = TOWER_NRGY_COST * numActiveTowers * ticksToKill;
                    const costInaction = tProfile.threat * target.ticksToLive * TOWER_REPAIR_RATIO;

                    if (costIntervention > costInaction) {
                        shouldAttack = false;
                        console.log(
                            `<span style="color:yellow">IGNORE: ${target.name} | TTL:${target.ticksToLive} | Costs ${Math.floor(costIntervention)}e to kill, threatens ${Math.floor(costInaction)}e dmg.</span>`
                        );
                    } else {
                        console.log(
                            `<span style="color:red">PRIORITY: ${target.name} | Dying soon, too dangerous to ignore! (${Math.floor(costInaction)}e threat)</span>`
                        );
                    }
                }

                if (shouldAttack) {
                    for (let j = 0; j < numActiveTowers; j++) {
                        activeTowers[j].attack(target);
                    }
                    return; // Target engaged; exit immediately
                }
            }
        }

        // 5. Fallback: Siege Repair
        this.repairDefenses(room, activeTowers);
    },

    // ====================================================================
    // PEACE LOGIC (MAINTENANCE & FORTIFICATION)
    // ====================================================================
    handlePeace: function(room, roomName, towers, currentRCL) {
        // 1. Heal damaged friendly creeps first (Single-pass search without .filter() array allocation)
        const myCreeps = room.find(FIND_MY_CREEPS);
        for (let i = 0, len = myCreeps.length; i < len; i++) {
            const c = myCreeps[i];
            if (c.hits < c.hitsMax) {
                for (let j = 0, tLen = towers.length; j < tLen; j++) {
                    towers[j].heal(c);
                }
                return;
            }
        }

        // 2. Early Exit: Verify towers have > 30% energy (300 energy) BEFORE checking targets
        const maintenanceTowers = [];
        for (let i = 0, len = towers.length; i < len; i++) {
            const t = towers[i];
            if (t.store[RESOURCE_ENERGY] > TOWER_MIN_MAINT_ENERGY) {
                maintenanceTowers.push(t);
            }
        }
        const numMaintTowers = maintenanceTowers.length;
        if (numMaintTowers === 0) return;

        // 3. Retrieve Dynamic Resolution Metrics (O(1) heap lookup)
        const resolution = resolutionManagement.get();
        const estateSize = resolution.estates;
        const cacheDuration = resolution.towerCacheDuration;
        const smawthLimit = resolution.smawthDeltaLimit;
        const roomMem = Memory.rooms[roomName];
        const siteState = siteManagement.get(roomName)
        const repairState = repairManagement.get(roomName);

        // If repairState > 1 just triggered while sleeping or on a restricted cache, wake up immediately
        if (repairState > 1 && !roomMem.towerEmergencyMode) {
            roomMem.towerRepairTimer = 0;
        }

        let validTargets = [];
        let activeMaxHits = roomMem.towerMaxHits || MAX_WALL_HITS;

        // 4. Check Active Cache
        if (roomMem.towerRepairTimer > 0) {
            roomMem.towerRepairTimer--;

            // If the room was confirmed 100% clean on the last scan, rest until the timer expires
            if (roomMem.towerRoomClean) {
                return;
            }

            // Rehydrate cached IDs and strictly enforce BOTH hitsMax AND the soft-cap (activeMaxHits) in a single pass
            const cachedIds = roomMem.towerRepairIds;
            if (Array.isArray(cachedIds) && cachedIds.length > 0) {
                const prunedIds = [];
                for (let i = 0, len = cachedIds.length; i < len; i++) {
                    const id = cachedIds[i];
                    const obj = Game.getObjectById(id);
                    if (obj) {
                        const effectiveCap = obj.hitsMax < activeMaxHits ? obj.hitsMax : activeMaxHits;
                        if (obj.hits < effectiveCap) {
                            validTargets.push(obj);
                            prunedIds.push(id);
                        }
                    }
                }
                roomMem.towerRepairIds = prunedIds;
            }
        }

        // 5. Scan Room if Timer Expired OR if we finished repairing our cached batch early
        if (validTargets.length === 0) {
            const allStructures = room.find(FIND_STRUCTURES);
            const damagedStruct = [];

            if (repairState > 10) {
                // Emergency repairState > 10: Heal EVERYTHING in the room up to hitsMax
                activeMaxHits = MAX_WALL_HITS;
                roomMem.towerEmergencyMode = true;

                for (let i = 0, len = allStructures.length; i < len; i++) {
                    const s = allStructures[i];
                    if (s.hits < s.hitsMax) {
                        damagedStruct.push(s);
                    }
                }
            } else {
                roomMem.towerEmergencyMode = false;
                const SMAWTHDeltaEra = SMAWTH.deltaEra(roomName);
                const isDefenseMaxed = SMAWTH.isMaxed(roomName);
                const epoch = Epoch.get(roomName);
                const shiftPeriod = Math.ceil(Math.max(estateSize + currentRCL, 2));
                const endEraMinDelta = smawthLimit / ((1 + repairState) ** (1 + repairState));

                const isOnShift = (epoch % shiftPeriod === 0 || SMAWTHDeltaEra <= endEraMinDelta) && !isDefenseMaxed && siteState == 0;

                if (isOnShift) {
                    activeMaxHits = MAX_WALL_HITS;
                    for (let i = 0, len = allStructures.length; i < len; i++) {
                        const s = allStructures[i];
                        const type = s.structureType;
                        if (
                            (type === STRUCTURE_WALL ||
                                type === STRUCTURE_RAMPART ||
                                type === STRUCTURE_ROAD ||
                                type === STRUCTURE_CONTAINER) &&
                            s.hits < activeMaxHits &&
                            s.hits < s.hitsMax &&
                            (s.hitsMax > 7500 || s.hits < s.hitsMax * 0.5)
                        ) {
                            damagedStruct.push(s);
                        }
                    }
                } else {
                    activeMaxHits = isDefenseMaxed ? MAX_WALL_HITS : 750000 + (1500* epoch); // + ...
                    for (let i = 0, len = allStructures.length; i < len; i++) {
                        const s = allStructures[i];
                        const type = s.structureType;
                        if (
                            (type === STRUCTURE_WALL ||
                                type === STRUCTURE_RAMPART ||
                                type === STRUCTURE_ROAD ||
                                type === STRUCTURE_CONTAINER) &&
                            s.hits < activeMaxHits &&
                            s.hits < s.hitsMax
                        ) {
                            damagedStruct.push(s);
                        }
                    }
                }
            }

            roomMem.towerMaxHits = activeMaxHits;
            roomMem.towerRepairTimer = cacheDuration;

            const numDamaged = damagedStruct.length;
            if (numDamaged > 0) {
                damagedStruct.sort(sortStructuresByHits);

                const limit = numDamaged < REPAIR_BATCH_SIZE ? numDamaged : REPAIR_BATCH_SIZE;
                const newRepairIds = new Array(limit);
                validTargets = new Array(limit);

                for (let i = 0; i < limit; i++) {
                    const s = damagedStruct[i];
                    validTargets[i] = s;
                    newRepairIds[i] = s.id;
                }

                roomMem.towerRepairIds = newRepairIds;
                roomMem.towerRoomClean = false;
            } else {
                roomMem.towerRepairIds = [];
                roomMem.towerRoomClean = true;
                return;
            }
        }

        // 6. Continually Heal Across Cached Queue Without Over-Healing
        let assignedRepairPower = 0;
        let targetIndex = 0;
        const numValid = validTargets.length;

        for (let i = 0; i < numMaintTowers; i++) {
            if (targetIndex >= numValid) break;
            let currentTarget = validTargets[targetIndex];
            let effectiveCap = currentTarget.hitsMax < activeMaxHits ? currentTarget.hitsMax : activeMaxHits;

            while (currentTarget && (currentTarget.hits + assignedRepairPower) >= effectiveCap) {
                targetIndex++;
                assignedRepairPower = 0;
                currentTarget = targetIndex < numValid ? validTargets[targetIndex] : null;
                if (currentTarget) {
                    effectiveCap = currentTarget.hitsMax < activeMaxHits ? currentTarget.hitsMax : activeMaxHits;
                }
            }

            if (!currentTarget) break;

            maintenanceTowers[i].repair(currentTarget);
            assignedRepairPower += 800;
        }
    },

    // ====================================================================
    // HELPER: SIEGE REPAIR
    // ====================================================================
    repairDefenses: function(room, towers) {
        let lowestDefense = null;
        let lowestHits = Infinity;
        const structures = room.find(FIND_STRUCTURES);

        for (let i = 0, len = structures.length; i < len; i++) {
            const s = structures[i];
            const type = s.structureType;
            if (
                (type === STRUCTURE_RAMPART || type === STRUCTURE_WALL) &&
                s.hits < lowestHits &&
                s.hits < s.hitsMax
            ) {
                lowestDefense = s;
                lowestHits = s.hits;
            }
        }

        if (lowestDefense) {
            for (let i = 0, len = towers.length; i < len; i++) {
                towers[i].repair(lowestDefense);
            }
        }
    },

    // ====================================================================
    // HELPER: MATH FUNCTIONS
    // ====================================================================
    calculateTowerDamage: function(range) {
        if (range <= TOWER_OPT_RANGE) return MAX_DMG;
        if (range >= TOWER_MAX_RANGE) return MIN_DMG;
        return MAX_DMG - (range - TOWER_OPT_RANGE) * DMG_FALLOFF_PER_TILE;
    },

    getDamageResistanceFactor: function(creep) {
        if (creep.getActiveBodyparts(TOUGH) === 0) return 1.0;
        let minFactor = 1.0;
        const body = creep.body;
        for (let i = 0, len = body.length; i < len; i++) {
            const part = body[i];
            if (part.type === TOUGH && part.hits > 0 && part.boost && BOOST_RESISTANCE[part.boost] < minFactor) {
                minFactor = BOOST_RESISTANCE[part.boost];
            }
        }
        return minFactor;
    },

    getCreepHealPower: function(creep, baseHeal = 12) {
        if (creep.getActiveBodyparts(HEAL) === 0) return 0;
        let healPower = 0;
        const body = creep.body;
        for (let i = 0, len = body.length; i < len; i++) {
            const part = body[i];
            if (part.type === HEAL && part.hits > 0) {
                const multiplier = (part.boost && BOOST_HEAL[part.boost]) ? BOOST_HEAL[part.boost] : 1;
                healPower += baseHeal * multiplier;
            }
        }
        return healPower;
    },

    calculateEnemyThreat: function(creep) {
        let threat = 0;
        const body = creep.body;
        for (let i = 0, len = body.length; i < len; i++) {
            const part = body[i];
            if (part.hits <= 0) continue;

            const type = part.type;
            const boost = part.boost;
            if (type === ATTACK) {
                const mult = (boost && BOOST_ATTACK[boost]) ? BOOST_ATTACK[boost] : 1;
                threat += 30 * mult;
            } else if (type === RANGED_ATTACK) {
                const mult = (boost && BOOST_RANGED[boost]) ? BOOST_RANGED[boost] : 1;
                threat += 10 * mult;
            } else if (type === WORK) {
                const mult = (boost && BOOST_DISMANTLE[boost]) ? BOOST_DISMANTLE[boost] : 1;
                threat += 50 * mult;
            }
        }
        return threat;
    }
};