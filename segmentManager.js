const SegmentManager = {
    // Keep track of which segments this module 'owns'
    managedSegments: new Set(),

    /**
     * Write data to a segment and track it as managed.
     * @param {number} id - Segment ID (0-99)
     * @param {object} data - Data to stringify
     */
    save(id, data) {
        if (id < 0 || id > 99) {
            console.log(`[SegmentManager] Error: ID ${id} is out of bounds.`);
            return;
        }
        RawMemory.segments[id] = JSON.stringify(data);
        this.managedSegments.add(id);
    },

    /**
     * Set specific segments to be publicly readable by other players.
     * @param {number[]} ids - Array of IDs to make public
     */
    setPublic(ids) {
        RawMemory.setPublicSegments(ids);
        console.log(`[SegmentManager] Public segments set to: ${JSON.stringify(ids)}`);
    },

    /**
     * Ensure the segments we care about are actually active.
     * Note: This sets the global active segments for the next tick.
     */
    refreshActive() {
        const ids = Array.from(this.managedSegments);
        RawMemory.setActiveSegments(ids);
    },

    /**
     * Returns a status report of the memory system
     */
    getStatus() {
        return {
            active: RawMemory.getActiveSegments(),
            managed: Array.from(this.managedSegments),
            heapUsage: RawMemory.get().length // Approx size of the RawMemory string
        };
    }
};

module.exports = SegmentManager;