const taskfeederHarvesting = require('harvest.feed');
const feed = require('work.feed');
const SMADS = require('SMADS');

module.exports = {
    /**
     * @param {Creep} creep The creep object to run the logic for.
     * @param {string} roomName The name of the room.
     */
    run: function(creep, roomName) {
        if (!creep || creep.spawning || !creep.room || !creep.memory || !roomName) {
            return;
        }

        const roomMemory = Memory.rooms && Memory.rooms[roomName];
        if (!roomMemory) {
            return;
        }

        const SMADSResult = SMADS.get(roomName);
        const storageState = roomMemory.storageState;
        const terminal = creep.room.terminal;

        if (creep.memory.working === true && creep.store.getUsedCapacity() === 0) {
            creep.memory.working = false;
        } else if (
            creep.memory.working !== true &&
            (creep.store.getFreeCapacity() < 1 || (creep.ticksToLive < SMADSResult && storageState === 1))
        ) {
            creep.memory.working = true;
        }

        if (creep.memory.working === true) {
            feed.work(creep, roomName, storageState);
        } else {
            taskfeederHarvesting.run(creep, roomName, terminal, storageState, SMADSResult);
        }
    }
};