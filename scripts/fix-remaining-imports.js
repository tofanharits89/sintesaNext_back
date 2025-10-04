#!/usr/bin/env node

/**
 * Fix remaining import issues in modules
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const fixes = [
  // Auth middleware fixes
  {
    file: 'src/modules/auth/middleware/authorize.middleware.ts',
    replacements: [
      { from: /from ['"]\.\.\/utils\/rbac\.js['"]/g, to: `from '../../../utils/rbac.js'` },
    ]
  },
  {
    file: 'src/modules/auth/middleware/saved-query-auth.middleware.ts',
    replacements: [
      { from: /from ['"]\.\/auth\.js['"]/g, to: `from './auth.middleware.js'` },
    ]
  },
  // Auth services fixes
  {
    file: 'src/modules/auth/services/device-trust.service.ts',
    replacements: [
      { from: /from ['"]\.\/redisCache\.js['"]/g, to: `from '../../../services/redisCache.js'` },
    ]
  },
  {
    file: 'src/modules/auth/services/login-history.service.ts',
    replacements: [
      { from: /from ['"]\.\.\/utils\/ip-location\.js['"]/g, to: `from '../../../utils/ip-location.js'` },
    ]
  },
  {
    file: 'src/modules/auth/services/session-validation.service.ts',
    replacements: [
      { from: /from ['"]\.\/sessionService\.js['"]/g, to: `from './session.service.js'` },
    ]
  },
  // Auth routes fixes
  {
    file: 'src/modules/auth/routes/auth.routes.ts',
    replacements: [
      { from: /from ['"]\.\.\/controllers\/auth\.controller\.improved\.js['"]/g, to: `from '../../../controllers/auth.controller.improved.js'` },
    ]
  },
  // Middleware in root
  {
    file: 'src/middleware/auth.ts',
    replacements: [
      { from: /from ['"]\.\.\/controllers\/auth\.controller\.improved\.js['"]/g, to: `from '../modules/auth/controllers/auth.controller.js'` },
      { from: /from ['"]\.\.\/services\/tokenVersioning\.js['"]/g, to: `from '../modules/auth/services/token-versioning.service.js'` },
    ]
  },
];

function applyFixes() {
  console.log('🔧 Applying remaining import fixes...\n');
  
  let fixed = 0;
  
  for (const { file, replacements } of fixes) {
    const filePath = path.join(__dirname, '..', file);
    
    if (!fs.existsSync(filePath)) {
      console.log(`⚠️  Skipped (not found): ${file}`);
      continue;
    }
    
    try {
      let content = fs.readFileSync(filePath, 'utf8');
      const original = content;
      
      for (const { from, to } of replacements) {
        content = content.replace(from, to);
      }
      
      if (content !== original) {
        fs.writeFileSync(filePath, content, 'utf8');
        console.log(`✅ Fixed: ${file}`);
        fixed++;
      }
    } catch (error) {
      console.error(`❌ Error fixing ${file}:`, error.message);
    }
  }
  
  console.log(`\n✨ Fixed ${fixed} files.`);
}

applyFixes();
