/**
 * ==============================================================================
 * MODULE: tick.resolutionManagement.js
 * ==============================================================================
 * Macroeconomic & Computational Overview:
 * Acts as a dynamic "Image Resolution Manager" for the empire. As the number of
 * estates (Memory.numOfEstates) or CPU bucket errors (Memory.linearResolutionScale)
 * increases, the module scales down computational "resolution" to preserve the
 * CPU bucket:
 *   1. Lowers the SMAWTHDeltaEra wall-progression ceiling.
 *   2. Scales down per-room execution probability/frequency.
 *   3. Scales up pathfinding step repetition (reusePath in MOVE_OPTS) so labor
 *      creeps recalculate A* paths less frequently as the empire grows.
 *   4. Scales up market ORDER_CACHE_TTL so Game.market.getAllOrders() runs less
 *      frequently under heavier empire load.
 *   5. Scales up tower maintenance cache duration to reduce structure scans.
 *   6. Scales down the controller ticksToDowngrade multiplier (downgradeFactor)
 *      toward a safe floor.
 * ==============================================================================
 */

const BASE_SMAWTH_CEILING = 300000000;
const SMAWTH_FLOOR = 1000;
const MIN_ESTATES = -10;
const LOG_RESOLUTION_SCALE = 0;
const MIN_ORDER_CACHE_TTL = 15;
const MIN_LINEAR_SCALE = -10;
const MAX_LINEAR_SCALE = 22;

// Upgrader Downgrade Factor Bounds
const MIN_DOWNGRADE_FACTOR = 20000;
const MAX_DOWNGRADE_FACTOR = 25000;
const DOWNGRADE_SCALE_NUMERATOR = 640000;

// Cooldowns & thresholds for automatic linear scale adjustments
const ERROR_COOLDOWN_TICKS = 1750;    // Minimum ticks between +1 penalty increments
const RECOVERY_COOLDOWN_TICKS = 1750; // Minimum ticks between -1 recovery step-downs
const HEALTHY_BUCKET_THRESHOLD = 9000;


function formatSigned(num) {
    if (num > 0) return `+${num}`;
    return `${num}`;
}

function clampLinearScale(value) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return 0;
    return Math.min(MAX_LINEAR_SCALE, Math.max(MIN_LINEAR_SCALE, numeric));
}

module.exports = {
    /**
     * Internal helper so set() and get() always compute the exact same estate key.
     */
    _getEstateCount: function() {
        const baseEstates = Math.max((Memory.numOfEstates || 0), MIN_ESTATES);
        const linearScale = clampLinearScale(Memory.linearResolutionScale);

        return Math.max(MIN_ESTATES, (baseEstates + linearScale) * (2 ** LOG_RESOLUTION_SCALE));
    },

    /**
     * Increments Memory.linearResolutionScale by +1 (up to MAX_LINEAR_SCALE)
     * when a CPU bucket error occurs. Gated by a tick cooldown so sustained
     * low-bucket ticks don't runaway-scale.
     *
     * @param {boolean} [force=false] - Bypass the tick cooldown if true.
     * @param {number} [bucket=Game.cpu.bucket] - Current CPU bucket for logging.
     * @returns {Object} The active resolution state object.
     */
    recordBucketError: function(force = false, bucket = Game.cpu.bucket) {
        const currentScale = clampLinearScale(Memory.linearResolutionScale);
        if (Memory.linearResolutionScale !== currentScale) {
            Memory.linearResolutionScale = currentScale;
        }

        if (currentScale >= MAX_LINEAR_SCALE) {
            return this.get();
        }

        const lowBucketOverride = Number.isFinite(bucket) && bucket < 10 && currentScale < 50 && this.getEstates() > -1;
        const nextAllowed = Memory.nextResolutionChangeTick || 0;
        if (!force && !lowBucketOverride && Game.time < nextAllowed) {
            return this.get();
        }

        Memory.linearResolutionScale = clampLinearScale(currentScale + 1);
        Memory.nextResolutionChangeTick = Game.time + ERROR_COOLDOWN_TICKS;

        const data = this.set();
        console.log(`⚠️ [Resolution Manager] CPU Bucket low (${bucket})! Linear Scale stepped UP to ${formatSigned(Memory.linearResolutionScale)} (Effective Estates: ${data.estates}).`);
        Game.notify(`⚠️ [Resolution Manager] CPU Bucket low (${bucket})! Linear Scale stepped UP to ${formatSigned(Memory.linearResolutionScale)} (Effective Estates: ${data.estates}).`);
        return data;
    },

    /**
     * Steps Memory.linearResolutionScale down by -1 if above MIN_LINEAR_SCALE,
     * the CPU bucket is healthy (>= HEALTHY_BUCKET_THRESHOLD), and the recovery
     * cooldown has elapsed.
     *
     * @param {number} [bucket=Game.cpu.bucket] - Current CPU bucket.
     * @returns {Object} The active resolution state object.
     */
    tryStepDown: function(bucket = Game.cpu.bucket) {
        const currentScale = clampLinearScale(Memory.linearResolutionScale);
        if (Memory.linearResolutionScale !== currentScale) {
            Memory.linearResolutionScale = currentScale;
        }
        if (currentScale <= MIN_LINEAR_SCALE) return this.get();

        const nextAllowed = Memory.nextResolutionChangeTick || 0;
        if (typeof bucket === 'number' && bucket >= HEALTHY_BUCKET_THRESHOLD && Game.time >= nextAllowed) {
            Memory.linearResolutionScale = clampLinearScale(currentScale - 1);
            Memory.nextResolutionChangeTick = Game.time + RECOVERY_COOLDOWN_TICKS;

            const data = this.set();
            console.log(`✅ [Resolution Manager] Bucket healthy (${bucket}). Linear Scale stepped DOWN to ${formatSigned(Memory.linearResolutionScale)} (Effective Estates: ${data.estates}).`);
            Game.notify(`✅ [Resolution Manager] Bucket healthy (${bucket}). Linear Scale stepped DOWN to ${formatSigned(Memory.linearResolutionScale)} (Effective Estates: ${data.estates}).`);
            return data;
        }

        return this.get();
    },

    /**
     * Sets the linear resolution scale to a target value (clamped to
     * [MIN_LINEAR_SCALE, MAX_LINEAR_SCALE]) and recalculates all cached metrics.
     *
     * @param {number} [value=0] - Target linear scale value.
     * @returns {Object} The updated resolution state object.
     */
    resetLinearScale: function(value = 0) {
        Memory.linearResolutionScale = clampLinearScale(value);
        Memory.nextResolutionChangeTick = Game.time + ERROR_COOLDOWN_TICKS;

        const data = this.set();
        console.log(`🔄 [Resolution Manager] Linear Scale set to ${formatSigned(Memory.linearResolutionScale)} (Effective Estates: ${data.estates}).`);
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
        if (Memory.TreasurySolvent === false) {
            solvDenominator = 3;
        }
        if (Memory.atWar === 1) {
            solvDenominator = 10;
            estates = estates + 10;
        }

        const safeEstates = Math.max(1, estates);
        const limiterFunction = Math.ceil(Math.min(1000, Math.max(1, (4/3)*(safeEstates ** 2))));

        // 1. SMAWTH Delta Era Limit
        const smawthDeltaLimit = Math.max((BASE_SMAWTH_CEILING / limiterFunction), SMAWTH_FLOOR) / (1 + solvDenominator);

        // 2. Room Execution update limiter and room Scale Probability
        const frequentUpdateLimiter = limiterFunction;
        const midwifeLimiter = Math.ceil(limiterFunction * 2) + 1;
        const scaleProbability = 1 / ((4/3)*(safeEstates ** 4));

        // 3. Pathfinding Step Repetition (reusePath): Scales with estate count
        const reusePath = Math.max(Math.ceil(limiterFunction/12) , 10);

        // 4. Market Order Cache TTL: Scales above the 15-tick minimum floor
        const orderCacheTTL = Math.ceil(Math.max(MIN_ORDER_CACHE_TTL,  frequentUpdateLimiter + 5));

        // 5. Tower Maintenance Cache Duration
        const towerCacheDuration = Math.ceil(frequentUpdateLimiter + 20);

        // 6. Controller Downgrade Factor
        const clampedExp = Math.min(safeEstates, 20);
        const downgradeFactor = (Math.min(
            MAX_DOWNGRADE_FACTOR,
            Math.max(MIN_DOWNGRADE_FACTOR, midwifeLimiter) + Math.floor(DOWNGRADE_SCALE_NUMERATOR / (2 ** clampedExp))
        )) / (1 + (solvDenominator / 3));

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

    tick: function() {
        return this.set();
    },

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

    getEstates: function() {
        return this.get().estates;
    },

    getSmawthLimit: function() {
        return this.get().smawthDeltaLimit;
    },

    getFrequentUpdateLimiter: function() {
        return this.get().frequentUpdateLimiter;
    },

    getMidwifeLimiter: function() {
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

   report: function() {
        const data = this.get();
        const gameTime = Game.time;
        const rawEstates = Memory.numOfEstates !== undefined ? Memory.numOfEstates : 'undefined (using floor)';
        const linearScale = clampLinearScale(Memory.linearResolutionScale);
        const cooldownRemaining = Math.max((Memory.nextResolutionChangeTick || 0) - Game.time, 0);
        const updateLimiter = Math.max(1, data.frequentUpdateLimiter ?? 1);
        const midwifeLimiter = Math.max(1, data.midwifeLimiter ?? this.getMidwifeLimiter() ?? 1);
        const updateStatus = ((gameTime % updateLimiter === 0) || gameTime % (updateLimiter + 1) === 0 )? 'ACTIVE THIS TICK' : 'NOT ACTIVE THIS GAMETICK';
        const midwifeStatus = ((gameTime % midwifeLimiter === 0)  || gameTime % (midwifeLimiter + 1) === 0 ) ? 'ACTIVE THIS TICK' : 'NOT ACTIVE THIS GAMETICK';
        const probPercent = ((data.scaleProbability ?? 0) * 100).toFixed(4);
        const cpuUsed = Game.cpu.getUsed();
        const bucket = Game.cpu.bucket;
        const warFlag = Memory.atWar === 1 ? 'ACTIVE (+10 estates)' : 'inactive';
        const solvencyFlag = Memory.TreasurySolvent === false ? 'INSOLVENT' : 'solvent';

        console.log(`\n=== 🖥️ EMPIRE RESOLUTION REPORT (${Game.shard.name} | Tick: ${gameTime})`);
        console.log(`Used: ${cpuUsed.toFixed(2)} | Bucket: ${bucket} | War: ${warFlag} | Treasury: ${solvencyFlag}`);
        console.log(`Raw Memory.numOfEstates : ${rawEstates}`);
        console.log(`Linear Scale (Estates)  : ${formatSigned(linearScale)} (Cooldown: ${cooldownRemaining} ticks)`);
        console.log(`Log Scale Factor        : ${LOG_RESOLUTION_SCALE} (Multiplier: ${2 ** LOG_RESOLUTION_SCALE}x)`);
        console.log(`Effective Estates (x)   : ${data.estates}`);
        console.log(`------------------------------------------------------------`);
        console.log(`1. SMAWTH Delta Limit   : ${(data.smawthDeltaLimit ?? 0).toLocaleString()} hits/Era`);
        console.log(`2. Update Modulo        : Every ${updateLimiter.toLocaleString()} ticks | ${updateStatus}`);
        console.log(`2b. Midwife Limiter     : Every ${midwifeLimiter.toLocaleString()} ticks | ${midwifeStatus}`);
        console.log(`3. Scale Probability    : ${(data.scaleProbability ?? 0).toFixed(6)} (${probPercent}% per tick)`);
        console.log(`4. Pathfinding Reuse    : ${data.reusePath} steps`);
        console.log(`5. Move Options Object  : ${JSON.stringify(data.moveOpts)}`);
        console.log(`6. Market Order TTL     : Every ${data.orderCacheTTL} ticks`);
        console.log(`7. Tower Cache Duration : ${data.towerCacheDuration} ticks`);
        console.log(`8. RCL Downgrade Factor : ${(data.downgradeFactor ?? 0).toLocaleString()} * RCL (RCL8: ${((data.downgradeFactor ?? 0) * 8).toLocaleString()} ticks)`);
        console.log(`============================================================\n`);

        return data;
    }
};