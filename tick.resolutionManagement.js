/**
 * ==============================================================================
 * MODULE: tick.resolutionManagement.js
 * ==============================================================================
 * Macroeconomic & Computational Overview:
 * Acts as a dynamic "Image Resolution Manager" for the empire. As the number of 
 * estates (Memory.numOfEstates) or CPU bucket errors (Memory.linearResolutionScale)
 * increases, the module scales down computational "resolution" to preserve the 
 * CPU bucket:
 *   1. Lowers the SMAWTHDeltaEra wall-progression ceiling exponentially.
 *   2. Scales down per-room execution probability quadratically (1 / x^2).
 *   3. Scales up pathfinding step repetition (reusePath in MOVE_OPTS) so labor 
 *      creeps recalculate A* paths less frequently as the empire grows.
 *   4. Scales up market ORDER_CACHE_TTL so Game.market.getAllOrders() runs less 
 *      frequently under heavier empire load.
 *   5. Scales up tower maintenance cache duration ((x / 2)^2) to reduce 
 *      room.find(FIND_STRUCTURES) scans during peacetime.
 *   6. Scales down the controller ticksToDowngrade multiplier (downgradeFactor)
 *      asymptotically toward a safe 1,000 * RCL floor to reduce upgrader CPU load.
 * ==============================================================================
 */

const BASE_SMAWTH_CEILING = 800000000; 
const MIN_ESTATES = 2;
const LOG_RESOLUTION_SCALE = 0;
const MIN_ORDER_CACHE_TTL = 15;

// Upgrader Downgrade Factor Bounds (Equals 6,000 at 7 estates; never drops below 1,000)
const MIN_DOWNGRADE_FACTOR = 5000;
const MAX_DOWNGRADE_FACTOR = 25000;
const DOWNGRADE_SCALE_NUMERATOR = 640000;

// Cooldowns & thresholds for automatic linear scale adjustments
const ERROR_COOLDOWN_TICKS = 1000;    // Minimum ticks between +1 penalty increments
const RECOVERY_COOLDOWN_TICKS = 3000; // Minimum ticks between -1 recovery step-downs
const HEALTHY_BUCKET_THRESHOLD = 7000;

module.exports = {
    /**
     * Internal helper so set() and get() always compute the exact same estate key.
     */
    _getEstateCount: function() {
        const baseEstates = Math.max((Memory.numOfEstates || 0), MIN_ESTATES);
        const linearScale = (Memory.linearResolutionScale || 0);

        return (baseEstates + linearScale) * (2 ** LOG_RESOLUTION_SCALE);
    },

    /**
     * Increments Memory.linearResolutionScale by +1 when a CPU bucket error occurs.
     * Gated by a tick cooldown so sustained low-bucket ticks don't runaway-scale.
     * 
     * @param {boolean} [force=false] - Bypass the tick cooldown if true.
     * @returns {Object} The active resolution state object.
     */
    recordBucketError: function(force = false) {
        const nextAllowed = Memory.nextResolutionChangeTick || 0;
        if (!force && Game.time < nextAllowed) {
            return this.get();
        }

        Memory.linearResolutionScale = (Memory.linearResolutionScale || 0) + 1;
        Memory.nextResolutionChangeTick = Game.time + ERROR_COOLDOWN_TICKS;

        const data = this.set();
        console.log(`⚠️ [Resolution Manager] CPU Bucket error! Linear Scale stepped UP to +${Memory.linearResolutionScale} (Effective Estates: ${data.estates}).`);
        return data;
    },

    /**
     * Steps Memory.linearResolutionScale down by -1 if it is above 0, the CPU 
     * bucket is healthy (>= 9000), and the recovery cooldown has elapsed.
     * 
     * @param {number} [bucket=Game.cpu.bucket] - Current CPU bucket.
     * @returns {Object} The active resolution state object.
     */
    tryStepDown: function(bucket = Game.cpu.bucket) {
        const currentScale = Memory.linearResolutionScale || 0;
        if (currentScale <= -10) return this.get();

        const nextAllowed = Memory.nextResolutionChangeTick || 0;
        if (bucket >= HEALTHY_BUCKET_THRESHOLD && Game.time >= nextAllowed) {
            Memory.linearResolutionScale = currentScale - 1;
            Memory.nextResolutionChangeTick = Game.time + RECOVERY_COOLDOWN_TICKS;

            const data = this.set();
            console.log(`✅ [Resolution Manager] Bucket healthy (${bucket}). Linear Scale stepped DOWN to +${Memory.linearResolutionScale} (Effective Estates: ${data.estates}).`);
            return data;
        }

        return this.get();
    },

    /**
     * Resets the linear resolution scale back to 0 (or a custom value) and 
     * recalculates all cached resolution metrics.
     * 
     * @param {number} [value=0] - Target linear scale value.
     * @returns {Object} The updated resolution state object.
     */
    resetLinearScale: function(value = 0) {
        Memory.linearResolutionScale = Math.max(value, 0);
        Memory.nextResolutionChangeTick = Game.time + ERROR_COOLDOWN_TICKS;

        const data = this.set();
        console.log(`🔄 [Resolution Manager] Linear Scale reset to +${Memory.linearResolutionScale} (Effective Estates: ${data.estates}).`);
        return data;
    },

    /**
     * Evaluates current estate count, calculates all resolution metrics, and caches 
     * them in both Memory and global heap.
     * 
     * @returns {Object} The complete resolution state object.
     */
    set: function() {
        let estates = this._getEstateCount();
        let solvDenominator = 0;
        if ( Memory.TreasurySolvent == false){
            solvDenominator = 3;
        }
        if (Memory.atWar == 1){
            solvDenominator = 10;
            let oldEstates = estates;
            estates = oldEstates + 10;
        }
        // 1. SMAWTH Delta Era Limit: 4,096,000,000 / 2^estates (Equals 32,000,000 at 7 estates)
        const smawthDeltaLimit =Math.min( 50000000, Math.max((BASE_SMAWTH_CEILING / (2 ** estates)), 2000000))/(1+solvDenominator);
    
        // 2. Room Execution update limiter and room Scale Probability: 1 / estates^2
        const limiterFunction =  Math.ceil((estates ** 2)/2);
        const frequentUpdateLimiter = Math.max(1,limiterFunction);
        const midwifeLimiter = Math.max(1, limiterFunction*2)
        const scaleProbability = 1 / (estates ** 4);

        // 3. Pathfinding Step Repetition (reusePath): Scales with estate count
        const reusePath = Math.min(Math.ceil(2 ** estates), 75);

        // 4. Market Order Cache TTL: Scales quadratically above the 15-tick minimum floor
        const orderCacheTTL = Math.max(MIN_ORDER_CACHE_TTL, frequentUpdateLimiter );

        // 5. Tower Maintenance Cache Duration: (estates) ** 2
    
        const towerCacheDuration = Math.ceil(estates ** 2);

        // 6. Controller Downgrade Factor: 2,000 + (640,000 / 2^estates), capped at 20,000 (Equals 7,000 at 7 estates)
        const downgradeFactor =(Math.min(
            MAX_DOWNGRADE_FACTOR,
            (MIN_DOWNGRADE_FACTOR + Math.floor(DOWNGRADE_SCALE_NUMERATOR / (2 ** estates)))
        ))/(1+(solvDenominator/3));

        const resolutionData = {
            estates: estates,
            smawthDeltaLimit: smawthDeltaLimit,
            frequentUpdateLimiter: frequentUpdateLimiter,
            midwifeLimiter: midwifeLimiter,
            scaleProbability: scaleProbability,
            reusePath: reusePath,
            moveOpts: { reusePath: reusePath, maxRooms: 1 },
            orderCacheTTL: orderCacheTTL,
            towerCacheDuration: towerCacheDuration,
            downgradeFactor: downgradeFactor
        };

        // Persist in Memory and bind to global heap for 0-CPU O(1) access
        Memory.resolution = resolutionData;
        global.resolutionCache = resolutionData;

        return resolutionData;
    },

    /**
     * Alias for set() to maintain structural parity with standard tick.* modules.
     */
    tick: function() {
        return this.set();
    },

    /**
     * Retrieves the full resolution object in O(1) time.
     * Automatically recalculates if Memory.numOfEstates or Memory.linearResolutionScale changed.
     */
   get: function() {
    const currentEstates = this._getEstateCount();

    if (
        global.resolutionCache &&
        global.resolutionCache.estates === currentEstates &&
        global.resolutionCache.downgradeFactor !== undefined &&
        global.resolutionCache.midwifeLimiter !== undefined
    ) {
        return global.resolutionCache;
    }

    if (
        Memory.resolution &&
        Memory.resolution.estates === currentEstates &&
        Memory.resolution.downgradeFactor !== undefined &&
        Memory.resolution.midwifeLimiter !== undefined
    ) {
        global.resolutionCache = Memory.resolution;
        return global.resolutionCache;
    }

    return this.set();
    },

    /**
     * Direct O(1) getters for specific resolution properties.
     */
    getEstates: function() {
        return this.get().estates;
    },

    getSmawthLimit: function() {
        return this.get().smawthDeltaLimit;
    },

    getFrequentUpdateLimiter: function() {
        return this.get().frequentUpdateLimiter;
    },
    
    getMidwifeLimiter: function(){
        return this.get().midwifeLimiter;
    },

    getScaleProbability: function() {
        return this.get().scaleProbability;
    },

    getMoveOpts: function() {
        return this.get().moveOpts;
    },

    getOrderCacheTTL: function() {
        return this.get().orderCacheTTL;
    },

    getTowerCacheDuration: function() {
        return this.get().towerCacheDuration;
    },

    getDowngradeFactor: function() {
        return this.get().downgradeFactor;
    },

    /**
     * Retrieves all current resolution metrics and prints a formatted 
     * diagnostic table to the Screeps console.
     * 
     * @returns {Object} The active resolution state object.
     */
       report: function() {
        const data = this.get();
        const rawEstates = Memory.numOfEstates !== undefined ? Memory.numOfEstates : 'undefined (using floor)';
        const linearScale = Memory.linearResolutionScale || 0;
        const cooldownRemaining = Math.max((Memory.nextResolutionChangeTick || 0) - Game.time, 0);
        const midwifeLimiter = data.midwifeLimiter ?? this.getMidwifeLimiter();
        const probPercent = (data.scaleProbability * 100).toFixed(4);
    
        console.log(`\n=== 🖥️ EMPIRE RESOLUTION REPORT (${Game.shard.name} | Tick: ${Game.time}) ===`);
        console.log(`Raw Memory.numOfEstates : ${rawEstates}`);
        console.log(`Linear Scale (+Estates) : +${linearScale} (Cooldown: ${cooldownRemaining} ticks)`);
        console.log(`Log Scale Factor        : ${LOG_RESOLUTION_SCALE} (Multiplier: ${2 ** LOG_RESOLUTION_SCALE}x)`);
        console.log(`Effective Estates (x)   : ${data.estates}`);
        console.log(`------------------------------------------------------------`);
        console.log(`1. SMAWTH Delta Limit   : ${(data.smawthDeltaLimit ?? 0).toLocaleString()} hits/Era`);
        console.log(`2. Update Modulo        : Every ${(data.frequentUpdateLimiter ?? 1).toLocaleString()} ticks`);
        console.log(`2b. Midwife Limiter     : Every ${(midwifeLimiter ?? 1).toLocaleString()} ticks`);
        console.log(`3. Scale Probability    : ${data.scaleProbability.toFixed(6)} (${probPercent}% per tick)`);
        console.log(`4. Pathfinding Reuse    : ${data.reusePath} steps`);
        console.log(`5. Move Options Object  : ${JSON.stringify(data.moveOpts)}`);
        console.log(`6. Market Order TTL     : Every ${data.orderCacheTTL} ticks`);
        console.log(`7. Tower Cache Duration : ${data.towerCacheDuration} ticks`);
        console.log(`8. RCL Downgrade Factor : ${(data.downgradeFactor ?? 0).toLocaleString()} * RCL (RCL8: ${((data.downgradeFactor ?? 0) * 8).toLocaleString()} ticks)`);
        console.log(`============================================================\n`);
    
        return data;
    }
};