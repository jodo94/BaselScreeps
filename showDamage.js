/*
 * Module: showDamage
 * Usage: require('showDamage') in main.js
 * Console Command: showDamage('W1N1')
 */

global.showDamage = function(roomName) {
    const room = Game.rooms[roomName];
    if (!room) return `❌ Room ${roomName} is not visible or valid.`;

    // 1. Find all damaged structures
    const damagedStructures = room.find(FIND_STRUCTURES, {
        filter: (s) => s.hits < s.hitsMax
    });

    if (damagedStructures.length === 0) return `✅ No damaged structures found in ${roomName}.`;

    // 2. Loop through and draw visuals
    damagedStructures.forEach(structure => {
        let color = '#ffffff'; // Default White (Roads/Misc)
        
        // Color Coding
        if (structure.structureType == STRUCTURE_WALL || structure.structureType == STRUCTURE_RAMPART) {
            color = '#ff0000'; // Red for Defenses
        } else if (structure.structureType == STRUCTURE_CONTAINER) {
            color = '#ffff00'; // Yellow for Containers
        }

        // Draw Circle
        room.visual.circle(structure.pos, {
            fill: 'transparent',
            radius: 0.5,
            stroke: color,
            strokeWidth: 0.15,
            opacity: 0.8
        });

        // Draw Health Percentage text roughly centered
        let percent = Math.floor((structure.hits / structure.hitsMax) * 100);
        
        // Special display for Walls/Ramparts (show 'K' for thousands instead of %)
        // because % is meaningless on a 300M hit wall
        let label = `${percent}%`;
        if (structure.structureType == STRUCTURE_WALL || structure.structureType == STRUCTURE_RAMPART) {
             label = `${(structure.hits / 1000).toFixed(0)}k`;
        }

        room.visual.text(label, structure.pos.x, structure.pos.y + 0.2, {
            color: color,
            font: 0.4,
            stroke: '#000000',
            strokeWidth: 0.05
        });
    });

    return `👁️ Visualizing ${damagedStructures.length} damaged structures in ${roomName}.`;
};

module.exports = {
    // This module doesn't need to export anything specific, 
    // just requiring it executes the global assignment above.
};