/*
- Module: role.reserveHarvester
- Description: RCL 8 source-locked harvester that reserves a source slot,
-              memorizes the closest eligible link (>3 tiles from controller) and container to its source,
-              measures travel time on arrival, harvests its assigned source,
-              and tries transferring to the memorized link first, then container.
 */

const resolutionManagement = require('tick.resolutionManagement');

const CONTROLLER_LINK_MIN_RANGE = 3;

function isEligibleSourceLink(room, link) {
    if (!room || !link || link.structureType !== STRUCTURE_LINK) {
        return false;
    }
    const controller = room.controller;
    if (!controller) {
        return true;
    }
    return link.pos.getRangeTo(controller.pos) > CONTROLLER_LINK_MIN_RANGE;
}

function memorizeSourceDropoffs(creep, source, mem, res) {
    const room = creep.room;
    const controller = room.controller;

    if (mem.sourceLinkId !== undefined && mem.sourceContainerId !== undefined) {
        if (!mem.sourceLinkId) {
            return;
        }
        const existingLink = Game.getObjectById(mem.sourceLinkId);
        if (existingLink && isEligibleSourceLink(room, existingLink)) {
            return;
        }
        // Invalidate stale/controller-adjacent link memo and re-evaluate
        mem.sourceLinkId = undefined;
        if (res) {
            res.linkId = undefined;
        }
    }

    // Prefer reservation-level memo if already computed and still eligible
    if (res && res.linkId !== undefined && res.containerId !== undefined) {
        let linkValid = true;
        if (res.linkId) {
            const resLink = Game.getObjectById(res.linkId);
            linkValid = Boolean(resLink && isEligibleSourceLink(room, resLink));
        }
        if (linkValid) {
            mem.sourceLinkId = res.linkId;
            mem.sourceContainerId = res.containerId;
            return;
        }
    }

    const structures = room.find(FIND_STRUCTURES, {
        filter: (s) => s.structureType === STRUCTURE_LINK || s.structureType === STRUCTURE_CONTAINER
    });

    let closestLink = null;
    let closestLinkDist = Infinity;
    let closestContainer = null;
    let closestContainerDist = Infinity;

    for (let i = 0; i < structures.length; i++) {
        const s = structures[i];
        const dist = source.pos.getRangeTo(s.pos);

        if (s.structureType === STRUCTURE_LINK) {
            const distFromController = controller ? s.pos.getRangeTo(controller.pos) : Infinity;
            if (distFromController > CONTROLLER_LINK_MIN_RANGE && dist < closestLinkDist) {
                closestLinkDist = dist;
                closestLink = s;
            }
        } else if (s.structureType === STRUCTURE_CONTAINER && dist < closestContainerDist) {
            closestContainerDist = dist;
            closestContainer = s;
        }
    }

    const linkId = closestLink ? closestLink.id : null;
    const containerId = closestContainer ? closestContainer.id : null;

    mem.sourceLinkId = linkId;
    mem.sourceContainerId = containerId;

    if (res) {
        res.linkId = linkId;
        res.containerId = containerId;
    }
}

function tryTransferToMemorizedDropoff(creep, mem) {
    const link = mem.sourceLinkId ? Game.getObjectById(mem.sourceLinkId) : null;
    if (
        link &&
        isEligibleSourceLink(creep.room, link) &&
        link.store &&
        link.store.getFreeCapacity(RESOURCE_ENERGY) > 0
    ) {
        const res = creep.transfer(link, RESOURCE_ENERGY);
        if (res === OK || res === ERR_NOT_IN_RANGE) {
            if (res === ERR_NOT_IN_RANGE) {
                creep.moveTo(link, resolutionManagement.getMoveOpts());
            }
            return true;
        }
    }

    const container = mem.sourceContainerId ? Game.getObjectById(mem.sourceContainerId) : null;
    if (container && container.store && container.store.getFreeCapacity(RESOURCE_ENERGY) > 0) {
        const res = creep.transfer(container, RESOURCE_ENERGY);
        if (res === OK || res === ERR_NOT_IN_RANGE) {
            if (res === ERR_NOT_IN_RANGE) {
                creep.moveTo(container, resolutionManagement.getMoveOpts());
            }
            return true;
        }
    }

    return false;
}

module.exports = {
    run: function(creep, roomName) {
        if (!creep || creep.spawning || !creep.memory || !creep.room) return;

        const mem = creep.memory;
        const source = mem.sourceId ? Game.getObjectById(mem.sourceId) : null;
        if (!source) return;

        const moveOpts = resolutionManagement.getMoveOpts();
        const homeRoom = mem.homeRoom || roomName;
        const roomMem = Memory.rooms && Memory.rooms[homeRoom];
        const res = roomMem && roomMem.sourceReservations && roomMem.sourceReservations[mem.sourceId];

        // 1. Move to reserved slot (if configured) or adjacent to the source
        const targetPos = mem.slotPos
            ? new RoomPosition(mem.slotPos.x, mem.slotPos.y, homeRoom)
            : source.pos;
        const desiredRange = mem.slotPos ? 0 : 1;

        if (!creep.pos.inRangeTo(targetPos, desiredRange)) {
            creep.moveTo(targetPos, moveOpts);
            return;
        }

        // 2. Memorize closest eligible link & container to this source once
        memorizeSourceDropoffs(creep, source, mem, res);

        // 3. Record actual travel time once on first arrival
        if (res && !mem._arrived) {
            mem._arrived = true;
            if (typeof mem.birthTime === 'number') {
                const elapsed = Math.max(0, Math.min(100, Game.time - mem.birthTime));
                res.travelTicks = elapsed;
            }
            if (!res.slotPos) {
                res.slotPos = { x: creep.pos.x, y: creep.pos.y };
            }
            res.creepName = creep.name;
            res.pendingCreepName = null;
            res.pendingUntil = 0;
        }

        // 4. Offload when full: memorized eligible link first, then memorized container
        if (creep.store.getUsedCapacity(RESOURCE_ENERGY) > 0 && creep.store.getFreeCapacity(RESOURCE_ENERGY) === 0) {
            if (tryTransferToMemorizedDropoff(creep, mem)) {
                return;
            }
        }

        // 5. Harvest the assigned source
        if (source.energy > 0) {
            creep.harvest(source);
        }
    }
};