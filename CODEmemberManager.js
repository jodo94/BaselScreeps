const MEMBER_SEGMENT = 0;
const members = ['Hamlet'];

const CODEmemberManager = {
    /**
     * Saves the list of member usernames to the segment.
     */
    setMembers() {
        const data = { members };
        RawMemory.segments[MEMBER_SEGMENT] = JSON.stringify(data);
        RawMemory.setActiveSegments([MEMBER_SEGMENT]);
        
        console.log(`[CODEmemberManager] Member list updated: ${members.length} members stored.`);
    },

    /**
     * Retrieves the array of members from the segment.
     * @returns {string[]} Array of usernames
     */
    getMembers() {
        const data = RawMemory.segments[MEMBER_SEGMENT];
        if (!data) return [];

        try {
            return JSON.parse(data).members || [];
        } catch (e) {
            console.error(`[CODEmemberManager] Error parsing member segment: ${e}`);
            return [];
        }
    },

    /**
     * Makes the member list segment public so others can see it.
     */
    publish() {
        RawMemory.setPublicSegments([MEMBER_SEGMENT]);
        console.log(`[CODEmemberManager] Member list is now public.`);
    }
};

module.exports = CODEmemberManager;
