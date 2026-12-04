module.exports = {     
    run: function(creep, roomName, mineral){
       
       if (mineral){
           if (creep.harvest(mineral) == ERR_NOT_IN_RANGE ) {
               // FIX: Changed 'source' to 'mineral'
               creep.moveTo(mineral, {visualizePathStyle: {stroke: '#ffff00'}});
           }
       }
    } // FIX: Added missing closing brace
};