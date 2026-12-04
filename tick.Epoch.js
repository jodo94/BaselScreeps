/*
 * Module code goes here. Use 'module.exports' to export things:
 * module.exports.thing = 'a thing';
 *
 * You can import it from another modules like this:
 * var mod = require('tick.Epoch');
 * mod.thing == 'a thing'; // true
 */

module.exports = {
    
    tick: function(roomName){

         if (!Memory.rooms) {
            Memory.rooms = {};
        }

        // Ensure the memory structure exists for the specific room
        if (!Memory.rooms[roomName]) {
            Memory.rooms[roomName] = {};
        }
        if (!Memory.rooms[roomName].Epoch) {
            Memory.rooms[roomName].Epoch = 0;
        }
        if (typeof Memory.goalpostEpoch== 'undefined'){
            Memory.goalpostEpoch = 3600;
        }

        
        if(Game.time % Memory.goalpostEpoch == 0){
            Memory.rooms[roomName].Epoch+=1;
           
            
        }
    },
    get: function(roomName) {
        // Using _.get is a safe way to access nested properties in memory.
        const answer=  Memory.rooms[roomName].Epoch

        if (!answer || answer.length === 0) {
            return 0; // Return 0 if there's no history to avoid dividing by zero.
        }


        return answer;
    }
    
};
