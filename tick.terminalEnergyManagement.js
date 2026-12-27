/*
 * CALLED IN: 
 * logic.room
 * ticker/tocker
 * task.terminalFilling (or similar)
 */
const isLocalMineralProfitable = require('tick.isLocalMineralProfitable');

module.exports = {
    saigon: function(roomName) {
    const room = Game.rooms[roomName];
    
    // 1. Validate terminal availability and ownership
    if (!room || !room.terminal || !room.terminal.my || room.terminal.cooldown > 0) return false;

    const defenseMode = Memory.rooms[roomName] ? Memory.rooms[roomName].defenseMode : 0;
    
    // 2. Trigger only under extreme threat
    if (defenseMode <= 8) return false;

    // 3. Retrieve reagents dynamically from Memory
    const reagents = Memory.REQUIRED_REAGENTS || [];
    if (reagents.length === 0) return false;

    // 4. Locate a safe, owned target room with terminal capacity
    let safeRoomName = null;
    for (const otherRoomName in Game.rooms) {
        if (otherRoomName === roomName) continue;
        
        const candidate = Game.rooms[otherRoomName];
        const candidateDefense = Memory.rooms[otherRoomName] ? Memory.rooms[otherRoomName].defenseMode : 0;
        
        // VERIFICATION: Ensure the controller is yours, the terminal is yours, and the room is safe
        if (candidate.controller && candidate.controller.my && candidate.terminal && candidate.terminal.my) {
            if (candidateDefense < 8 && candidate.terminal.store.getFreeCapacity() > 10000) {
                safeRoomName = otherRoomName;
                break;
            }
        }
    }

    if (!safeRoomName) return false;

    // 5. Evacuate Reagents
    for (const res of reagents) {
        const amountInStore = room.terminal.store[res];
        if (amountInStore > 0) {
            const energyCost = Game.market.calcTransactionCost(amountInStore, roomName, safeRoomName);
            
            if (room.terminal.store[RESOURCE_ENERGY] >= energyCost) {
                if (room.terminal.send(res, amountInStore, safeRoomName) === OK) {
                    console.log(`🚁 [SAIGON] Evacuating ${amountInStore} ${res} from ${roomName} to ${safeRoomName}`);
                    return true; 
                }
            }
        }
    }
    return false;
},
    equalize: function(roomName, resourceType = RESOURCE_ENERGY, minSendAmount = 10000, receiverMax = 100000, maxDistance = 7) {
    // 1. Check if the room can currently send
    const room = Game.rooms[roomName];
    const terminalState = Memory.rooms && Memory.rooms[roomName] ? Memory.rooms[roomName].terminalState : null;
    if (!room.terminal || !room.terminal.my || room.terminal.cooldown > 0 || terminalState === null || terminalState < 1 || terminalState >= 3) return;

  
    const currentAmount = room.terminal.store.getUsedCapacity(resourceType) || 0;

    let lowestRoom = room;
    let lowestAmount = currentAmount;

    // 2. Scan observable rooms to find the absolute lowest balance within range
    for (const roomName in Game.rooms) {
        const otherRoom = Game.rooms[roomName];

        if (!otherRoom.controller || !otherRoom.controller.my || !otherRoom.terminal || !otherRoom.terminal.my) {
            continue;
        }

        const distance = Game.map.getRoomLinearDistance(room.name, otherRoom.name);
        if (distance > maxDistance) {
            continue;
        }

        const otherAmount = otherRoom.terminal.store.getUsedCapacity(resourceType) || 0;

        if (otherAmount < lowestAmount) {
            lowestAmount = otherAmount;
            lowestRoom = otherRoom;
        }
    }

    // 3. CONSTRAINT 1: The receiver must be below our maximum allowed threshold
    if (lowestAmount >= receiverMax) return;

    // 4. If this room IS the lowest (or tied for it) in its local cluster, do nothing.
    if (lowestRoom.name === room.name) return;

    // 5. Equalize the two rooms by sending half the difference
    const difference = currentAmount - lowestAmount;
    let sendAmount = Math.floor(difference / 2);

    // 6. CONSTRAINT 2: We must be sending at least our minimum required amount
    if (sendAmount < minSendAmount) return;

    // Calculate Screeps transaction cost
    const cost = Game.market.calcTransactionCost(sendAmount, room.name, lowestRoom.name);

    // 7. Safely handle transaction fees
    if (resourceType === RESOURCE_ENERGY) {
        let availableEnergy = room.terminal.store.getUsedCapacity(RESOURCE_ENERGY);
        
        // If we don't have enough energy for payload + fee, scale it down
        if (sendAmount + cost > availableEnergy) {
            sendAmount = Math.floor(availableEnergy * (sendAmount / (sendAmount + cost)));
            
            // Re-check our minimum send constraint after scaling down
            if (sendAmount < minSendAmount) return; 
        }
    } else {
        // If sending minerals, ensure we have enough energy to pay the fee
        if (room.terminal.store.getUsedCapacity(RESOURCE_ENERGY) < cost) {
            return; 
        }
    }

    // 8. Execute the transfer
    const result = room.terminal.send(resourceType, sendAmount, lowestRoom.name, "Emergency Local Top-Off");
    
    if (result === OK) {
        console.log(`[Local Balance ${room.name}] Sent ${sendAmount} ${resourceType} to ${lowestRoom.name}. Fee: ${cost} energy.`);
    }
},
    tick: function(roomName) {
        // --- 1. VISION CHECK FIRST ---
        // Checking Game.rooms is incredibly cheap. Do it before doing ANY memory checks.
        const room = Game.rooms[roomName];
        if (!room) return; 

        // --- 2. MINIMAL MEMORY INIT ---
        if (!Memory.rooms) Memory.rooms = {};
        if (!Memory.rooms[roomName]) Memory.rooms[roomName] = {};

        // --- 3. TERMINAL CHECK ---
        const terminal = room.terminal;
        
        if (!terminal) {
            // Write-on-change: Only update memory if it isn't ALREADY 0
            if (Memory.rooms[roomName].terminalState !== 0) {
                Memory.rooms[roomName].terminalState = 0;
            }
            return;
        }

        // --- 4. ENERGY MANAGEMENT LOGIC ---
        const terminalEnergy = terminal.store.getUsedCapacity(RESOURCE_ENERGY);
        let newState = 0;
  
        let impliedEnergyCap = 300000  - (Memory.REQUIRED_REAGENTS.length * 3600) - 100000; 
        if (!isLocalMineralProfitable.get(roomName)){
            impliedEnergyCap = 300000 - (Memory.REQUIRED_REAGENTS.length * 7200);
        }
        // FIX 1: Use native Game.time to prevent NaN failures from missing arguments
        // FIX 2: Added parentheses around the modulo divisors to fix order of operations
        if (terminalEnergy < (impliedEnergyCap/10) + ((Game.time * 2) % (impliedEnergyCap/10))) {
            newState = 4;
        } else if (terminalEnergy < (impliedEnergyCap/3) + ((Game.time * 2) % (impliedEnergyCap/3)))  {
            newState = 3;
        } else if (terminalEnergy <  (impliedEnergyCap/2) + ((Game.time * 2) % (impliedEnergyCap/2))) { 
            newState = 2;
        } else if (terminalEnergy >= (impliedEnergyCap/2) + ((Game.time * 2) % (impliedEnergyCap/2)))  {
            newState = 1;
        }
        
        // --- 5. WRITE-ON-CHANGE ---
        // Only write to memory if the state actually changed this tick.
        if (Memory.rooms[roomName].terminalState !== newState) {
            Memory.rooms[roomName].terminalState = newState;
        }
    },

    get: function(roomName) {
        // --- 6. ONE-LINE SHORT-CIRCUIT ---
        // Checks everything safely in one line. If anything is missing, returns 0.
        if (Memory.rooms && Memory.rooms[roomName] && Memory.rooms[roomName].terminalState !== undefined) {
            return Memory.rooms[roomName].terminalState;
        }
        return 0;
    }
};