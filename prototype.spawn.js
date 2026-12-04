const NameGenerator = require('creepNames');
const storageEnergyManagement = require('tick.storageEnergyManagement');
module.exports = function() {
    // create a new function for StructureSpawn
    StructureSpawn.prototype.createCustomCreep =
      
        /* BODY PARTS- To give each screep a body part that fulfills a function, 
            we must expend energy from the spawn/extensions to do so. The required 
            costs of body parts are as so-
            */
        function(rcl,energy,branchName,roleName, roomName, repairState, SMADSResult) {
           
            // create a balanced body as big as possible with the given energy
            // FIX: Define currentRCL by checking the spawn's current room controller
            const storageState = storageEnergyManagement.get(roomName);
            const currentRCL = rcl;
            let startToken = 0;
            let creepName = NameGenerator.getRandomName();
            let capitalRoom = Memory.capitalRoom;
            var numberOfParts = Math.floor(energy / 200);
            var  moveParts = numberOfParts;
            if (numberOfParts > 16){
                numberOfParts = 16;
                moveParts =16;
            }
            var body = [];
                if (branchName == 'decoy'){
                    body.push(MOVE);
                    body.push(MOVE);
                    body.push(MOVE);
                    body.push(RANGED_ATTACK);
                    body.push(HEAL);
                    body.push(ATTACK);
                    
                    
                }
                else if (roleName == 'feeder' || (roleName == 'broker' && roomName != capitalRoom)){
                        
                            const costWorkUnit = 100;
                            const costCarryUnit = 100; //50 for carry, 50 for moving
                            let currentEnergy = energy;
                            let workCount = 0;
                            let carryCount = 0;
                            let moveCount = 0; 
                            const canAddUnit = (count) => (carryCount + workCount + moveCount + count) <= 50;
                            
                       
                             
                                if (currentEnergy >= costWorkUnit && canAddUnit(1)) {
                                workCount++;
                                currentEnergy -= costWorkUnit;
                                }

                                   while (currentEnergy >= costCarryUnit && canAddUnit(2)) {
                                       carryCount += 1;
                                        moveCount += 1;
                                        currentEnergy -= costCarryUnit;
                                    }
                                let denominator = 1.5;
                                if (Game.shard.name == 'shard3' && roomName == Memory.fatherRoom){
                                    denominator = 1;
                                }
                                
                                for (let i = 0; i < workCount; i++) body.push(WORK);
          
                                for (let i = 0; i < Math.ceil(carryCount/1.5); i++) body.push(CARRY);
                                for (let i = 0; i < Math.ceil(moveCount/1.5); i++) body.push(MOVE); 
                            
                }
                else if (branchName == 'military'){
                   startToken = 1;
                    if (roleName == 'unionRecon') {
                        /*const costToughUnit = 10 + (50 * 1); 
                          let currentEnergy = energy;
        
                            let toughCount = 0;
                            let moveCount = 0;
                            
                        const canAddUnit = (count) => (toughCount + moveCount + count) <= 50;
                            while (currentEnergy >= costToughUnit && canAddUnit(6)) {
                                toughCount++;
                                moveCount += 1;
                                currentEnergy -= costToughUnit;
                            }
                            for (let i = 0; i < toughCount; i++) body.push(TOUGH);
                            for (let i = 0; i < moveCount; i++) body.push(MOVE);
                        */
                              body.push(MOVE);
                              body.push(MOVE);
                              body.push(ATTACK);
                        }
                        
                    else if (roleName == 'reserver' || roleName == 'claim') {
                        
                            const costClaimUnit = 600 + (50 * 4);  // 800
                            const costHealUnit = 250 + (50 * 5);   // 500
                            const costAttackUnit = 80 + (50 * 5);  // 330
                            const costToughUnit = 10 + (50 * 5);   // 260
                            
                            let currentEnergy = energy;
                            let claimCount = 0;
                            let healCount = 0;
                            let attackCount = 0;
                            let toughCount = 0;
                            let moveCount = 0;
                        
                            const canAddUnit = (count) => (claimCount + healCount + attackCount + toughCount + moveCount + count) <= 50;
                        
                            // 1. Mandatory: Initial Survivability (1 Heal Unit)
                            if (currentEnergy >= costClaimUnit && canAddUnit(5)) {
                                claimCount++;
                                moveCount += 4;
                                currentEnergy -= costClaimUnit;
                            }
                               /*                  if (currentEnergy >= costClaimUnit && canAddUnit(6)) {
                                claimCount++;
                                moveCount += 5;
                                currentEnergy -= costClaimUnit;
                            }*/
                            // 3. Filler: Leftover energy goes to claime
                           while (currentEnergy >= costClaimUnit && canAddUnit(5)) {
                                moveCount += 4;
                                currentEnergy -= costClaimUnit;
                            }
                        
                            // 5. Assemble Body (Standard Defensive Order)
                            for (let i = 0; i < toughCount; i++) body.push(TOUGH);
                            for (let i = 0; i < moveCount; i++) body.push(MOVE);
                            
                            for (let i = 0; i < attackCount; i++) body.push(ATTACK);
                            for (let i = 0; i < claimCount; i++) body.push(CLAIM);
                            for (let i = 0; i < healCount; i++) body.push(HEAL);
                        }
    
                    else if (roleName == 'dismantler'|| roleName == 'VanguardDismantler') {
                            for (let i = 0; i < Math.ceil(numberOfParts/16); i++) body.push(TOUGH);
                            for (let i = 0; i < numberOfParts/8; i++) body.push(WORK);
                            for (let i = 0; i < numberOfParts/2; i++) body.push(MOVE);
                        }
                    else if (roleName == 'claimGuard' || roleName == 'unionGuard' || roleName == 'Vanguard') {
                        // Ratio for Plains (non-swamp) Fatigueless: 1 MOVE part per 1 HEAVY part.
                        // Heavy parts = ATTACK, RANGED_ATTACK, HEAL, TOUGH.
                    
                        // Unit Costs (1 Heavy Part + 1 MOVE Part)
                        const costHealUnit   = 250 + 50; // 300
                        const costAttackUnit = 80 + 50;  // 130
                        const costRangedUnit = 150 + 50; // 200
                        const costToughUnit  = 10 + 50;  // 60
                        const bundleCost     = costHealUnit + costAttackUnit + costRangedUnit; // 630
                    
                        let currentEnergy = energy;
                    
                        let healCount   = 0;
                        let attackCount = 0;
                        let rangedCount = 0;
                        let toughCount  = 0;
                        let moveCount   = 0;
                    
                        // 1. Mandatory: First HEAL Unit (2 parts: 1 HEAL, 1 MOVE)
                        if (currentEnergy >= costHealUnit) {
                            healCount++;
                            moveCount++;
                            currentEnergy -= costHealUnit;
                        }
                    
                        // 2. Mandatory: First ATTACK Unit (2 parts: 1 ATTACK, 1 MOVE)
                        if (currentEnergy >= costAttackUnit) {
                            attackCount++;
                            moveCount++;
                            currentEnergy -= costAttackUnit;
                        }
                    
                        // 3. Fill: Maximize HEAL + ATTACK + RANGED_ATTACK Bundles (6 parts per iteration)
                        while (currentEnergy >= bundleCost && (healCount + attackCount + rangedCount + toughCount + moveCount + 6) <= 50) {
                            healCount++;
                            attackCount++;
                            rangedCount++;
                            moveCount += 3;
                            currentEnergy -= bundleCost;
                        }
                    
                        // 4. Filler: Add TOUGH units with remaining energy/space (2 parts per iteration)
                        while (currentEnergy >= costToughUnit && (healCount + attackCount + rangedCount + toughCount + moveCount + 2) <= 50) {
                            toughCount++;
                            moveCount++;
                            currentEnergy -= costToughUnit;
                        }
                    
                        // 5. Assemble Body
                        // Optimal Damage Order: TOUGH (hit first) -> RANGED_ATTACK -> ATTACK -> MOVE -> HEAL (hit last)
                        for (let i = 0; i < toughCount; i++)  body.push(TOUGH);
                        for (let i = 0; i < rangedCount; i++) body.push(RANGED_ATTACK);
                        for (let i = 0; i < attackCount; i++) body.push(ATTACK);
                        for (let i = 0; i < moveCount; i++)   body.push(MOVE);
                        for (let i = 0; i < healCount; i++)   body.push(HEAL);
                    }
                }
                else if (branchName == 'labor'){
                    
                    // round down to nearest multiple of 10 if ≥10
                    /*if (roleName == 'pioneer') {
                        
                        for (let i = 0; i < numberOfParts/3; i++) body.push(CARRY);
                        for (let i = 0; i < numberOfParts/3; i++) body.push(WORK);
                        for (let i = 0; i < numberOfParts; i++) body.push(MOVE);
                    }*/
                    

// HARVESTER BODY (Now includes RCL 8 Upgraders)
                    if (roleName == 'harvester' || roleName == 'pioneer' || roleName == 'builder' ||roleName == 'extractor' || roleName == 'retired' || (roleName == 'broker' && roomName == capitalRoom)||  (roleName == 'upgrader' && currentRCL === 8 && storageState == 0)) {

                        for (let i = 0; i < numberOfParts; i++) body.push(CARRY);
                        for (let i = 0; i < numberOfParts; i++) body.push(WORK);
                        for (let i = 0; i < Math.ceil(moveParts); i++) body.push(MOVE);
                        
                    }
                    if (roleName == 'upgrader' && currentRCL === 8 && storageState == 1){
                        for (let i = 0; i < numberOfParts/4; i++) body.push(CARRY);
                        for (let i = 0; i < numberOfParts/4; i++) body.push(WORK);
                        for (let i = 0; i < Math.ceil(moveParts/4); i++) body.push(MOVE);
                    }
                    
                    // STANDARD UPGRADER BODY (RCL < 8)
                    if (roleName == 'upgrader' && currentRCL < 8) {
                  
                        let currentEnergy = energy;
                        let workCount = 0;
                        let carryCount = 0;
                        let moveCount = 0;

                        // Helper to ensure we never exceed 50 body parts
                        const canAddUnit = (count) => (workCount + carryCount + moveCount + count) <= 50;

                        // 1. Baseline: Ensure it can at least function (Cost: 200)
                        if (currentEnergy >= 200 && canAddUnit(3)) {
                            workCount++;
                            carryCount++;
                            moveCount++;
                            currentEnergy -= 200;
                        }

                        // 2. Bulk Addition: Using your intended ratio of roughly 4 WORK : 1 CARRY : 1 MOVE
                        // Cost per block: (4 * 100) + 50 + 50 = 500 energy | Parts: 6
                        const blockCost = 500;
                        while (currentEnergy >= blockCost && canAddUnit(6)) {
                            workCount += 4;
                            carryCount += 1;
                            moveCount += 1;
                            currentEnergy -= blockCost;
                        }

                        // 3. Filler: Squeeze in remaining WORK parts (100 energy each) if there's room
                        while (currentEnergy >= 100 && canAddUnit(1)) {
                            workCount++;
                            currentEnergy -= 100;
                        }

                        // 4. Filler: Squeeze in remaining CARRY or MOVE parts (50 energy each)
                        let toggle = true;
                        while (currentEnergy >= 50 && canAddUnit(1)) {
                            if (toggle) carryCount++;
                            else moveCount++;
                            toggle = !toggle;
                            currentEnergy -= 50;
                        }
                       
                            let denominator = 1;
                        
                        if (SMADSResult > 10){
                            denominator = 2;
                        }
                        // 5. Assemble Body
                        for (let i = 0; i < Math.ceil(workCount/(2*denominator)); i++) body.push(WORK);
                        for (let i = 0; i < carryCount; i++) body.push(CARRY);
                        for (let i = 0; i < moveCount; i++) body.push(MOVE);
                    }
                }
                else if (branchName == 'stargate'){
                     creepName = branchName.concat(roleName);
    
                    if (roleName == 'reserver' || roleName == 'claim') {
                            
                            const costClaimUnit = 600 + (50 * 4);  // 800
                            const costHealUnit = 250 + (50 * 5);   // 500
                            const costAttackUnit = 80 + (50 * 5);  // 330
                            const costToughUnit = 10 + (50 * 5);   // 260
                            
                            let currentEnergy = energy;
                            let claimCount = 0;
                            let healCount = 0;
                            let attackCount = 0;
                            let toughCount = 0;
                            let moveCount = 0;
                        
                            const canAddUnit = (count) => (claimCount + healCount + attackCount + toughCount + moveCount + count) <= 50;
                        
                            // 1. Mandatory: Initial Survivability (1 Heal Unit)
                            if (currentEnergy >= costClaimUnit && canAddUnit(5)) {
                                claimCount++;
                                moveCount += 4;
                                currentEnergy -= costClaimUnit;
                            }
                               /*                  if (currentEnergy >= costClaimUnit && canAddUnit(6)) {
                                claimCount++;
                                moveCount += 5;
                                currentEnergy -= costClaimUnit;
                            }*/
                            // 3. Filler: Leftover energy goes to claime
                           while (currentEnergy >= costClaimUnit && canAddUnit(5)) {
                                moveCount += 4;
                                currentEnergy -= costClaimUnit;
                            }
                        
                            // 5. Assemble Body (Standard Defensive Order)
                            for (let i = 0; i < toughCount; i++) body.push(TOUGH);
                            for (let i = 0; i < moveCount; i++) body.push(MOVE);
                            
                            for (let i = 0; i < attackCount; i++) body.push(ATTACK);
                            for (let i = 0; i < claimCount; i++) body.push(CLAIM);
                            for (let i = 0; i < healCount; i++) body.push(HEAL);
                        }
                    else if ( roleName == 'guard') {
                        // Ratios for Swamp Fatigueless: 5 MOVE parts per 1 HEAVY part.
                        // Heavy parts = ATTACK, HEAL, TOUGH.
                        
                        // Unit Costs
                        const costHealUnit = 250 + (50 * 2);   // 300
                        const costAttackUnit = 80 + (50 * 2);  // 180
                        const costToughUnit = 10 + (50 * 2);   // 110
                        const costRangedUnit = 150 + (50 * 2); //250
                        let currentEnergy = energy;
                        
                        let healCount = 0;
                        let attackCount = 0;
                        let rangedCount = 0;
                        let toughCount = 0;
                        let moveCount = 0;
                    
                        // 1. Mandatory: First HEAL Unit
                        if (currentEnergy >= costHealUnit) { //300
                            healCount++;
                            moveCount += 2;
                            currentEnergy -= costHealUnit;
                        }
                    
                        // 2. Mandatory: First ATTACK Unit
                        // Check limit: +3 parts (1 Attack + 5 Move) //130
                        if (currentEnergy >= costRangedUnit){
                            attackCount++;
                            moveCount += 2;
                            currentEnergy -= costAttackUnit;
                        }
                    
                        // 3. Fill: Maximize ATTACK && HEAL Units // 630
                        while (currentEnergy >= (costHealUnit + 2*costRangedUnit) && (healCount + rangedCount+ attackCount + toughCount + moveCount + 9) <= 50) {
                            healCount++;
                            rangedCount++;
                            rangedCount++;
                            moveCount += 6;
                            currentEnergy -= ( costHealUnit + costRangedUnit);
                        }

                    
                        // 5. Assemble Body
                        // Optimal Damage Order: TOUGH (hit first) -> ATTACK -> MOVE -> HEAL (hit last)
                        for (let i = 0; i < toughCount; i++) body.push(TOUGH);
                        for (let i = 0; i < moveCount; i++) body.push(MOVE);
                        for (let i = 0; i < rangedCount; i++) body.push(RANGED_ATTACK);
                        for (let i = 0; i < attackCount; i++) body.push(ATTACK);
                        for (let i = 0; i < healCount; i++) body.push(HEAL);
                    }
                    else if (roleName == 'pioneer') {
                        
                        for (let i = 0; i < numberOfParts/3; i++) body.push(CARRY);
                        for (let i = 0; i < numberOfParts/3; i++) body.push(WORK);
                        for (let i = 0; i < numberOfParts; i++) body.push(MOVE);
                    }
                }
    
          

            return this.createCreep(body,creepName + Game.time%3000 + Memory.rooms[roomName].Epoch, {branch: branchName,role: roleName, working: false, dfsToken: startToken,birthTime: Game.time, homeRoom: roomName, workingRoom: roomName, light:'red'});
            
        };
};
