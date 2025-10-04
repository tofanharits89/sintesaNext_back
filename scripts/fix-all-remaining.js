#!/usr/bin/env node

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const srcDir = path.join(__dirname, '..', 'src');

console.log('🔧 Fixing all remaining errors...\n');

// Fix 1: Update module indexes to not use default exports
const moduleIndexFixes = [
  {
    file: 'modules/dashboard/index.ts',
    from: /export \{ default as DashboardController \} from/g,
    to: 'export * from'
  },
  {
    file: 'modules/messaging/index.ts',
    from: /export \{ default as MessagingController \} from/g,
    to: 'export * from'
  },
  {
    file: 'modules/messaging/index.ts',
    from: /export \{ default as NotificationController \} from/g,
    to: 'export * from'
  },
  {
    file: 'modules/satker/index.ts',
    from: /export \{ default as CarisatkerController \} from/g,
    to: 'export * from'
  },
  {
    file: 'modules/users/index.ts',
    from: /export \{ default as UserController \} from/g,
    to: 'export * from'
  },
  {
    file: 'modules/inquiry-data/index.ts',
    from: /export \{ default as InquiryDataController \} from/g,
    to: 'export * from'
  },
  {
    file: 'modules/saved-queries/index.ts',
    from: /export \{ default as SavedQueryController \} from/g,
    to: 'export * from'
  },
  {
    file: 'modules/transfer-daerah/index.ts',
    from: /export \{ default as TransferDaerahController \} from/g,
    to: 'export * from'
  },
  {
    file: 'modules/messaging/socket/index.ts',
    from: /export \{ default as MessagingHandler \} from/g,
    to: 'export * from'
  },
];

console.log('📝 Fixing module index exports...');
for (const { file, from, to } of moduleIndexFixes) {
  const filePath = path.join(srcDir, file);
  if (fs.existsSync(filePath)) {
    let content = fs.readFileSync(filePath, 'utf8');
    if (from.test(content)) {
      content = content.replace(from, to);
      fs.writeFileSync(filePath, content, 'utf8');
      console.log(`  ✅ ${file}`);
    }
  }
}

// Fix 2: Rename duplicate ModuleTypes
console.log('\n📝 Renaming duplicate types...');
const typeRenames = [
  { file: 'modules/dashboard/types/index.ts', old: 'ModuleTypes', new: 'DashboardTypes' },
  { file: 'modules/inquiry-data/types/index.ts', old: 'ModuleTypes', new: 'InquiryDataTypes' },
  { file: 'modules/satker/types/index.ts', old: 'ModuleTypes', new: 'SatkerTypes' },
  { file: 'modules/saved-queries/types/index.ts', old: 'ModuleTypes', new: 'SavedQueryTypes' },
  { file: 'modules/transfer-daerah/types/index.ts', old: 'ModuleTypes', new: 'TransferDaerahTypes' },
  { file: 'modules/users/types/index.ts', old: 'ModuleTypes', new: 'UserTypes' },
];

for (const { file, old, new: newName } of typeRenames) {
  const filePath = path.join(srcDir, file);
  if (fs.existsSync(filePath)) {
    let content = fs.readFileSync(filePath, 'utf8');
    content = content.replace(new RegExp(old, 'g'), newName);
    fs.writeFileSync(filePath, content, 'utf8');
    console.log(`  ✅ ${file}: ${old} → ${newName}`);
  }
}

// Fix 3: Fix dynamic imports in modules/index.ts
console.log('\n📝 Fixing dynamic imports...');
const modulesIndexPath = path.join(srcDir, 'modules/index.ts');
if (fs.existsSync(modulesIndexPath)) {
  let content = fs.readFileSync(modulesIndexPath, 'utf8');
  content = content.replace(/import\(['"]\.\/auth['"]\)/g, `import('./auth/index.js')`);
  content = content.replace(/import\(['"]\.\/messaging['"]\)/g, `import('./messaging/index.js')`);
  content = content.replace(/import\(['"]\.\/analytics['"]\)/g, `import('./analytics/index.js')`);
  content = content.replace(/import\(['"]\.\/transfer-daerah['"]\)/g, `import('./transfer-daerah/index.js')`);
  content = content.replace(/import\(['"]\.\/dashboard['"]\)/g, `import('./dashboard/index.js')`);
  content = content.replace(/import\(['"]\.\/users['"]\)/g, `import('./users/index.js')`);
  content = content.replace(/import\(['"]\.\/satker['"]\)/g, `import('./satker/index.js')`);
  content = content.replace(/import\(['"]\.\/inquiry-data['"]\)/g, `import('./inquiry-data/index.js')`);
  content = content.replace(/import\(['"]\.\/saved-queries['"]\)/g, `import('./saved-queries/index.js')`);
  fs.writeFileSync(modulesIndexPath, content, 'utf8');
  console.log('  ✅ modules/index.ts');
}

// Fix 4: Fix messaging socket handler imports
console.log('\n📝 Fixing messaging socket imports...');
const messagingHandlerPath = path.join(srcDir, 'modules/messaging/socket/messaging.handler.ts');
if (fs.existsSync(messagingHandlerPath)) {
  let content = fs.readFileSync(messagingHandlerPath, 'utf8');
  content = content.replace(/from ['"]\.\.\/\.\.\/services\/sessionService\.js['"]/g, `from '../../../services/sessionService.js'`);
  content = content.replace(/from ['"]\.\.\/\.\.\/services\/rateLimitService\.js['"]/g, `from '../../../services/rateLimitService.js'`);
  content = content.replace(/from ['"]\.\.\/\.\.\/utils\/unreadCountManager\.js['"]/g, `from '../../../utils/unreadCountManager.js'`);
  content = content.replace(/from ['"]\.\.\/\.\.\/services\/messaging\/message\.service\.js['"]/g, `from '../services/message.service.js'`);
  content = content.replace(/from ['"]\.\.\/\.\.\/services\/messaging\/conversation\.service\.js['"]/g, `from '../services/conversation.service.js'`);
  content = content.replace(/from ['"]\.\.\/\.\.\/services\/messaging\/notification\.service\.js['"]/g, `from '../services/notification.service.js'`);
  content = content.replace(/from ['"]\.\.\/\.\.\/services\/messaging\/errorHandling\.service\.js['"]/g, `from '../services/errorHandling.service.js'`);
  content = content.replace(/from ['"]\.\.\/\.\.\/services\/messaging\/monitoringService\.js['"]/g, `from '../services/monitoringService.js'`);
  fs.writeFileSync(messagingHandlerPath, content, 'utf8');
  console.log('  ✅ messaging.handler.ts');
}

// Fix 5: Fix middleware/auth.ts tokenVersioning import
console.log('\n📝 Fixing middleware imports...');
const middlewareAuthPath = path.join(srcDir, 'middleware/auth.ts');
if (fs.existsSync(middlewareAuthPath)) {
  let content = fs.readFileSync(middlewareAuthPath, 'utf8');
  if (content.includes("'../services/tokenVersioning.js'")) {
    content = content.replace(/from ['"]\.\.\/services\/tokenVersioning\.js['"]/g, `from '../modules/auth/services/token-versioning.service.js'`);
    fs.writeFileSync(middlewareAuthPath, content, 'utf8');
    console.log('  ✅ middleware/auth.ts');
  }
}

// Fix 6: Fix session manager SocketCore import
console.log('\n📝 Fixing session manager imports...');
const sessionManagerPath = path.join(srcDir, 'modules/auth/services/session/sessionManager.ts');
if (fs.existsSync(sessionManagerPath)) {
  let content = fs.readFileSync(sessionManagerPath, 'utf8');
  content = content.replace(/from ['"]\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/socket\/core\/SocketCore\.js['"]/g, `from '../../../../../socket/core/SocketCore.js'`);
  fs.writeFileSync(sessionManagerPath, content, 'utf8');
  console.log('  ✅ sessionManager.ts');
}

// Fix 7: Fix socket manager cacheSignature import
const socketManagerPath = path.join(srcDir, 'modules/auth/services/session/socketManager.ts');
if (fs.existsSync(socketManagerPath)) {
  let content = fs.readFileSync(socketManagerPath, 'utf8');
  content = content.replace(/from ['"]\.\.\/\.\.\/\.\.\/\.\.\/\.\.\/utils\/cacheSignature\.js['"]/g, `from '../../../../../utils/cacheSignature.js'`);
  fs.writeFileSync(socketManagerPath, content, 'utf8');
  console.log('  ✅ socketManager.ts');
}

console.log('\n✨ All fixes applied!');
