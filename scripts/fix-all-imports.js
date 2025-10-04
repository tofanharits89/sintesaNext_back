#!/usr/bin/env node

/**
 * Comprehensive script to fix all import paths in migrated module files
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Import replacements based on file location depth
const importReplacements = [
  // Services imports within same module
  { from: /from ['"]\.\.\/services\/sessionService\.js['"]/g, to: `from '../services/session.service.js'` },
  { from: /from ['"]\.\.\/services\/loginHistoryService\.js['"]/g, to: `from '../services/login-history.service.js'` },
  { from: /from ['"]\.\.\/services\/deviceTrustService\.js['"]/g, to: `from '../services/device-trust.service.js'` },
  { from: /from ['"]\.\.\/services\/tokenVersioning\.js['"]/g, to: `from '../services/token-versioning.service.js'` },
  { from: /from ['"]\.\.\/services\/sessionValidation\.js['"]/g, to: `from '../services/session-validation.service.js'` },
  
  // Shared services (from module to root)
  { from: /from ['"]\.\.\/services\/redisCache\.js['"]/g, to: `from '../../../services/redisCache.js'` },
  { from: /from ['"]\.\.\/services\/rateLimitService\.js['"]/g, to: `from '../../../services/rateLimitService.js'` },
  
  // Config imports
  { from: /from ['"]\.\.\/config\/sessionConfig\.js['"]/g, to: `from '../../../config/sessionConfig.js'` },
  { from: /from ['"]\.\.\/config\/logger\.js['"]/g, to: `from '../../../config/logger.js'` },
  { from: /from ['"]\.\.\/config\/sequelize\.js['"]/g, to: `from '../../../config/sequelize.js'` },
  
  // Utils imports
  { from: /from ['"]\.\.\/utils\/jwt\.js['"]/g, to: `from '../../../utils/jwt.js'` },
  { from: /from ['"]\.\.\/utils\/password\.js['"]/g, to: `from '../../../utils/password.js'` },
  { from: /from ['"]\.\.\/utils\/standardErrors\.js['"]/g, to: `from '../../../utils/standardErrors.js'` },
  { from: /from ['"]\.\.\/utils\/controllerHelpers\.js['"]/g, to: `from '../../../utils/controllerHelpers.js'` },
  { from: /from ['"]\.\.\/utils\/fieldMapper\.js['"]/g, to: `from '../../../utils/fieldMapper.js'` },
  { from: /from ['"]\.\.\/utils\/responseHelpers\.js['"]/g, to: `from '../../../utils/responseHelpers.js'` },
  { from: /from ['"]\.\.\/utils\/deviceFingerprint\.js['"]/g, to: `from '../../../utils/deviceFingerprint.js'` },
  
  // Models imports
  { from: /from ['"]\.\.\/models\/index\.js['"]/g, to: `from '../../../models/index.js'` },
  { from: /from ['"]\.\.\/models\//g, to: `from '../../../models/` },
  
  // Socket imports
  { from: /from ['"]\.\.\/socket\/socket\.handlers\.js['"]/g, to: `from '../../../socket/socket.handlers.js'` },
  
  // Middleware imports (from controllers/services to root)
  { from: /from ['"]\.\.\/middleware\/auth\.js['"]/g, to: `from '../../../middleware/auth.js'` },
  { from: /from ['"]\.\.\/middleware\/authorize\.js['"]/g, to: `from '../../../middleware/authorize.js'` },
  { from: /from ['"]\.\.\/middleware\//g, to: `from '../../../middleware/` },
  
  // Routes imports (from routes to controllers in same module)
  { from: /from ['"]\.\.\/controllers\//g, to: `from '../controllers/` },
  
  // Two levels up (from routes to root)
  { from: /from ['"]\.\.\/\.\.\/middleware\//g, to: `from '../../../middleware/` },
  { from: /from ['"]\.\.\/\.\.\/config\//g, to: `from '../../../config/` },
];

function fixImportsInFile(filePath) {
  try {
    let content = fs.readFileSync(filePath, 'utf8');
    let modified = false;
    
    for (const replacement of importReplacements) {
      if (replacement.from.test(content)) {
        content = content.replace(replacement.from, replacement.to);
        modified = true;
      }
    }
    
    if (modified) {
      fs.writeFileSync(filePath, content, 'utf8');
      console.log(`✅ Fixed: ${filePath}`);
      return true;
    }
    
    return false;
  } catch (error) {
    console.error(`❌ Error processing ${filePath}:`, error.message);
    return false;
  }
}

function processDirectory(dir) {
  let fixedCount = 0;
  
  try {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    
    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      
      if (entry.isDirectory()) {
        fixedCount += processDirectory(fullPath);
      } else if (entry.isFile() && (entry.name.endsWith('.ts') || entry.name.endsWith('.js'))) {
        if (fixImportsInFile(fullPath)) {
          fixedCount++;
        }
      }
    }
  } catch (error) {
    console.error(`❌ Error reading directory ${dir}:`, error.message);
  }
  
  return fixedCount;
}

function main() {
  console.log('🔧 Starting full import path migration...\n');
  
  const modulesDir = path.join(__dirname, '..', 'src', 'modules');
  
  if (!fs.existsSync(modulesDir)) {
    console.error('❌ Modules directory not found!');
    process.exit(1);
  }
  
  const totalFixed = processDirectory(modulesDir);
  
  console.log(`\n✨ Migration complete! Fixed imports in ${totalFixed} files.`);
}

main();
