module.exports = {
    checkAndUpdate: function() {
        // 1. Initialize the persistent archive array if it doesn't exist
        if (!Memory.codeUpdateArchive) {
            Memory.codeUpdateArchive = [];
        }

        // 2. Global variables reset on every code push (or server restart). 
        // If this is undefined, the script environment was just rebuilt.
        if (global.codePushed === undefined) {
            global.codePushed = true; 

            // Get the current date in YYYY-MM-DD format based on UTC
            const today = new Date().toISOString().split('T')[0];

            // 3. Check if we've already archived a code push for today
            if (Memory.lastCodeUpdateDate !== today) {
                
                // Calculate ticks elapsed since the last recorded update
                const previousTick = Memory.lastCodeUpdateTick || Game.time;
                const ticksElapsed = Game.time - previousTick;

                // 4. Archive the required data
                Memory.codeUpdateArchive.push({
                    date: today,
                    era: Memory.Era || 0,
                    tick: Game.time,
                    ticksSinceLastUpdate: ticksElapsed
                });

                // 5. Update the memory locks to prevent duplicate daily entries
                Memory.lastCodeUpdateDate = today;
                Memory.lastCodeUpdateTick = Game.time;

                console.log(`📝 [Code Tracker] Daily update detected! Archived Date: ${today} | Era: ${Memory.Era || 0} | Tick: ${Game.time}`);
            }
        }
    }
};