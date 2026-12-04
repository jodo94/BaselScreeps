const decayAnalyzer = require('tick.decayAnalyzer');

const CharlieScore = {
    /**
     * Calculates the Charlie Score for a given room.
     */
    calculate: function(roomName, SMAWTHDeltaEra, SMADSResult) {
        const baseDecay = decayAnalyzer.get(roomName) || 0; // gets the total energy decay rate per tick of the room
        const decayRatePerDeltaEra = 3600 * 8 * Math.ceil(baseDecay); // converts from per tick to per DeltaEra
        
        // Fetch the logistical distance
        let rclDistance = this.getControllerToSourceCenterDistance(roomName); 

        // Failsafe: If we lack vision/distance, default to 1 to prevent division by zero/NaN
        if (rclDistance === null || rclDistance === 0) {
            rclDistance = 1; 
        }
        
        let srcDistance = this.getInterSourceDistance(roomName);
        if  (srcDistance === null || srcDistance === 0) {
            srcDistance = 1; 
        }

        // Updated denominator incorporating the distance multiplier
        const denominator = (1000000 * (SMADSResult)) * rclDistance * srcDistance; // distance from spawn
        
        if (denominator === 0) return 0; 
        
        // Updated formula with the 75x multiplier
        return Math.ceil(75*50*50* (SMAWTHDeltaEra - decayRatePerDeltaEra) / denominator);
    },

    set: function(roomName, SMAWTHDeltaEra, SMADSResult) {
        if (!Memory.rooms) Memory.rooms = {};
        if (!Memory.rooms[roomName]) Memory.rooms[roomName] = {};
        
        // Calculate ONCE to save CPU
        const newScore = this.calculate(roomName, SMAWTHDeltaEra, SMADSResult);
        const currentScore = Memory.rooms[roomName].CharlieScore;

        // Update if it doesn't exist OR if the new score is strictly higher
        if (currentScore === undefined || newScore > currentScore) {
            Memory.rooms[roomName].CharlieScore = newScore;
        }
    },

    get: function(roomName, SMAWTHDeltaEra, SMADSResult) {
        if (!Memory.rooms) Memory.rooms = {};
        if (!Memory.rooms[roomName]) Memory.rooms[roomName] = {};
        
        // Use strict check against undefined in case a score naturally evaluates to 0
        if (Memory.rooms[roomName].CharlieScore === undefined){
            this.set(roomName, SMAWTHDeltaEra, SMADSResult);
        }
        
        return Memory.rooms[roomName].CharlieScore;
    },
    
    getControllerToSourceCenterDistance: function(roomName) {
        if (!Memory.rooms) Memory.rooms = {};
        if (!Memory.rooms[roomName]) Memory.rooms[roomName] = {};
            
        if (!Memory.rooms[roomName].ControllertoSourceCenterDistance) {
            return this.setControllerToSourceCenterDistance(roomName);
        } else {
            return Memory.rooms[roomName].ControllertoSourceCenterDistance;
        }
    },

    /**
     * Calculates the distance from the controller to the average coordinate of all sources.
     */
    setControllerToSourceCenterDistance: function(roomName) {
        const room = Game.rooms[roomName];
        
        // Failsafe: Ensure we have vision in the room and it has a controller
        if (!room || !room.controller) return null;

        const sources = room.find(FIND_SOURCES);
        if (sources.length === 0) return null;

        // Sum the X and Y coordinates of all sources
        let totalX = 0;
        let totalY = 0;

        for (const source of sources) {
            totalX += source.pos.x;
            totalY += source.pos.y;
        }

        // Calculate the average coordinates and round to the nearest integer
        const avgX = Math.round(totalX / sources.length);
        const avgY = Math.round(totalY / sources.length);

        // Create a RoomPosition object for the calculated center
        const sourceCenterPos = new RoomPosition(avgX, avgY, roomName);
        
        // Linear/Chebyshev Distance (very cheap CPU cost)
        const dist = room.controller.pos.getRangeTo(sourceCenterPos);
        Memory.rooms[roomName].ControllertoSourceCenterDistance = dist;
        return dist;
    },

    /**
     * Retrieves the stored distance between the sources in the room, calculating it if necessary.
     */
    getInterSourceDistance: function(roomName) {
        if (!Memory.rooms) Memory.rooms = {};
        if (!Memory.rooms[roomName]) Memory.rooms[roomName] = {};
        
        // Strict check against undefined since 0 is a valid distance (1 source)
        if (Memory.rooms[roomName].InterSourceDistance === undefined) {
            return this.setInterSourceDistance(roomName);
        } else {
            return Memory.rooms[roomName].InterSourceDistance;
        }
    },

    /**
     * Calculates the maximum Chebyshev distance between sources in a room.
     */
    setInterSourceDistance: function(roomName) {
        const room = Game.rooms[roomName];
        
        if (!room) return null;

        const sources = room.find(FIND_SOURCES);
        
        // If there is 1 or fewer sources, the distance between sources is effectively 0
        if (sources.length <= 1) {
            Memory.rooms[roomName].InterSourceDistance = 0;
            return 0;
        }

        let maxDistance = 0;

        // Loop through pairs to find the maximum Chebyshev distance
        // getRangeTo natively uses Math.max(Math.abs(x1-x2), Math.abs(y1-y2))
        for (let i = 0; i < sources.length; i++) {
            for (let j = i + 1; j < sources.length; j++) {
                const dist = sources[i].pos.getRangeTo(sources[j]);
                if (dist > maxDistance) {
                    maxDistance = dist;
                }
            }
        }

        Memory.rooms[roomName].InterSourceDistance = maxDistance;
        return maxDistance;
    }
};

module.exports = CharlieScore;