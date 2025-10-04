#!/usr/bin/env node

/**
 * Script to fix import paths in migrated module files
 * This updates relative imports to point to the correct locations
 */

const fs = require('fs');
const path = require('path');

// Mapping of old import patterns to new ones based on module location
const importMappings = {
  // From modules/*/controllers/
  'controllers': {
    '../services/sessionService.js': '../services/session.service.js',
    '../services/loginHistoryService.js': '../services/login-history.service.js',
    '../services/deviceTrustService.js': '../services/device-trust.service.js',
    '../services/tokenVersioning.js': '../services/token-versioning.service.js',
    '../services/sessionValidation.js': '../services/session-validation.service.js',
    '../services/redisCache.js': '../../../services/redisCache.js',
    '../utils/': '../../../utils/',
    '../config/': '../../../config/',
    '../models/': '../../../models/',
    '../socket/': '../../../socket/',
    '../middleware/': '../../../middleware/',
  },
  // From modules/*/services/
  'services': {
    '../config/': '../../../config/',
    '../models/': '../../../models/',
    '../utils/': '../../../utils/',
    './redisCache.js': '../../../services/redisCache.js',
  },
  // From modules/*/routes/
  'routes': {
    '../controllers/': '../controllers/',
    '../middleware/': '../../../middleware/',
    '../../middleware/': '../../../middleware/',
  }
};

function fixImportsInFile(filePath, fileType) {
  try {
    let content = fs.readFileSync(filePath, 'utf8');
    let modified = false;
    
    const mappings = importMappings[fileType] || {};
    
    for (const [oldPath, newPath] of Object.entries(mappings)) {
      const regex = new RegExp(oldPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g');
      if (content.includes(oldPath)) {
        content = content.replace(regex, newPath);
        modified = true;
      }
    }
    
    if (modified) {
      fs.writeFileSync(filePath, content, 'utf8');
      console.log(`✅ Fixed imports in: ${filePath}`);
      return true;
    }
    
    return false;
  } catch (error) {
    console.error(`❌ Error processing ${filePath}:`, error.message);
    return false;
  }
}

function processDirectory(dir, fileType) {
  const files = fs.readdirSync(dir);
  let fixedCount = 0;
  
  for (const file of files) {
    const filePath = path.join(dir, file);
    const stat = fs.statSync(filePath);
    
    if (stat.isDirectory()) {
      fixedCount += processDirectory(filePath, fileType);
    } else if (file.endsWith('.ts') || file.endsWith('.js')) {
      if (fixImportsInFile(filePath, fileType)) {
        fixedCount++;
      }
    }
  }
  
  return fixedCount;
}

function main() {
  console.log('🔧 Fixing module import paths...\n');
  
  const modulesDir = path.join(__dirname, '..', 'src', 'modules');
  const modules = fs.readdirSync(modulesDir);
  
  let totalFixed = 0;
  
  for (const module of modules) {
    const modulePath = path.join(modulesDir, module);
    const stat = fs.statSync(modulePath);
    
    if (!stat.isDirectory() || module.startsWith('.')) continue;
    
    console.log(`\n📦 Processing module: ${module}`);
    
    // Process controllers
    const controllersPath = path.join(modulePath, 'controllers');
    if (fs.existsSync(controllersPath)) {
      totalFixed += processDirectory(controllersPath, 'controllers');
    }
    
    // Process services
    const servicesPath = path.join(modulePath, 'services');
    if (fs.existsSync(servicesPath)) {
      totalFixed += processDirectory(servicesPath, 'services');
    }
    
    // Process routes
    const routesPath = path.join(modulePath, 'routes');
    if (fs.existsSync(routesPath)) {
      totalFixed += processDirectory(routesPath, 'routes');
    }
  }
  
  console.log(`\n✨ Complete! Fixed imports in ${totalFixed} files.`);
}

main();
