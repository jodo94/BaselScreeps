/*
 * Module: branch.labor
 * Description: Top-level state and task dispatcher for labor-branch creeps.
 */

const SMADS = require('SMADS');
const taskHarvesting = require('harvest.labor');
const labor = require('work.labor');

const SOURCE_CACHE_TTL = 5;

function sayOnce(creep, text) {
    if (!text || !creep.memory) {
        return;
    }
    if (creep.memory._lastSay !== text) {
        creep.say(text);
        creep.memory._lastSay = text;
    }
}

function getActiveSource(creep) {
    const mem = creep.memory;
    const now = Game.time;

    if (mem._laborSourceId && (!mem._laborSourceTick || now - mem._laborSourceTick < SOURCE_CACHE_TTL)) {
        const cached = Game.getObjectById(mem._laborSourceId);
        if (cached && cached.energy > 0 && cached.room && cached.room.name === creep.room.name) {
            return cached;
        }
    }

    const found = creep.pos.findClosestByRange(FIND_SOURCES_ACTIVE);
    mem._laborSourceId = found ? found.id : null;
    mem._laborSourceTick = now;
    return found;
}

module.exports = {
    /**
     * @param {Creep} creep
     * @param {string} roomName
     */
    run: function(creep, roomName) {
        if (!creep || creep.spawning || !creep.memory || !creep.room) {
            return;
        }

        const mem = creep.memory;

        // 1. Working State Transitions
        if (mem.working === true && creep.store.getUsedCapacity(RESOURCE_ENERGY) < 1) {
            mem.working = false;
            mem._laborSourceId = null;
            if (mem.dfsToken === 1) {
                sayOnce(creep, '😩');
                mem.dfsToken = 0;
                SMADS.push(creep);
            }
        } else if (mem.working !== true && creep.store.getFreeCapacity(RESOURCE_ENERGY) <= 1) {
            mem.working = true;
            if (mem.dfsToken === 0) {
                sayOnce(creep, '😏');
                mem.dfsToken = 1;
            }
        }

        // 2. Task Dispatch
        if (mem.working === true) {
            const source = getActiveSource(creep);
            labor.work(creep, roomName, source);
        } else {
            const source = getActiveSource(creep);
            taskHarvesting.run(creep, roomName, source);
        }
    }
};