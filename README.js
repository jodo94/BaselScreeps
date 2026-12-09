/* 
Todo:
0. Change the mating system in run.Midwife from youngestLabor < matingAge, to:
    0.1 One that stores when in Game.time, a harvester should be born by.
        0.0.0 Creating a variable that calculates how long it takes to make a creep based on body parts (i.e. timeToMake)
        0.1.1 Calculating the next time a harvester should be born, i.e.
                if conditions are met to birth harvester, then born one and
                set Memory.[roomName].nextMatingTime = Game.time + ( -1 * (-1500 - matingAge));
        0.1.2 Making a harvester iff  we're not already making one && gameTime > that room's nextMatingTime 
        0.1.3 Make sure that if nextMatingTime is not already set, then it starts at 0 and makes a harvester to start the loop.
1. Start organizing the labs by object id , alphabetical, sorted in an array or a heap. 
    1.1 Have the feeder check if lab 1 contains XGH20, if it doesn't, fill from terminal OR if it has something in it, purge
    1.2 Second lab, the same but with the catalyzed/tier 3 boost of whatever allows building repair.
    1.3 and so forth, but things that make either of the above and fill those.

2. Start Making Catalyzed Ghodium Acid
    2.1 Have this behavior only override *current* behavior if RCL == 8 & if the number of labs appropriate exist.
    2.2 Have the feeders purge the labs containing the wrong reagents, dumping into terminal.
    2.3 Have the feeders grab from the terminal and place in each lab the correct lab
    2.4 AFTER making the above work, try to get the feeder to grab from the lab, dump to the terminal, and whilst at the terminal, grab the element it needs to the lab on its way back.
    
3. Remote mining
    3.1 For the purpose of automating remote mining, either through scouts or the observer - Make a map in memory that includes:
            3.1.1 Room classification status (unclaimed, reserved by self, reserved by enemy, owned by enemy).
            3.1.2 The quantity, ID, and exact coordinates of energy sources.
            3.1.3 The pathfinding distance (tick cost) from the assigned capital room's storage to each remote source.
            3.1.4 A timestamp (Game.time) of the last observation to ensure data freshness.
            3.1.5 Threat assessment data (presence of Invader Cores, hostile creeps, or keeper lairs).
    
    3.2 Room Evaluation and Assignment
            3.2.1 Establish scoring logic to determine if a room is viable for remote mining (e.g., maximum distance threshold, safe threat level).
            3.2.2 Dynamically pair viable remote rooms to the nearest owned room (capital) that possesses the required spawn capacity.
    
    3.3 Creep Spawning and Logic
            3.3.1 Remote Miners: Implement logic to travel to the remote source, establish a static mining position, and drop/store energy.
            3.3.2 Remote Haulers: Calculate required carry capacity based on the source generation rate and travel distance, then implement logic to transport energy to the capital's storage/link.
            3.3.3 Reservers: Implement logic to spawn creeps with CLAIM body parts to reserve the remote controller, maximizing source energy capacity from 1,500 to 3,000 per 300 ticks.
    
    3.4 Infrastructure Automation
            3.4.1 Automate the placement of container construction sites adjacent to the remote sources.
            3.4.2 Automate the placement of road construction sites bridging the remote containers to the capital room's drop-off point.
            3.4.3 Assign infrastructure maintenance (repairing containers and roads) either to the haulers or to a specialized remote builder creep.
    
    3.5 Threat Response Protocol
            3.5.1 Establish evasion logic for miners and haulers to flee to the capital room upon detecting hostiles.
            3.5.2 Flag the compromised remote room in memory as "unsafe," suspending remote spawning operations for that room until a cooldown timer expires or the threat is neutralized.
4 LIST ALL The Memory. variable spaces/addresses/names, where they're named, etc.
5. Change treasury wealth calculator have set/get/report/ etc properly. 

6. Make sure trader ledger is updated by every 100 trades through a tally kept by structure.terminal.
*/