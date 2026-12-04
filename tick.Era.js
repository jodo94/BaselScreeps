/*
 * Module code goes here. Use 'module.exports' to export things:
 * module.exports.thing = 'a thing';
 *
 * You can import it from another modules like this:
 * var mod = require('tick.Era');
 * mod.thing == 'a thing'; // true
 */

module.exports = {
    
    tick: function() {
        if (typeof Memory.Era === 'undefined') {
            Memory.Era = 0;
        }
        if (typeof Memory.goalpostEra === 'undefined') {
            Memory.goalpostEra = 57600;
        }
        // Initialize the threshold target if it does not exist
        if (typeof Memory.nextEraTick === 'undefined') {
            Memory.nextEraTick = Game.time + Memory.goalpostEra;
        }

        // Threshold check: Guarantees execution even if delayed by a CPU timeout
        if (Game.time >= Memory.nextEraTick) {
            Memory.Era += 1;
            // Set the next threshold relative to the current time
            Memory.nextEraTick = Game.time + Memory.goalpostEra;
        }
    },
    
    get: function() {
        const answer = Memory.Era;

        // Return 0 if it hasn't been initialized yet to avoid NaN errors
        if (typeof answer === 'undefined') {
            return 0; 
        }

        return answer;
    },

    /**
     * Calculates the exact number of ticks remaining until the next Era rollover.
     * @returns {number} Ticks remaining
     */
    ticksToNextEra: function() {
        // Fallbacks in case this is called before tick() initializes memory
        if (typeof Memory.goalpostEra === 'undefined') {
            Memory.goalpostEra = 57600;
        }
        if (typeof Memory.nextEraTick === 'undefined') {
            // If the threshold isn't set, the next Era is exactly one full cycle away
            return Memory.goalpostEra;
        }
        
        // Calculate remaining ticks based on the threshold
        const remainingTicks = Memory.nextEraTick - Game.time;

        // Safety catch: If another module calls this right as the Era is rolling over
        // but before tick() has updated it, prevent returning a negative number.
        return remainingTicks > 0 ? remainingTicks : 0;
    }
    
};