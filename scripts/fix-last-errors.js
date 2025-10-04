#!/usr/bin/env node

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const srcDir = path.join(__dirname, '..', 'src');

console.log('🔧 Fixing last 19 errors...\n');

const fixes = [
  // Fix middleware/auth.ts
  {
    file: 'middleware/auth.ts',
    replacements: [
      { from: /from ['"]\.\.\/services\/tokenVersioning\.js['"]/g, to: `from '../modules/auth/services/token-versioning.service.js'` },
    ]
  },
  // Fix utils/jwt.ts
  {
    file: 'utils/jwt.ts',
    replacements: [
      { from: /from ['"]\.\.\/services\/tokenVersioning\.js['"]/g, to: `from '../modules/auth/services/token-versioning.service.js'` },
    ]
  },
  // Fix saved-queries routes
  {
    file: 'modules/saved-queries/routes/saved-query.routes.ts',
    replacements: [
      { from: /from ['"]\.\.\/\.\.\/\.\.\/middleware\/savedQueryAuth\.js['"]/g, to: `from '../../auth/middleware/saved-query-auth.middleware.js'` },
    ]
  },
  // Fix shared/middleware/index.ts
  {
    file: 'shared/middleware/index.ts',
    replacements: [
      { from: /export \{ default as authMiddleware \} from/g, to: `export * from` },
      { from: /export \{ default as authorizeMiddleware \} from/g, to: `export * from` },
      { from: /export \{ default as rateLimitMiddleware \} from/g, to: `export * from` },
    ]
  },
  // Fix shared/services/index.ts
  {
    file: 'shared/services/index.ts',
    replacements: [
      { from: /from ['"]\.\.\/\.\.\/services\/rateLimitService['"]/g, to: `from '../../services/rateLimitService.js'` },
      { from: /from ['"]\.\.\/\.\.\/services\/distributedLock['"]/g, to: `from '../../services/distributedLock.js'` },
      { from: /from ['"]\.\.\/\.\.\/services\/secretRotation['"]/g, to: `from '../../services/secretRotation.js'` },
      { from: /from ['"]\.\.\/\.\.\/services\/whatsappService['"]/g, to: `from '../../services/whatsappService.js'` },
      { from: /from ['"]\.\.\/\.\.\/services\/initServices['"]/g, to: `from '../../services/initServices.js'` },
    ]
  },
];

for (const { file, replacements } of fixes) {
  const filePath = path.join(srcDir, file);
  if (fs.existsSync(filePath)) {
    let content = fs.readFileSync(filePath, 'utf8');
    const original = content;
    
    for (const { from, to } of replacements) {
      content = content.replace(from, to);
    }
    
    if (content !== original) {
      fs.writeFileSync(filePath, content, 'utf8');
      console.log(`✅ Fixed: ${file}`);
    }
  }
}

// Restore missing route files
console.log('\n📝 Restoring missing route files...');
const routeFiles = ['routes/session.routes.ts', 'routes/whatsappRoutes.ts'];
for (const file of routeFiles) {
  const filePath = path.join(srcDir, file);
  if (!fs.existsSync(filePath)) {
    console.log(`  ⚠️  Need to restore: ${file}`);
  }
}

// Fix messaging index duplicate exports
console.log('\n📝 Fixing messaging index...');
const messagingIndexPath = path.join(srcDir, 'modules/messaging/index.ts');
if (fs.existsSync(messagingIndexPath)) {
  let content = fs.readFileSync(messagingIndexPath, 'utf8');
  // Read and rewrite to remove duplicates
  const lines = content.split('\n');
  const uniqueLines = [];
  const seen = new Set();
  
  for (const line of lines) {
    const key = line.trim();
    if (key.startsWith('export * from') || key.startsWith('export {')) {
      if (!seen.has(key)) {
        uniqueLines.push(line);
        seen.add(key);
      }
    } else {
      uniqueLines.push(line);
    }
  }
  
  content = uniqueLines.join('\n');
  fs.writeFileSync(messagingIndexPath, content, 'utf8');
  console.log('  ✅ Fixed messaging/index.ts');
}

// Fix shared/index.ts duplicate exports
console.log('\n📝 Fixing shared index...');
const sharedIndexPath = path.join(srcDir, 'shared/index.ts');
if (fs.existsSync(sharedIndexPath)) {
  // Rewrite with clean exports
  const content = `// Shared utilities and services
// These are used across multiple modules

// Database
export * from './database/index.js';

// Cache  
export * from './cache/index.js';

// Utils
export * from './utils/index.js';

// Middleware
export * from './middleware/index.js';

// Services
export * from './services/index.js';
`;
  fs.writeFileSync(sharedIndexPath, content, 'utf8');
  console.log('  ✅ Fixed shared/index.ts');
}

console.log('\n✨ Last errors fixed!');
