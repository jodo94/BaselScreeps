/*
 * Module: bucketTracker
 * Description: Measures CPU bucket additions exclusively within the [1000, 9000] operational band,
 * explicitly ignoring drops caused by pixel generation.
 */

module.exports = {
    run: function(currentBucket) {
        // 1. Initialize memory structures if they don't exist
        if (!Memory.bucketTracker) {
            Memory.bucketTracker = {
                lastBucket: currentBucket,
                totalAdded: 0,
                validTicks: 0
            };
        }

        const tracker = Memory.bucketTracker;
        const previousBucket = tracker.lastBucket;

        // 2. Explicitly ignore drops due to pixel generation (dropping from the 10,000 cap)
        if (previousBucket >= 9900 && currentBucket < previousBucket) {
            tracker.lastBucket = currentBucket;
            return;
        }

        // 3. Check if BOTH the previous and current bucket readings fall strictly within the [10, 9000] band
        if (
            previousBucket >= 10 && previousBucket <= 9000 &&
            currentBucket >= 10 && currentBucket <= 9000
        ) {
            const delta = currentBucket - previousBucket;

            //  count  (change)
         
                tracker.totalAdded += delta;
                tracker.validTicks += 1;
            
        }
        if (tracker.totalAdded >= (Number.MAX_SAFE_INTEGER/2) + 0.5)  {
            console.log(`📊 BucketTracker: Threshold of 100,000,000 total added points reached (${tracker.validTicks} valid ticks). Executing automatic reset.`);
            this.reset();
            return;
        }

        // 4. Update the rolling reference point for the next tick
        tracker.lastBucket = currentBucket;
    },

    /**
     * Calculates the average bucket addition per valid tick within the target band.
     * @returns {number} Average bucket gain.
     */
    getAverageGain: function() {
        if (!Memory.bucketTracker || Memory.bucketTracker.validTicks === 0) {
            return 0;
        }
        return Memory.bucketTracker.totalAdded / Memory.bucketTracker.validTicks;
    },

    /**
     * Resets the tracking metrics.
     */
    reset: function() {
        delete Memory.bucketTracker;
        console.log("📊 BucketTracker: Statistics reset.");
    }
};