/*
 * Module code goes here. Use 'module.exports' to export things:
 * module.exports.thing = 'a thing';
 *
 * You can import it from another modules like this:
 * var mod = require('branch.labor');
 * mod.thing == 'a thing'; // true
 */
var SMADS = require('SMADS');

var taskHarvesting = require('harvest.labor');
var labor = require('work.labor');

module.exports = {
    /**
     * @param {Creep} creep The creep object to run the logic for.
     */
    run: function(creep, roomName) {
        
     

        //===================================================================================
        //=============== --- Step 1: Find non-working-related targets --- ==================
        //===================================================================================
        //Switch to harvesting mode if the creep's energy store is empty
        // Find the closest active energy source
        
        let source = creep.pos.findClosestByRange(FIND_SOURCES_ACTIVE);

        //===================================================================================
        //=============== --- Step 2: Manage the creep's working state ---===================
        //===================================================================================
        
       
        if (creep.memory.working == true && creep.store.getUsedCapacity(RESOURCE_ENERGY) < 1) {
                    creep.memory.working = false;
                    if (creep.memory.dfsToken == 1) {
                        
                        creep.say('😩');
                        creep.memory.dfsToken = 0;
                        SMADS.push(creep);
                    }
                    
        }
                // Switch to working mode if the creep's energy store is full
        else if (creep.memory.working == false && creep.store.getFreeCapacity(RESOURCE_ENERGY) <= 1) {
                    creep.memory.working = true;
                    if(creep.memory.dfsToken == 0){
                        creep.say('😏');
                        creep.memory.dfsToken = 1;
                        
                    }
        }

        //===================================================================================
        //======== --- Step 3: Execute the creep's tasks based on its state ---==============
        //===================================================================================
        // If the creep has energy to deliver
        if (creep.memory.working == true ) {
            labor.work(creep, roomName, source);
        }
        
        else {
            // Check for an active energy source
                // Run the harvesting task
                taskHarvesting.run(creep,roomName, source);
        }
    }
};