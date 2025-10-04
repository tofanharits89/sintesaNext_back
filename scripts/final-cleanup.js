#!/usr/bin/env node

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const srcDir = path.join(__dirname, '..', 'src');

const fixes = [
  // Messaging socket fixes
  {
    file: 'modules/messaging/socket/index.ts',
    replacements: [
      { from: /from ['"]\.\/messaging\.handler['"]/g, to: `from './messaging.handler.js'` },
      { from: /from ['"]\.\/notification\.handler['"]/g, to: `from './notification.handler.js'` },
    ]
  },
  {
    file: 'modules/messaging/socket/messaging.handler.ts',
    replacements: [
      { from: /from ['"]\.\.\/\.\.\/models\/index\.js['"]/g, to: `from '../../../models/index.js'` },
      { from: /from ['"]\.\.\/\.\.\/shared\/socket-events\.js['"]/g, to: `from '../../../shared/socket-events.js'` },
      { from: /from ['"]\.\.\/\.\.\/utils\/messagingShared\.js['"]/g, to: `from '../../../utils/messagingShared.js'` },
    ]
  },
  {
    file: 'modules/messaging/socket/notification.handler.ts',
    replacements: [
      { from: /from ['"]\.\.\/\.\.\/shared\/socket-events\.js['"]/g, to: `from '../../../shared/socket-events.js'` },
      { from: /from ['"]\.\.\/\.\.\/models\/index\.js['"]/g, to: `from '../../../models/index.js'` },
    ]
  },
  {
    file: 'modules/messaging/services/notification.service.ts',
    replacements: [
      { from: /from ['"]\.\.\/\.\.\/shared\/socket-events\.js['"]/g, to: `from '../../../shared/socket-events.js'` },
    ]
  },
  {
    file: 'modules/messaging/services/notificationService.ts',
    replacements: [
      { from: /from ['"]\.\.\/\.\.\/shared\/socket-events\.js['"]/g, to: `from '../../../shared/socket-events.js'` },
    ]
  },
];

console.log('🔧 Final cleanup...\n');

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

console.log('\n✨ Done!');
