/**
 * TowerTool: Decay-Aware Optimal Placement
 * TO USE: require('TowerTool').visualizeOptimalTowers('ROOM_NAME')
 */

var TowerTool = {
    visualizeOptimalTowers: function(roomName) {
        const room = Game.rooms[roomName];
        if (!room) return "Error: No vision in " + roomName;

        const targets = room.find(FIND_STRUCTURES, {
            filter: (s) => s.structureType === STRUCTURE_ROAD || s.structureType === STRUCTURE_RAMPART
        });

        if (targets.length === 0) return "No maintenance targets found.";

        const terrain = room.getTerrain();
        
        // 1. Calculate Weights based on Decay Rates & Strategic Value
        const points = targets.map(s => {
            let decayWeight = 0;

            if (s.structureType === STRUCTURE_ROAD) {
                // Swamp roads decay 5x faster than plain roads (25k hp vs 5k hp)
                const isSwamp = terrain.get(s.pos.x, s.pos.y) === TERRAIN_MASK_SWAMP;
                decayWeight = isSwamp ? 5 : 1;
            } else if (s.structureType === STRUCTURE_RAMPART) {
                // Ramparts decay at 1 hit/tick, but have high strategic importance.
                // We weight them heavily to ensure 100% tower efficiency during sieges.
                decayWeight = 10; 
            }

            return {
                x: s.pos.x,
                y: s.pos.y,
                weight: decayWeight
            };
        });

        // 2. Initialize 6 Centroids (RCL 8)
        let centroids = _.sample(points, 6).map(p => ({ x: p.x, y: p.y }));

        // 3. K-Means Optimization Loop
        for (let iter = 0; iter < 20; iter++) {
            let clusters = Array.from({ length: 6 }, () => []);

            // Assign targets to nearest tower cluster
            points.forEach(p => {
                let minDist = Infinity;
                let closestIndex = 0;
                centroids.forEach((c, i) => {
                    let d = Math.pow(p.x - c.x, 2) + Math.pow(p.y - c.y, 2);
                    if (d < minDist) {
                        minDist = d;
                        closestIndex = i;
                    }
                });
                clusters[closestIndex].push(p);
            });

            // Re-center towers to the weighted center of gravity
            centroids = clusters.map((cluster, i) => {
                if (cluster.length === 0) return centroids[i];
                
                let totalWeight = _.sum(cluster, 'weight');
                let newX = _.sum(cluster, p => p.x * p.weight) / totalWeight;
                let newY = _.sum(cluster, p => p.y * p.weight) / totalWeight;
                
                let rx = Math.round(newX);
                let ry = Math.round(newY);

                // Ensure we don't place towers on natural walls
                if (terrain.get(rx, ry) === TERRAIN_MASK_WALL) {
                    return centroids[i]; 
                }
                return { x: rx, y: ry };
            });
        }

        // 4. Visual Output
        console.log("--- Decay-Aware Tower Placements for " + roomName + " ---");
        centroids.forEach((c, i) => {
            // Visual circle to indicate placement
            room.visual.circle(c.x, c.y, {
                fill: '#00ccff', 
                radius: 0.45, 
                opacity: 0.4, 
                stroke: '#ffffff',
                strokeWidth: 0.05
            });
            
            room.visual.text("T" + (i + 1), c.x, c.y + 0.15, { 
                font: 0.5, 
                color: '#ffffff', 
                style: 'italic'
            });
            
            console.log("Tower " + (i + 1) + " (Optimal for Decay): {x: " + c.x + ", y: " + c.y + "}");
        });

        return "Decay-aware visualization complete. Note how towers drift toward swamps and ramparts.";
    }
};

module.exports = TowerTool;