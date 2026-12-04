const taskfeederHarvesting = require('harvest.feed');
const feed = require('work.feed');
const SMADS = require('SMADS');

module.exports = {
    /**
     * @param {Creep} creep The creep object to run the logic for.
     * @param {string} roomName The name of the room.
     */
    run: function(creep, roomName) {
        if (creep.spawning) return;

        const SMADSResult = SMADS.get(roomName);
        let storageState = Memory.rooms[roomName].storageState;
        let terminal = creep.room.terminal;

        // Manage working state
        if (creep.memory.working == true && creep.store.getUsedCapacity() === 0) {
            creep.memory.working = false;
        } else if (
            creep.memory.working == false &&
            (creep.store.getFreeCapacity() < 1 || (creep.ticksToLive < SMADSResult && storageState == 1))
        ) {
            creep.memory.working = true;
        }

        // Execute tasks based on state
        if (creep.memory.working == true) {
            feed.work(creep, roomName, storageState);
        } else {
            taskfeederHarvesting.run(creep, roomName, terminal, storageState, SMADSResult);
        }
    }
};