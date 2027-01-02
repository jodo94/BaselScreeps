/*
 * Module: ticker
 * Description: Core execution loop for room-level macroeconomic and defensive management.
 */

const Epoch = require("tick.Epoch");
const towerEnergyManagement = require('tick.towerEnergyManagement');
const storageEnergyManagement = require('tick.storageEnergyManagement');
const spawnEnergyManagement = require('tick.spawnEnergyManagement');
const SMAWTH = require('SMAWTH');
const SMADS = require('SMADS');
const siteManagement = require('tick.constructionManagement');
const repairManagement = require('tick.repairManagement');
const defenseMode = require('tick.defenseMode');
const nukerManagement = require('tick.NukerManagement');
const nukerEnergyManagement = require('tick.NukerEnergyManagement');
const terminalEnergyManagement = require('tick.terminalEnergyManagement');
const autoRebuilder = require('autoRebuilder');
const decayAnalyzer = require('tick.decayAnalyzer');
const charlieScore = require('CharlieScore');
const treasury = require('Treasury');
const traderLedger = require('Treasury.TraderLedger');
const linkManagement = require('tick.linkManagement');
const factoryManagement = require('tick.factoryManagement');
const isLocalMineralProfitable = require('tick.isLocalMineralProfitable');
const isHarvestingExhaustingCPU = require('tick.isHarvestingExhaustingCPU');
const resolutionManagement = require('tick.resolutionManagement');

// Initialize a persistent cache in the module's scope
const offsetCache = {};

module.exports = {
    tocker: function (roomName, gameTime, hostiles, currentRCL) {
        // --- 0. OFFSET & TIME SYNCHRONIZATION ---
        if (offsetCache[roomName] === undefined) {
            let calculatedOffset = 0;
            for (let i = 0; i < roomName.length; i++) {
                calculatedOffset += roomName.charCodeAt(i);
            }
            offsetCache[roomName] = calculatedOffset;
        } 
  
        const roomOffset = offsetCache[roomName];
        if ((gameTime + roomOffset) % 50000 === 0) {
            isLocalMineralProfitable.set(roomName);
            isHarvestingExhaustingCPU.set(roomName);
            SMADS.setNaturalSMADS(roomName);
        }
        // --- 5,000-Tick Milestone Updates ---
        if ((gameTime + roomOffset) % 5000 === 0) {
            Memory.counterAttackMode = 0;
            Memory.rooms[roomName].defenseMode = 0;
            nukerManagement.tick(roomName);
            nukerEnergyManagement.tick(roomName);
            autoRebuilder.snapshot(Game.rooms[roomName]);
            SMAWTH.setIsMaxed(roomName);
        }
        
        // --- 1. Macroeconomic & Hourly Updates (Every 3,600 ticks) ---
        if (gameTime % 3600 === 0) {
            Epoch.tick(roomName); 
            SMAWTH.update(roomName);
        }

        if ((gameTime + roomOffset) % 3600 === 0) { 
            autoRebuilder.run(Game.rooms[roomName]);
            SMADS.set(roomName);
            
            const SMAWTHDeltaEra = SMAWTH.deltaEra(roomName);
            const SMADSResult = SMADS.get(roomName);
            charlieScore.set(roomName, SMAWTHDeltaEra, SMADSResult);

            if (nukerEnergyManagement.get(roomName) === 0 && terminalEnergyManagement.get(roomName) === 1) {
                terminalEnergyManagement.equalize(roomName, RESOURCE_ENERGY, 10000, 50000, 10);
            } else {
                const room = Game.rooms[roomName];
                
                if (room && room.terminal) {
                    const terminalStore = room.terminal.store;
                    let abundantResource = null;

                    // Evaluate if any non-energy resource exceeds 30,000 units
                    for (const resourceType in terminalStore) {
                        if (resourceType !== RESOURCE_ENERGY && terminalStore[resourceType] > 30000) {
                            abundantResource = resourceType;
                            break;
                        }
                    }

                    // Execute appropriate equalization sequence based on resource thresholds
                    if (abundantResource) {
                        terminalEnergyManagement.equalize(roomName, abundantResource, 1000, 24000, 15);
                    } else {
                        terminalEnergyManagement.equalize(roomName, RESOURCE_ENERGY, 10000, 50000, 10);
                    }
                  
                    // Process required reagents securely within the terminal existence check
                    if (Memory.REQUIRED_REAGENTS && Memory.REQUIRED_REAGENTS.length > 0) {
                        const mostAbundant = Memory.REQUIRED_REAGENTS.reduce((a, b) => 
                            (terminalStore[a] || 0) > (terminalStore[b] || 0) ? a : b
                        );

                        if ((terminalStore[mostAbundant] || 0) >= 1000) {
                            terminalEnergyManagement.equalize(roomName, mostAbundant, 500, 3000, 5);
                        } else {
                            const reagentIndex = gameTime % Memory.REQUIRED_REAGENTS.length; 
                            const focusedReagent = Memory.REQUIRED_REAGENTS[reagentIndex];
                            terminalEnergyManagement.equalize(roomName, focusedReagent, 500, 3000, 5);
                        }
                    }
                }
            }
        }    
        const frequentUpdateLimiter = Math.ceil(resolutionManagement.getFrequentUpdateLimiter())
        
        // --- 2. High-Frequency Room Management Ticks ---
        const needsFrequentUpdate = ((gameTime + roomOffset) % frequentUpdateLimiter === 0);
        const roomIsImportant =  ((gameTime + roomOffset) % Math.ceil(frequentUpdateLimiter/4) === 0) &&  ( currentRCL < 8 || ((Memory.needPioneer == 1 || Memory.needClaim == 1) && Memory.motherRoom == roomName) || (Memory.atWar == 1 && Memory.fatherRoom == roomName))
         
        if (needsFrequentUpdate || hostiles.length > 0 || (Memory.atWar == 1 && Memory.fatherRoom == roomName)) {
            spawnEnergyManagement.tick(roomName);
            factoryManagement.tick(roomName);
            autoRebuilder.run(Game.rooms[roomName]);
            towerEnergyManagement.tick(roomName);
            defenseMode.tick(roomName, hostiles); 
            storageEnergyManagement.tick(roomName);
            siteManagement.tick(roomName);
            repairManagement.tick(roomName);
            terminalEnergyManagement.tick(roomName);
            resolutionManagement.tick();
            
        }

        // --- 3. Emergency Evacuation Protocol ---
        if (defenseMode.get(roomName) >= 8) {
            terminalEnergyManagement.saigon(roomName);
        }

        // --- 4. Background Maintenance ---
        if (gameTime % 10 === 0){linkManagement.tick(roomName)};
        
        if ((gameTime + roomOffset) % 2000 === 0 && Epoch.get(roomName) > 100) {
            decayAnalyzer.getCostPerTick(roomName);
        }
        
        const debugMode = Memory.debug;
        if (debugMode == 'build'){
            autoRebuilder.snapshot(Game.rooms[roomName]);
        }
    }
};