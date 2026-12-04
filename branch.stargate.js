
module.exports = {
    run: function(creep) {
      
        const portalId = '69ea6f4e71d01f18c1fd84a7';
        const portal = Game.getObjectById(portalId);
        
        if(Game.shard.name == 'shard3'){      
            let targetRoom = Memory.portalRoom;
            let thisRoom = creep.room.name;
            let homeRoom = creep.memory.homeRoom;
                if (thisRoom != targetRoom){
                    if (creep.getActiveBodyparts(HEAL) > 0 && (creep.hits < creep.hitsMax)) {
                    creep.heal(creep);
                    creep.say('🩹');}
                    // --- SAFETY LOGIC ---
                    // Define options for avoiding hostiles by 5 squares
                    const safeMoveOpts = {
                 
                    reusePath: 10, 
                    costCallback: function(roomName, costMatrix) {
                        if (roomName === creep.room.name) {
                            let hostiles = creep.room.find(FIND_HOSTILE_CREEPS);
                            if (hostiles.length > 0) {
                                for (let h of hostiles) {
                                    // Define the 6-tile radius box
                                    let minX = Math.max(0, h.pos.x - 3);
                                    let maxX = Math.min(49, h.pos.x + 3);
                                    let minY = Math.max(0, h.pos.y - 3);
                                    let maxY = Math.min(49, h.pos.y + 3);
                
                                    // Mark all tiles in this 13x13 area as unwalkable (255)
                                    for (let x = minX; x <= maxX; x++) {
                                        for (let y = minY; y <= maxY; y++) {
                                            costMatrix.set(x, y, 255);
                                        }
                                    }
                                }
                            }
                        }
                    }
                };
    
                // --- EXECUTION LOGIC ---
        
                       // REPLACED devpath with safe moveTo
                    // We target the center of the room with range 23 to just "get inside"
                    creep.moveTo(new RoomPosition(25, 25, targetRoom), {
                        range: 23,
                        ...safeMoveOpts // Apply the safety matrix
                    });
                }
                else if (thisRoom == targetRoom){
                    creep.moveTo(portal, { visualizePathStyle: { stroke: '#00ffff' } });
                }
        }
        else{
            let claimRoomName = Memory.claimRoomName;
            let creepName = creep.name;
            if (creepName.includes('pioneer')){
                
                creep.memory.role='pioneer';
                creep.memory.branch = 'labor';
                creep.memory.working = false;
                creep.memory.light = 'green';
                creep.memory.dfsToken = '1';
                creep.memory.homeRoom = 'E50S50';
                creep.memory.workingRoom = claimRoomName;
               
            }
            else if (creepName.includes('guard')){
                creep.memory.branch = 'military';
                creep.memory.role='claimGuard';
                creep.memory.working = 'false';
                creep.memory.light = 'green';
                creep.memory.dfsToken = '0';
                creep.memory.homeRoom = 'E50S50';
                creep.memory.workingRoom = claimRoomName;
               
            }
            else if (creepName.includes('claim')){
                creep.memory.branch='military';
                creep.memory.role='claim';
                creep.memory.working = 'false';
                creep.memory.light = 'green';
                creep.memory.dfsToken = '0';
                creep.memory.homeRoom = 'E50S50';
                creep.memory.workingRoom = claimRoomName;
                
            }
        }
        
    }
};