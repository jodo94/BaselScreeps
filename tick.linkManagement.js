/*
 * tick.linkManagement.js
 * Automatically determines a 'Master Link' (center to sources, > 4 tiles from RCL)
 * and 'RCL Links' (<= 4 tiles from RCL). 
 * Sender links prioritize filling an available RCL link first only if spawnState == 0,
 * otherwise falling back to the Master Link.
 * If valid targets are full, ONLY the sender link closest to an active source will offload 
 * energy to empty sender links furthest from active sources.
 */

module.exports = {
    tick: function(roomName) {
        const room = Game.rooms[roomName];
        if (!room || !room.controller || !room.controller.my) return;
        const links = room.find(FIND_MY_STRUCTURES, { filter: s => s.structureType === STRUCTURE_LINK });
        if (links.length < 2) return; // Minimum 2 links required for a network

        if (!Memory.rooms[roomName]) Memory.rooms[roomName] = {};

        // 1. Establish Network Topology (Recalculated every 1000 ticks for CPU optimization)
        if (Game.time % 1000 === 0 || !Memory.rooms[roomName].masterLinkId) {
            // Identify the Upgrader (RCL) Links (can be more than one)
            const rclLinks = links.filter(l => l.pos.getRangeTo(room.controller) <= 4);
            Memory.rooms[roomName].rclLinkIds = rclLinks.map(l => l.id);
        
            // Identify the Master Link
            const sources = room.find(FIND_SOURCES);
            let masterLink = null;
        
            if (sources.length > 0) {
                // Calculate geometric center of all sources
                const avgX = Math.round(_.sum(sources, s => s.pos.x) / sources.length);
                const avgY = Math.round(_.sum(sources, s => s.pos.y) / sources.length);
                const centerPos = new RoomPosition(avgX, avgY, roomName);
        
                // Filter candidates: Must be > 4 tiles away from the controller
                let candidates = links.filter(l => 
                    l.pos.getRangeTo(room.controller) > 4 && 
                    sources.every(s => l.pos.getRangeTo(s) > 3)
                );
        
                if (candidates.length > 0) {
                    // Find the candidate closest to the geometric center of the sources
                    masterLink = candidates.reduce((closest, link) => {
                        return (link.pos.getRangeTo(centerPos) < closest.pos.getRangeTo(centerPos)) ? link : closest;
                    });
                    Memory.rooms[roomName].masterLinkId = masterLink.id;
                }
            }
        
            // Erase all existing blue, brown, master-designated, or RCL-designated flags in the room
            const existingFlags = room.find(FIND_FLAGS, f => 
                f.color === COLOR_BLUE || f.name.startsWith('Master_') ||
                f.color === COLOR_BROWN || f.name.startsWith('RCL_')
            );
            existingFlags.forEach(flag => flag.remove());
        
            // Place the new blue flag on the active master link position
            if (masterLink) {
                room.createFlag(masterLink.pos, 'Master_' + roomName, COLOR_BLUE);
            }

            // Place the new brown flags on all active RCL link positions
            rclLinks.forEach((link, index) => {
                room.createFlag(link.pos, 'RCL_' + roomName + '_' + index, COLOR_BROWN);
            });
        }

        // 2. Execute Energy Transfers
        const masterLinkId = Memory.rooms[roomName].masterLinkId;
        const rclLinkIds = Memory.rooms[roomName].rclLinkIds || [];
        const spawnState = Memory.rooms[roomName].spawnState;
        
        const masterLink = Game.getObjectById(masterLinkId);
        const rclLinks = rclLinkIds.map(id => Game.getObjectById(id)).filter(Boolean);
        
        // Cache active sources for the fallback transfer calculation
        const activeSources = room.find(FIND_SOURCES_ACTIVE);
        
        // Determine the single sender link closest to an active source
        let closestSenderToSourceId = null;
        if (activeSources.length > 0) {
            const senders = links.filter(l => l.id !== masterLinkId && !rclLinkIds.includes(l.id));
            if (senders.length > 0) {
                let minDistance = Infinity;
                senders.forEach(sender => {
                    const distToNearestSource = Math.min(...activeSources.map(s => sender.pos.getRangeTo(s)));
                    if (distToNearestSource < minDistance) {
                        minDistance = distToNearestSource;
                        closestSenderToSourceId = sender.id;
                    }
                });
            }
        }

        links.forEach(link => {
            // If it is NOT the Master Link and NOT an RCL link, it is a Sender (Source) Link
            if (link.id !== masterLinkId && !rclLinkIds.includes(link.id)) {
                
                // If the sender has enough energy and is off cooldown
                if (link.store.getUsedCapacity(RESOURCE_ENERGY) >= 100 && link.cooldown === 0) {
                    
                    // Priority 1: Fill the first available RCL Link directly ONLY if spawnState == 0
                    const targetRclLink = (spawnState == 0)
                        ? rclLinks.find(l => l.store.getFreeCapacity(RESOURCE_ENERGY) > 100)
                        : null;
                    
                    if (targetRclLink) {
                        link.transferEnergy(targetRclLink);
                    }
                    // Priority 2: Fall back to the Master Link for base economy
                    else if (masterLink && masterLink.store.getFreeCapacity(RESOURCE_ENERGY) > 100) {
                        link.transferEnergy(masterLink);
                    }
                    // Priority 3: If RCL (when spawnState == 0) and Master are full, and an active source exists,
                    // ONLY the sender link closest to an active source will transfer to empty senders.
                    else if (activeSources.length > 0 && link.id === closestSenderToSourceId) {
                        let emptySenders = links.filter(l => 
                            l.id !== masterLinkId && 
                            !rclLinkIds.includes(l.id) && 
                            l.id !== link.id && 
                            l.store.getFreeCapacity(RESOURCE_ENERGY) > 100
                        );

                        if (emptySenders.length > 0) {
                            emptySenders.sort((a, b) => {
                                // Calculate distance to nearest active source for link A
                                const distA = Math.min(...activeSources.map(s => a.pos.getRangeTo(s)));
                                // Calculate distance to nearest active source for link B
                                const distB = Math.min(...activeSources.map(s => b.pos.getRangeTo(s)));
                                
                                // Sort descending: Largest distance ("least closest") is placed first
                                return distB - distA; 
                            });

                            link.transferEnergy(emptySenders[0]);
                        }
                    }
                }
            }
        });
    }
};